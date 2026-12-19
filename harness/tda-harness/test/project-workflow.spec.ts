import { expect, it, vi } from 'vitest';
import { mkdtemp,readFile,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assembleRuntime } from '../src/runtime.ts';
import { openProjectChanges } from '../src/project-tools.ts';
import { deliveryPreview } from '../src/desktop-files.ts';
import { projectBrief } from '../src/project-brief.ts';
import { desktopAction,startDesktopActions } from '../src/desktop-actions.ts';

it('limits large reports and never presents a collision as an addition', () => {
  expect(deliveryPreview('new','a\r\n\r\nb\n').diff?.map(l=>l.text)).toEqual(['a','','b']);
  const large='x\n'.repeat(500000);
  expect(deliveryPreview('new',large).diff).toHaveLength(400);
  expect(deliveryPreview('new',large).truncated).toBe(true);
  expect(deliveryPreview('saved',large).diff).toEqual([]);
  expect(deliveryPreview('conflict',large).diff).toBeUndefined();
});

it('preserves the current decision, revokes access and rejects stale preference writes',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tda-links-'));
  const runtime=await assembleRuntime({dir,displayEnabled:true});
  try {
    const g=await runtime.goalTree.service.create('human',{objective:'测试交接',completionCriteria:[]});
    const ref={goalId:g.id,revision:g.revision,sessionId:'test-session'};
    const online=()=>[ref.sessionId];
    const open=()=>openProjectChanges(runtime,dir,()=>undefined);
    const changes=await open();
    await changes.bind({...ref,action:'connect-project'},online);
    const pref={...ref,action:'set-project-notify',binding:changes.links()[0]!.draftId,notify:'off'};
    await expect(changes.bind({...pref,notify:'other'},online)).rejects.toThrow();
    await changes.bind(pref,online);
    const original=await changes.note({...ref,kind:'决定',text:'v1'},ref.sessionId);
    const revise={...ref,action:'revise-project-note',noteId:original.noteId,text:'v2'};
    const current=await changes.note(revise);
    const restored=await open();
    expect(restored.links()[0]?.notify).toBe('off');
    expect(restored.memory(g.id).noteHistory[0]?.supersededBy).toBe(current.noteId);
    await expect(restored.note({...revise,text:'branch'})).rejects.toThrow();
    await restored.bind({...pref,action:'disconnect-project'},online);
    await expect(restored.note({...ref,kind:'决定',text:'v3'},ref.sessionId)).rejects.toThrow();
    await restored.bind({...ref,action:'connect-project'},online);
    await expect(restored.bind(pref,online)).rejects.toThrow();
    expect((await open()).links()[0]?.notify).toBeUndefined();
  } finally { await runtime.dispose(); }
});

it('counts paused work independently from aging, and never freezes a failed delivery',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tda-health-'));
  const runtime=await assembleRuntime({dir,displayEnabled:true});
  try {
    const g=await runtime.goalTree.service.create('human',{objective:'工作进度',completionCriteria:[]});
    const t=await runtime.taskPool.service.create('human',{goalId:g.id,subject:'天未更新'});
    await desktopAction(runtime,{action:'pause',taskId:t.id,revision:t.revision});
    const runs=()=>undefined;
    const changes=await openProjectChanges(runtime,dir,runs);
    const brief=()=>projectBrief(runtime,{changes,runs},g.id,Date.now()+4*86400000);
    expect(brief().health).toMatchObject({paused:1,delayed:0});
    await expect(changes.deliver(g.id,()=>brief().retrospective!,()=>desktopAction(runtime,{action:'deliver',goalId:g.id,revision:g.revision}))).rejects.toThrow();
    expect(changes.review(g.id)).toBeUndefined();
  } finally { await runtime.dispose(); }
});

it('keeps one actionable reminder while offline, scopes it to linked sessions and retains acknowledgements on reload',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tda-alerts-'));
  const runtime=await assembleRuntime({dir,displayEnabled:true});
  try {
    const goal=await runtime.goalTree.service.create('human',{objective:'交付',completionCriteria:[]});
    const task=await runtime.taskPool.service.create('human',{goalId:goal.id,subject:'核对'});
    const draft=await runtime.intake.service.enqueue({sessionId:'source',messageId:'one',segment:0},'交付');
    await runtime.intake.service.linkDesktopGoal(draft.id,goal.id);
    const open=()=>openProjectChanges(runtime,dir,()=>undefined);
    const changes=await open();
    const ref={goalId:goal.id,revision:goal.revision};
    const source={...ref,action:'set-project-notify',sessionId:'source',binding:draft.id};
    await changes.bind({...ref,action:'connect-project',sessionId:'manual'},()=>['manual']);
    const linked=changes.links().find(l=>l.manual)!;
    await changes.bind({...source,notify:'all'},()=>[]);
    const item=await changes.note({...ref,kind:'待确认',text:'发版时间'});
    await changes.propose('source',{goalId:goal.id,taskId:task.id,revision:task.revision,reason:'改进',subject:'核对时间'});
    const offline=await open();
    const events=offline.notices(undefined);
    expect(events).toHaveLength(2);
    expect(offline.notices(undefined,'manual').map(n=>n.kind)).toEqual(['变更待决策']);
    expect(offline.notices(undefined,'source')).toEqual(events);
    expect(offline.notices(undefined,'other')).toEqual([]);
    const noticeId=events.find(n=>n.kind==='变更待决策')!.id;
    await expect(offline.acknowledge({goalId:'other',noticeId})).rejects.toThrow();
    await offline.acknowledge({...ref,noticeId});
    const restored=await open();
    expect(restored.notices(undefined).map(n=>n.kind)).toEqual(['问题待确认']);
    expect(restored.list(undefined)).toHaveLength(1);
    await restored.note({...ref,action:'resolve-question',noteId:item.noteId});
    expect(restored.notices(undefined)).toEqual([]);
    await restored.bind({...source,notify:'off'},()=>[]);
    await restored.bind({...ref,sessionId:'manual',binding:linked.draftId,action:'disconnect-project'},()=>[]);
    await restored.note({...ref,kind:'待确认',text:'下轮核对'});
    expect((await open()).notices(undefined)).toEqual([]);
  } finally {await runtime.dispose();}
});

it.each(['before','after','saved','corrupt'])('reconciles a delivery interruption at %s without replay or newer notes',async point=>{
  const dir=await mkdtemp(join(tmpdir(),'tda-review-recovery-'));
  let runtime=await assembleRuntime({dir,displayEnabled:true});
  const goal=await runtime.goalTree.service.create('human',{objective:'发布',completionCriteria:['核对证据']});
  const task=await runtime.taskPool.service.create('human',{goalId:goal.id,subject:'检查版本'});
  for(const action of ['start','review','finish']) await desktopAction(runtime,{
    action,taskId:task.id,revision:runtime.taskPool.service.get(task.id)!.revision,note:'发布凭据',
  });
  let changes=await openProjectChanges(runtime,dir,()=>undefined);
  await changes.note({kind:'待确认',goalId:goal.id,text:'原始问题'});
  const original=changes.deliver;
  vi.spyOn(changes,'deliver').mockImplementation(async(id,preview,complete,prepare)=>{
    await original(id,preview,async()=>{
      if(point==='before')throw Error('before completion');
      await complete();
      if(point!=='saved')throw Error('before review');
    },prepare);
    throw Error('before receipt');
  });
  const open=()=>startDesktopActions(runtime,0,dir,undefined,undefined,changes);
  let api=await open();
  const headers={origin:'dsh-app://app'};
  const url=()=> 'http://127.0.0.1:'+api.port+'/desktop';
  const state=async()=>await (await fetch(url(),{headers})).json() as {
    scope:string;key:string;actionsReady:boolean;pendingRecovery:boolean;
    snapshot:{overview:{goals:{manifest:string;revision:number}[]}}
  };
  const post=(key:string,body:string)=>fetch(url(),{method:'POST',headers:{...headers,'content-type':'application/json','x-tda-desktop':key},body});
  try{
    const before=await state();
    const body=JSON.stringify({action:'deliver',scope:before.scope,requestId:'recover-delivery',goalId:goal.id,...before.snapshot.overview.goals[0]});
    expect((await post(before.key,body)).status).toBe(503);
    expect((await state()).pendingRecovery).toBe(true);
    const journal=join(dir,'desktop-requests.json');
    await api.close();
    await changes.note({kind:'待确认',goalId:goal.id,text:'稍后新增问题'});
    await runtime.dispose();
    if(point==='corrupt'){
      const file=await readFile(journal,'utf8');
      expect(file).toContain('原始问题');
      await writeFile(journal,file.replace('原始问题','被修改'));
    }
    runtime=await assembleRuntime({dir,displayEnabled:true});
    changes=await openProjectChanges(runtime,dir,()=>undefined);
    api=await open();
    const after=await state();
    expect(after.actionsReady).toBe(point!=='corrupt');
    expect(after.pendingRecovery).toBe(point==='corrupt');
    if(point==='corrupt' || point==='before'){
      expect(changes.review(goal.id)).toBeUndefined();
      if(point==='before')expect(runtime.goalTree.service.get(goal.id)?.phase).toBe('active');
      return;
    }
    const frozen=changes.review(goal.id)!;
    expect(frozen.frozen).toBe(true);
    expect(frozen.risks).toEqual(['待确认 · 原始问题']);
    expect(frozen.rows[0]?.evidence).toEqual(['发布凭据']);
    expect(changes.memory(goal.id).notes).toHaveLength(2);
    expect((await post(after.key,body)).status).toBe(200);
    expect((await state()).snapshot.overview.goals[0]?.revision).toBe(frozen.revision);
    expect((await readFile(journal,'utf8')).includes('原始问题')).toBe(false);
    expect((await openProjectChanges(runtime,dir,()=>undefined)).review(goal.id)).toEqual(frozen);
  }finally{await api.close();await runtime.dispose();}
});

it('keeps project health thresholds separate across restarts and excludes dependency waiting from ageing',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tda-health-'));
  const runtime=await assembleRuntime({dir,displayEnabled:true});
  try{
    const make=(objective:string)=>runtime.goalTree.service.create('human',{objective,completionCriteria:[]});
    const g=await make('A'),other=await make('B');
    const first=await runtime.taskPool.service.create('human',{goalId:g.id,subject:'核对版本'});
    await runtime.taskPool.service.create('human',{goalId:g.id,subject:'汇总',blockedBy:[first.id]});
    await runtime.taskPool.service.create('human',{goalId:other.id,subject:'核对版本'});
    const open=()=>openProjectChanges(runtime,dir,()=>undefined);
    const changes=await open();
    const cmd={goalId:g.id,days:2,healthRevision:0};
    for(const days of [0,1.5,91,'2']) await expect(changes.setHealthDays({...cmd,days})).rejects.toThrow();
    await changes.setHealthDays(cmd);
    await expect(changes.setHealthDays({...cmd,days:4})).rejects.toThrow(/刷新/);
    const at=first.updatedAt+2*86400000;
    const brief=(now:number)=>projectBrief(runtime,{changes,runs:()=>undefined},g.id,now).health!;
    expect(brief(at-1).delayed).toBe(0);
    expect(brief(at).attention).toEqual([first.id]);
    expect(brief(at).waiting).toBe(1);
    const observe=(now:number)=>changes.observeHealth(g.id,()=>{
      const {state,waiting,paused,delayed,days,attention}=brief(now);
      return {at:now,state,waiting,paused,delayed,days,attention};
    });
    await observe(at-1);await observe(at);await observe(at+1);
    const reloaded=await open();
    expect(reloaded.healthLog(g.id).history.map(v=>v.delayed)).toEqual([1,0]);
    expect(reloaded.healthLog(g.id).days).toBe(2);
    expect(reloaded.healthLog(other.id)).toEqual({days:3,revision:0,history:[]});
  }finally{await runtime.dispose()}
});

it('delivers overdue notices only for eligible tasks in opted-in sessions, acknowledges once and respects progress',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'tda-age-'));
  const runtime=await assembleRuntime({dir,displayEnabled:true});
  try{
    const g=await runtime.goalTree.service.create('human',{objective:'提醒验证',completionCriteria:[]});
    const t=await runtime.taskPool.service.create('human',{goalId:g.id,subject:'核对'});
    await runtime.taskPool.service.create('human',{goalId:g.id,subject:'等待核对',blockedBy:[t.id]});
    const changes=await openProjectChanges(runtime,dir,()=>undefined);
    const ref={goalId:g.id,revision:g.revision,sessionId:'s'};
    await changes.bind({...ref,action:'connect-project'},()=>['s']);
    const time=vi.spyOn(Date,'now').mockReturnValue(t.updatedAt+4*86400000);
    try{
      expect(changes.notices(undefined,'s')).toHaveLength(0);
      await changes.bind({...ref,action:'set-project-notify',binding:changes.links()[0]!.draftId,notify:'all'},()=>['s']);
      const events=changes.notices(undefined,'s');
      expect(events.map(e=>[e.kind,e.taskId])).toEqual([['长期未更新',t.id]]);
      expect(changes.notices(undefined,'s2')).toEqual([]);
      await changes.acknowledge({goalId:g.id,noticeId:events[0]!.id});
      expect(changes.notices(undefined,'s')).toEqual([]);
      await runtime.taskPool.service.edit('human',t.id,{expectedRevision:t.revision},{progress:'已检查'});
      expect(changes.notices(undefined,'s')).toEqual([]);
      time.mockReturnValue(t.updatedAt+8*86400000);
      expect(changes.notices(undefined,'s').map(e=>e.kind)).toEqual(['长期未更新']);
    }finally{time.mockRestore()}
  }finally{await runtime.dispose()}
});
