import { createRequire } from 'node:module'
import { writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const require=createRequire(import.meta.url),WebSocket=require('ws')
const sha=body=>createHash('sha256').update(body).digest('hex')
export const hermesCategories='devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-v8.cpu_profiler,v8.execute,blink.user_timing'
export async function attachHermes({metro='http://127.0.0.1:8081',directory,runId,deviceName}){
  const origin=new URL(metro)
  if(origin.hostname!=='127.0.0.1'||origin.protocol!=='http:')throw Error('Hermes diagnostic requires local Metro')
  let targets=[],matching=[]
  const targetDeadline=Date.now()+20000
  while(Date.now()<targetDeadline){
    const response=await fetch(new URL('/json/list',origin),{signal:AbortSignal.timeout(10000)})
    if(!response.ok)throw Error('Metro inspector targets unavailable')
    targets=await response.json();matching=targets.filter(t=>t.appId==='dev.observability.talkpilot.debug'&&(!deviceName||t.deviceName===deviceName))
    if(matching.length>1)throw Error('Ambiguous lab Hermes targets')
    if(matching.length===1)break
    await new Promise(r=>setTimeout(r,200))
  }
  await writeFile(`${directory}/${runId}-targets.json`,JSON.stringify(targets,null,2)+'\n')
  if(matching.length!==1)throw Error('Missing lab Hermes target after bounded wait')
  const target=matching[0],wsUrl=new URL(target.webSocketDebuggerUrl)
  if(wsUrl.hostname!=='127.0.0.1'||wsUrl.protocol!=='ws:')throw Error('Non-local inspector target')
  const socket=new WebSocket(wsUrl.href,{origin:origin.origin,handshakeTimeout:10000,maxPayload:64*1024*1024}),pending=new Map(),transcript=[],traceEvents=[],scripts=[]
  let nextId=0,recording=false,completed=false,closed=false,traceResolve,traceReject,failure
  const fail=error=>{failure=error;for(const task of pending.values()){clearTimeout(task.timer);task.reject(error)}pending.clear();traceReject?.(error)}
  socket.on('error',fail)
  socket.on('close',()=>{if(!closed)fail(Error('Hermes inspector disconnected'))})
  socket.on('message',raw=>{
    try{
      const msg=JSON.parse(raw.toString())
      if(msg.id){const task=pending.get(msg.id);if(!task)return;pending.delete(msg.id);clearTimeout(task.timer);transcript.push({id:msg.id,method:task.method,error:msg.error??null});msg.error?task.reject(Error(`${task.method}: ${JSON.stringify(msg.error)}`)):task.resolve(msg.result??{});return}
      if(msg.method==='Debugger.scriptParsed')scripts.push(msg.params)
      else if(msg.method==='Tracing.dataCollected'){
        if(!Array.isArray(msg.params?.value)||traceEvents.length+msg.params.value.length>1000000)throw Error('Invalid/unbounded trace event population')
        traceEvents.push(...msg.params.value)
      }else if(msg.method==='Tracing.tracingComplete'){
        if(msg.params?.dataLossOccurred)throw Error('Hermes trace reports data loss')
        completed=true;traceResolve?.()
      }else if(msg.method==='Runtime.exceptionThrown')throw Error('Runtime exception during diagnostic capture: '+JSON.stringify(msg.params))
    }catch(error){fail(error)}
  })
  await new Promise((resolve,reject)=>{socket.once('open',resolve);socket.once('error',reject)})
  const request=(method,params={})=>new Promise((resolve,reject)=>{
    if(failure||closed||socket.readyState!==1){reject(failure??Error('Inspector is closed'));return}
    const id=++nextId,timer=setTimeout(()=>{pending.delete(id);reject(Error(`Inspector timeout: ${method}`))},15000)
    pending.set(id,{method,timer,resolve,reject});socket.send(JSON.stringify({id,method,params}))
  })
  const persist=async()=>{
    await writeFile(`${directory}/${runId}-inspector.json`,JSON.stringify({target,categories:hermesCategories,transcript,scripts,completed,failure:failure?String(failure):null},null,2)+'\n')
  }
  return {
    target,request,
    async start(){
      await request('Runtime.enable')
      const runtime=await request('Runtime.evaluate',{expression:'JSON.stringify({hermes:!!globalThis.HermesInternal,dev:__DEV__})',returnByValue:true})
      if(runtime.exceptionDetails)throw Error('Runtime capability evaluation failed')
      const capabilities=JSON.parse(runtime.result?.value??'null')
      if(!capabilities?.hermes||!capabilities.dev)throw Error('Hermes capture requires the separately labelled Debug runtime')
      await request('Debugger.enable')
      await new Promise(r=>setTimeout(r,100))
      const script=scripts.find(s=>s.url?.includes('index.bundle'))
      if(!script)throw Error('Missing loaded Metro bundle identity')
      let body,acquisition
      try{body=(await request('Debugger.getScriptSource',{scriptId:script.scriptId})).scriptSource;acquisition='Debugger.getScriptSource'}catch{
        const sourceUrl=new URL(script.url)
        if(!['localhost','127.0.0.1'].includes(sourceUrl.hostname)||sourceUrl.port!==origin.port)throw Error('Unexpected loaded source URL')
        sourceUrl.hostname='127.0.0.1'
        const source=await fetch(sourceUrl,{signal:AbortSignal.timeout(15000)});if(!source.ok)throw Error('Loaded Metro source unavailable');body=await source.text();acquisition='loaded Metro URL fetch; no native source-fetch capability'
      }
      if(typeof body!=='string'||!body.includes('summarizeJobs'))throw Error('Loaded bundle is not the progress workload')
      await writeFile(`${directory}/${runId}-metro.js`,body)
      await writeFile(`${directory}/${runId}-source.json`,JSON.stringify({script,acquisition,sha256:sha(body),bytes:Buffer.byteLength(body)},null,2)+'\n')
      await request('Debugger.disable')
      await request('Tracing.start',{categories:hermesCategories,transferMode:'ReportEvents'})
      recording=true;await persist()
    },
    async stop(){
      if(!recording||completed)throw Error('No active Hermes trace')
      const done=new Promise((resolve,reject)=>{traceResolve=resolve;traceReject=reject});done.catch(()=>{})
      const timer=setTimeout(()=>traceReject(Error('Hermes trace completion timed out')),15000)
      try{await request('Tracing.end');await done}finally{clearTimeout(timer)}
      recording=false
      const trace={traceEvents,metadata:{source:'RN Hermes sampling profiler via CDP Tracing',runId,targetId:target.id,categories:hermesCategories,diagnosticOnly:true}}
      await writeFile(`${directory}/${runId}-hermes-trace.json`,JSON.stringify(trace)+'\n');await persist()
      return {events:traceEvents.length,traceFile:`${runId}-hermes-trace.json`,traceSha256:sha(JSON.stringify(trace)+'\n'),target}
    },
    async close(){if(recording&&!failure)try{await request('Tracing.end')}catch{};closed=true;socket.close();for(const task of pending.values()){clearTimeout(task.timer);task.reject(Error('Inspector closed'))}pending.clear();await persist()},
  }
}
