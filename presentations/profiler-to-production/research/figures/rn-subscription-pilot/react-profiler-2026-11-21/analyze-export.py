import json
from pathlib import Path
base=Path('research/figures/rn-subscription-pilot/react-profiler-2026-11-21')
x=json.loads((base/'react-profile.json').read_text());r=x['dataForRoots'][0]
names={i:n['displayName'] for i,n in r['snapshots']};mounts=[];removed_at={};active=set();states=[]
for ci,ops in enumerate(r['operations']):
 strings=[None];end=3+ops[2];i=3
 while i<end:
  n=ops[i];i+=1;strings.append(bytes(ops[i:i+n]).decode('utf8'));i+=n
 i=end
 while i<len(ops):
  op=ops[i];i+=1
  if op==1:
   fid,typ,parent,owner,display,key=ops[i:i+6];i+=6
   assert typ!=11,'Unexpected new root'
   names[fid]=strings[display]
   if names[fid]=='OrdersScreen':mounts.append({'commit':ci+1,'id':fid});active.add(fid)
  elif op==2:
   n=ops[i];i+=1
   for fid in ops[i:i+n]:
    if fid in active:active.remove(fid);removed_at[fid]=ci+1
   i+=n
  elif op==3:
   fid,n=ops[i:i+2];i+=2+n
  elif op==4:i+=2
  else:raise ValueError((ci+1,op,i))
 states.append(sorted(active))
visits=[1,10,30,1,10,30];cursor=0;windows=[]
for trial,v in enumerate(visits):
 m=mounts[cursor:cursor+v];cursor+=v
 last_unmount=removed_at[m[-1]['id']]
 next_mount=mounts[cursor]['commit'] if cursor<len(mounts) else len(r['commitData'])
 candidates=[n for n in range(last_unmount+1,next_mount) if any(u['displayName']=='App' for u in (r['commitData'][n-1]['updaters'] or []))]
 assert len(candidates)==1,(trial,candidates)
 start=candidates[0]
 inside=list(range(start+1,next_mount))
 # Each interval starts with the setPhase(stream) commit; next mount or final completion is excluded.
 rows=[]
 for n in [start]+inside:
  c=r['commitData'][n-1]
  rows.append({'commit':n,'timestampMs':c['timestamp'],'renderDurationMs':c['duration'],'renderedNames':sorted({names.get(fid,str(fid)) for fid,_ in c['fiberActualDurations']}),'activeOrdersScreenIDs':states[n-1]})
 windows.append({'mode':'leak' if trial<3 else 'cleanup','visits':v,'lastUnmountCommit':last_unmount,'streamEntryCommit':start,'nextStageOrCompleteCommit':next_mount,'commitsStrictlyAfterEntryBeforeNextStage':inside,'commits':rows})
out={'exportVersion':x['version'],'root':r['displayName'],'totalCommits':len(r['commitData']),'ordersScreenMounts':len(mounts),'phaseIdentification':'Declared sequence 1/10/30 leak then 1/10/30 cleanup; decode mount/remove operations; stream entry is the sole App update after last OrdersScreen unmount and before next mount/completion. No runtime phase markers were added.','streams':windows}
(base/'analysis.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(out,ensure_ascii=False,indent=2))
