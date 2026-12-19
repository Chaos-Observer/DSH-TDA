import {it,expect} from 'vitest'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {assembleRuntime} from '../src/runtime.ts'
import {desktopAction} from '../src/desktop-actions.ts'
import {openProjectChanges} from '../src/project-tools.ts'
import {openDesktopOrchestration} from '../src/desktop-orchestration.ts'
import {defaultPolicy} from '../../../bundles/dsh-tda-harness/orchestration-domain.ts'
import {fairQueue} from '../../../bundles/dsh-tda-harness/fair-queue.ts'
import {acceptance} from '../src/acceptance.ts'
import {asTaskId} from '@tda/kernel'

async function setup(){
  const dir=await mkdtemp(join(tmpdir(),'tda-control-'))
  const runtime=await assembleRuntime({dir,displayEnabled:true})
  const g=await runtime.goalTree.service.create('human',{objective:'演示',completionCriteria:['可安装','可回退']})
  const create=(subject:string)=>runtime.taskPool.service.create('human',{goalId:g.id,subject})
  const a=await create('安装'),b=await create('回退')
  const runs=await openDesktopOrchestration(runtime,dir)
  const changes=await openProjectChanges(runtime,dir,()=>runs.snapshot())
  const session='linked'
  await changes.bind({action:'connect-project',goalId:g.id,revision:g.revision,sessionId:session},()=>[session])
  return {runtime,dir,runs,changes,g,a,b,session,close:async()=>{await runs.close();await runtime.dispose()}}
}

it('同一草稿修订拒绝过期版本、跨会话和重复建项',async()=>{
  const f=await setup()
  try{
    const svc=f.runtime.intake.service
    const source={sessionId:'a',messageId:'tda-plan-first',segment:0}
    const draft=await svc.enqueue(source,'first')
    const revised={...source,messageId:'tda-plan-next'}
    expect(await svc.reviseQueued(draft.id,0,{...revised,sessionId:'b'},'next')).toBeUndefined()
    const result=await svc.reviseQueued(draft.id,0,revised,'next')
    expect(result?.priorEntries).toEqual([draft.rawEntryId])
    const other=await svc.enqueue({...source,messageId:'tda-plan-other'},'other')
    expect(await svc.reviseQueued(other.id,0,source,'first')).toBeUndefined()
    expect(await svc.reviseQueued(other.id,0,revised,'next')).toBeUndefined()
    expect((await svc.enqueue(source,'first')).id).toBe(draft.id)
    let calls=0
    const create=async()=>{calls++;return f.g.id}
    expect(await svc.beginDesktopGoal(draft.id,0,create)).toBeUndefined()
    await Promise.all([svc.beginDesktopGoal(draft.id,1,create),svc.beginDesktopGoal(draft.id,1,create)])
    expect(calls).toBe(1)
    expect(await svc.reviseQueued(draft.id,2,source,'first')).toBeUndefined()
  } finally {await f.close()}
})

it('对话申请先核对再修改，阻止循环依赖、越权与旧版目标覆盖',async()=>{
  const {runtime,changes,g,a,b,session,close}=await setup()
  const pool=runtime.taskPool.service
  const args=(id:string)=>({goalId:g.id,taskId:id,revision:pool.get(asTaskId(id))!.revision,reason:'范围调整'})
  const apply=async(body:Record<string,unknown>)=>{
    const r=await changes.propose(session,body)
    await changes.decide({changeId:r.id,taskId:r.taskId,revision:r.revision,approve:true})
  }
  try{
    const goal={...args(a.id),operation:'goal',goalRevision:g.revision,subject:'新目标',criteria:['新标准']}
    await expect(changes.propose('another',goal)).rejects.toThrow()
    await apply(goal)
    expect(runtime.goalTree.service.get(g.id)?.completionCriteria).toEqual(['新标准'])
    await expect(changes.propose(session,{...goal,subject:'过期'})).rejects.toThrow()
    await apply({...args(a.id),operation:'pause'})
    expect(pool.get(a.id)?.phase).toBe('paused')
    await apply({...args(a.id),operation:'resume'})
    await apply({...args(b.id),operation:'dependencies',dependencies:[a.id]})
    expect(pool.get(b.id)?.blockedBy).toEqual([a.id])
    await expect(changes.propose(session,{...args(a.id),operation:'dependencies',dependencies:[b.id]})).rejects.toThrow('循环')
  }finally{await close()}
})

it('交付逐条关联证据，拒绝遗漏、重复、过期和跨目标任务',async()=>{
  const {runtime,g,a,b,close}=await setup()
  try{
    const ref=(id:string)=>({id,revision:runtime.taskPool.service.get(asTaskId(id))!.revision})
    for(const t of [a,b])for(const action of ['start','review','finish'])
      await desktopAction(runtime,{action,taskId:t.id,revision:ref(t.id).revision,note:'已复核'})
    const rows=[{criterion:'可安装',tasks:[ref(a.id)]},{criterion:'可回退',tasks:[ref(b.id)]}]
    const check=(coverage:unknown)=>acceptance(runtime,{goalId:g.id,coverage})
    expect(check(rows)).toEqual(rows)
    expect(()=>check([rows[0]])).toThrow()
    for(const tasks of [[],[ref(a.id),ref(a.id)],[{id:a.id,revision:0}],[{id:'foreign',revision:0}]]){
      expect(()=>check([{criterion:'可安装',tasks},rows[1]])).toThrow()
    }
  }finally{await close()}
})

it('交付复盘只恢复匹配证据的关联，损坏时禁止写入',async()=>{
  const {runtime,g,a,dir,close}=await setup()
  try{
    const file=join(dir,'desktop-changes.json')
    const data=JSON.parse(await readFile(file,'utf8'))
    const ref={id:a.id,revision:1}
    data.reviews={[g.id]:{frozen:true,at:1,revision:1,failed:0,cancelled:0,unreported:0,passed:1,usage:0,
      summary:'已核对',criteria:['可安装'],risks:[],runs:[],rows:[{id:a.id,state:'通过',evidence:['安装成功']}],
      coverage:[{criterion:'可安装',tasks:[ref]}]}}
    const reopen=async()=>{
      await writeFile(file,JSON.stringify(data))
      return openProjectChanges(runtime,dir,()=>undefined)
    }
    expect((await reopen()).healthy).toBe(true)
    data.reviews[g.id].coverage[0].tasks.push(ref)
    expect((await reopen()).healthy).toBe(false)
    data.reviews[g.id].coverage[0].tasks=[{...ref,id:'foreign'}]
    expect((await reopen()).healthy).toBe(false)
    delete data.reviews[g.id].coverage
    expect((await reopen()).healthy).toBe(true)
  }finally{await close()}
})

it('并发策略经重载保持，拒绝旧窗口与暂停期间的派发',async()=>{
  const {runtime,runs,dir,g,a,close}=await setup()
  try{
    await runs.prepare({planId:'test-plan',goalId:g.id,steps:[{taskId:a.id,role:'sidekick'}]})
    const update={policy:{...defaultPolicy,slots:3,paused:true,direct:false},confirmed:true}
    await runs.configure(update)
    await expect(runs.configure(update)).rejects.toThrow()
    await expect(runs.configure({policy:{...defaultPolicy,slots:9,revision:1},confirmed:true})).rejects.toThrow()
    await expect(runs.text({planId:'test-plan',action:'start-text',revision:0})).rejects.toThrow('暂停')
    const again=await openDesktopOrchestration(runtime,dir)
    expect(again.snapshot().policy).toEqual({...update.policy,revision:1})
    await again.close()
  }finally{await close()}
})

it('资源有限时跨目标轮流推荐，不重复推荐同一个任务',async()=>{
  const {runtime,runs,g,a,b,close}=await setup()
  try{
    const other=await runtime.goalTree.service.create('human',{objective:'演示',completionCriteria:[]})
    const c=await runtime.taskPool.service.create('human',{goalId:other.id,subject:'安装'})
    for(const [id,goalId,ids] of [['one-plan',g.id,[a.id,b.id]],['two-plan',other.id,[c.id]]] as const)
      await runs.prepare({planId:id,goalId,steps:ids.map(taskId=>({taskId,role:'sidekick'}))})
    const data={...runs.snapshot(),models:[{model:'mock',provider:'local'}]}
    const tasks=runtime.display!.service.snapshot().panorama
    const selected=fairQueue(data,tasks)
    expect(new Set(selected.next.map(t=>t.goalId))).toEqual(new Set([other.id,g.id]))
    expect(fairQueue({...data,policy:{...defaultPolicy,paused:true}},tasks).next).toHaveLength(0)
    expect(fairQueue({...data,policy:{...defaultPolicy,budgetRequired:true}},tasks).next).toHaveLength(0)
  }finally{await close()}
})

it('里程碑和稍后提醒重启后保持，过期版本和非法日期拒绝',async()=>{
  const {runtime,dir,g,a,changes,close}=await setup()
  try{
    const schedule={group:'发布',milestone:'v1',revision:0,pinned:true,start:'2026-02-01',due:'2026-02-28'}
    const body={goalId:g.id,revision:g.revision,schedule}
    await expect(changes.setSchedule({...body,schedule:{...schedule,due:'2026-02-30'}})).rejects.toThrow()
    await changes.setSchedule(body)
    await expect(changes.setSchedule(body)).rejects.toThrow()
    await desktopAction(runtime,{action:'start',taskId:a.id,revision:a.revision})
    await desktopAction(runtime,{action:'review',taskId:a.id,revision:runtime.taskPool.service.get(a.id)!.revision})
    const notice=changes.notices(undefined)[0]!
    await changes.acknowledge({goalId:g.id,noticeId:notice.id,minutes:60})
    const again=await openProjectChanges(runtime,dir,()=>undefined)
    expect(again.schedule(g.id)).toEqual({...schedule,revision:1})
    expect(again.notices(undefined)).toEqual([])
    expect(runtime.taskPool.service.get(a.id)?.stage).toBe('verifying')
  }finally{await close()}
})
