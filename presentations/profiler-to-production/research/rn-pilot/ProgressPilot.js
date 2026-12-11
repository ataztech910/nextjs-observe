import React, { Profiler, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Animated, Easing, AppState, NativeModules, Platform, Pressable, SafeAreaView, Text, View } from 'react-native'
import { createProgressModel, validatePilotSocketUrl } from '../../../../../performance-observability/native/progress-model.js'
import { waitForForeground } from '../../../../../performance-observability/native/scheduling.js'
import { runNativeDownloads } from '../../../../../performance-observability/native/downloads.js'
import identity from '../../../../../performance-observability/native/host/build-identity.json'
import {sampleClockPairs} from '../../../../../performance-observability/native/cadence.js'
import {copyNativeInput} from '../../../../../performance-observability/native/input.js'

// Exploratory app-local host: notification controls plus opt-in native input receipts.
export default function ProgressPilot({ config }) {
  const [display, setDisplay] = useState({ label: 'Waiting', sequence: 0, probes: [] })
  const [status, setStatus] = useState('Preparing')
  const [ack,setAck] = useState(0)
  const motion = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const animation = Animated.loop(Animated.timing(motion, { toValue: 1, duration: 2000, easing: Easing.linear, useNativeDriver: true, isInteraction: false }))
    animation.start()
    return () => animation.stop()
  }, [motion])
  const inputHandlers = useRef({})
  const state = useRef({ renders: [], layouts: [], events: [], probes: [], pairs: [], failures: [] }).current
  const initialized = useRef(false)
  useLayoutEffect(()=>{if(ack)state.input.layouts.push({id:ack,jsMs:performance.now()})},[ack])
  useLayoutEffect(() => { state.layouts.push({ label: display.label, sequence: display.sequence, probeIds: display.probes, jsMs: performance.now() }) }, [display])
  useEffect(() => {
    if (initialized.current) return
    initialized.current = true
    let socket, refresh, timeout, subscription, closing = false
    const cancellation = new AbortController()
    const run = async () => {
      validatePilotSocketUrl(config.socketUrl)
      await waitForForeground({ currentState: () => AppState.currentState, subscribe(fn) { const s = AppState.addEventListener('change', fn); return () => s.remove() } })
      const model = createProgressModel(config.variant, config.historySize)
      if(config.nativeInput)state.input={events:[],layouts:[],before:[],after:[],window:{}}
      let phase = 'before', outstanding, completeSource, completed = false, resumeVerification
      const samples = { before: 0, after: 0 }
      const send = body => socket.send(JSON.stringify(body))
      const startDownloads = async () => {
        if(config.idleInput){
          await new Promise(resolve=>setTimeout(resolve,20000));state.input.window.endJsMs=performance.now();setStatus('Verifying')
          await new Promise(resolve=>setTimeout(resolve,300));const now=performance.now()
          state.downloads={source:'idle-control',requested:0,allLoadedJsMs:state.input.window.endJsMs,verificationStartedJsMs:now,verificationFinishedJsMs:now,files:[]}
          send({type:'downloads_finished',count:0});return
        }
        if(config.profileCapture)performance.mark('lab.acquisition.start')
        state.downloads = await runNativeDownloads({ origin: config.downloadOrigin, runId: config.runId, count: config.downloadCount, beforeVerification: async () => { if(config.nativeInput){state.input.window.endJsMs=performance.now();setStatus('Verifying')} await new Promise(resolve => setTimeout(resolve, 300)); if(config.profileCapture) { performance.mark('lab.acquisition.drained'); await new Promise(resolve => { resumeVerification=resolve; send({type:'acquisition_complete'}) }) } }, signal: cancellation.signal,
          onProgress(event) {
            const receivedJsMs=performance.now(), seq=state.events.length+1
            model.accept({seq,...event})
            state.events.push({seq,...event,receivedJsMs,finishedJsMs:performance.now()})
          },
        })
        send({type:'downloads_finished',count:state.events.length})
      }
      let started=false
      const begin = async()=>{
        if(started)throw Error('Duplicate acquisition start');started=true
        if(config.nativeInput){setStatus('Calibrating');state.input.before=await sampleClockPairs(NativeModules.PerformanceCadence);state.input.window.startJsMs=performance.now()}
        setStatus('Running')
        refresh=setInterval(()=>setDisplay({label:'Progress',...model.snapshot(),probes:state.probes.map(p=>p.id)}),250)
        send({type:'start'})
        if(config.sourceKind==='xhr'&&!config.profileCapture)void startDownloads().catch(fail)
      }
      if(config.nativeInput){
        inputHandlers.current={start:()=>{void begin().catch(fail)},touch:(kind,event)=>{try{if(state.input.events.length>=9)throw Error('Extra touch');state.input.events.push(copyNativeInput(kind,event.nativeEvent))}catch(e){fail(e)}},press:event=>{try{
          if(!started||state.input.window.endJsMs!==undefined)throw Error('Input outside acquisition')
          const id=state.input.events.filter(e=>e.kind==='press').length+1;if(id>3)throw Error('Extra input')
          state.input.events.push({...copyNativeInput('press',event.nativeEvent),id,callbackCount:state.events.length});setAck(id)
        }catch(e){fail(e)}},cancel:()=>fail(Error('Touch cancelled'))}
      }
      const ping = () => { outstanding = { phase, jsBeforeMs: performance.now() }; send({ type: 'ping', phase }) }
      const finish = async () => {
        if (completed) return
        completed = true; clearInterval(refresh)
        // Give the last native-scheduled probe a React commit opportunity before recording the receipt.
        setDisplay({ label: 'Complete', ...model.snapshot(), probes: state.probes.map(p => p.id) })
        await new Promise(resolve => setTimeout(resolve, 300))
        if(config.nativeInput){state.input.after=await sampleClockPairs(NativeModules.PerformanceCadence);if(state.input.events.filter(e=>e.kind==='press').length!==2)throw Error('Missing native inputs')}
        const snapshot = model.snapshot()
        const receipt = {
          condition:config.condition, schema: 'rn-progress-pilot/v1', runId: config.runId, variant: config.variant,
          historySize: config.historySize, hz: config.hz, sourceHash: identity.sourceHash,
          runtime: { os: Platform.OS, version: Platform.Version, hermes: !!global.HermesInternal, dev: __DEV__, reactProfilingObserved: state.renders.length > 0 },
          endpoint: 'loopback source send to JS receipt / layout effect; not touch or presentation',
          source: completeSource, snapshot, jobs: model.finalJobs(), ...state,
        }
        send({ type: 'receipt', receipt })
      }
      socket = new WebSocket(config.socketUrl)
      socket.onopen = ping
      socket.onerror = () => { state.failures.push('WebSocket error'); setStatus('Failed: WebSocket') }
      socket.onmessage = ({ data }) => {
        try {
          const receivedJsMs = performance.now(), msg = JSON.parse(data)
          if (msg.type === 'pong') {
            if (!outstanding || msg.phase !== outstanding.phase) throw Error('Unexpected clock pong')
            state.pairs.push({ ...outstanding, jsAfterMs: receivedJsMs, serverMs: msg.serverMs }); outstanding = null
            if (++samples[phase] < 7) ping()
            else if (phase === 'before') {
              if(config.nativeInput)setStatus('Ready for input run');else void begin().catch(fail)
            } else void finish().catch(fail)
          } else if (msg.type === 'profile_armed') {
            if(!config.profileCapture)throw Error('Unexpected profiler handshake')
            void startDownloads().catch(fail)
          } else if (msg.type === 'profile_stopped') {
            if(!resumeVerification)throw Error('Unexpected profiler completion')
            resumeVerification();resumeVerification=undefined
          } else if (msg.type === 'progress') {
            if (phase !== 'before' || completed || config.sourceKind==='xhr') throw Error('Unexpected synthetic progress')
            model.accept(msg)
            state.events.push({ seq: msg.seq, sourceMs: msg.serverMs, receivedJsMs, finishedJsMs: performance.now() })
          } else if (msg.type === 'probe') {
            const probe = { id: msg.id, sourceMs: msg.serverMs, receivedJsMs, sequence: model.snapshot().sequence }
            state.probes.push(probe)
            setDisplay({ label: `Notification ${msg.id}`, ...model.snapshot(), probes: state.probes.map(p => p.id) })
          } else if (msg.type === 'complete') {
            completeSource = msg; phase = 'after'; ping()
          } else if (msg.type === 'stored') {
            closing = true; setStatus('Stored'); clearTimeout(timeout); subscription?.remove(); socket.close()
          } else throw Error('Unexpected source message')
        } catch (error) { fail(error) }
      }
      socket.onclose = () => { if (!closing) fail(Error('Source disconnected before stored receipt')) }
      subscription = AppState.addEventListener('change', s => { if (s !== 'active') fail(Error('App left foreground')) })
      timeout = setTimeout(() => fail(Error('Pilot timed out')), 150000)
    }
    const fail = error => {
      if(closing)return
      if(config.nativeInput&&socket?.readyState===1)socket.send(JSON.stringify({type:'input_failure',error:String(error),input:state.input,events:state.events}))
      state.failures.push(String(error)); setStatus(`Failed: ${error}`); closing = true
      clearInterval(refresh); clearTimeout(timeout); cancellation.abort(); subscription?.remove(); socket?.close()
    }
    void run().catch(fail)
    return () => { closing = true; clearInterval(refresh); clearTimeout(timeout); cancellation.abort(); subscription?.remove(); socket?.close() }
  }, [])
  return <Profiler id="whole-pilot" onRender={(id, phase, actualDuration, baseDuration, startTime, commitTime) => state.renders.push({ id, phase, actualDuration, baseDuration, startTime, commitTime })}>
    <SafeAreaView style={{ flex: 1, padding: 24, backgroundColor: '#f3f5f8' }}><View style={{ padding: 24, gap: 18 }}>
      <Text style={{ fontSize: 24 }}>{config.sourceKind==='xhr'?'Native download research':'Progress callback research'}</Text>
      <Text>{config.variant} · {config.historySize} history rows · {config.sourceKind==='xhr'?`${config.downloadCount} requested downloads`:`${config.hz} events/s`}</Text>
      {config.nativeInput&&<><Text>{config.runId}</Text><Pressable testID="pilot-start" accessibilityRole="button" disabled={status!=='Ready for input run'} onPress={()=>inputHandlers.current.start?.()} style={{padding:14,backgroundColor:'#cde'}}><Text>Start downloads</Text></Pressable><Pressable testID="pilot-action" accessibilityRole="button" onTouchStart={e=>inputHandlers.current.touch?.('down',e)} onTouchEnd={e=>inputHandlers.current.touch?.('up',e)} onTouchCancel={()=>inputHandlers.current.cancel?.()} onPress={e=>inputHandlers.current.press?.(e)} style={{padding:14,backgroundColor:'#bdf'}}><Text>Respond to input</Text></Pressable><Text testID="pilot-ack">Input acknowledged {ack}</Text></>}
      <View testID="pilot-motion" style={{height: 44, width: 260, backgroundColor: '#ddd'}}><Animated.View style={{height: 40, width: 40, backgroundColor: '#1675dd', transform: [{translateX: motion.interpolate({inputRange: [0, 1], outputRange: [0, 220]})}]}} /></View>
      <Text testID="pilot-status">{status}</Text><Text>{display.label}</Text><Text>Processed: {display.sequence}</Text>
      {display.summary?.map(row => <Text key={row.group}>Group {row.group}: {row.transferred} / {row.total} bytes</Text>)}
      <Text>{config.nativeInput?'Native touch-up to acknowledgement layout. Presentation unmeasured.':'Controlled loopback notifications. No touch/presentation measurement.'}</Text>
    </View></SafeAreaView>
  </Profiler>
}
