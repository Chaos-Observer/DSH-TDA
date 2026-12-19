import {formatIssue,exportContent} from '../../../bundles/dsh-tda-harness/deliverables.ts'
import {parseDiscussion} from '../src/conversation.ts'
import {expect,it,vi} from 'vitest'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {assembleRuntime} from '../src/runtime.ts'
import {startDesktopActions} from '../src/desktop-actions.ts'
import {openProjectChanges} from '../src/project-tools.ts'
import type {DesktopModel} from '../src/desktop-model.ts'

async function setup(bad=false,general=false){
  const dir=await mkdtemp(join(tmpdir(),'tda-delegation-'))
  const runtime=await assembleRuntime({dir,displayEnabled:true})
  const changes=await openProjectChanges(runtime,dir,()=>undefined)
  const g=await runtime.goalTree.service.create('human',{objective:'撰写介绍',completionCriteria:general?['行动安排','字段定义']:['包含适用范围']})
  const create=(subject:string)=>runtime.taskPool.service.create('human',{goalId:g.id,subject})
  const a=await create('范围'),b=await create('目标')
  const c=await runtime.taskPool.service.create('human',{goalId:g.id,subject:'成稿',blockedBy:general?[a.id]:[a.id,b.id]})
  const calls:string[]=[]
  let rejected=false
  const llm:DesktopModel={listProviders:()=>[{id:'local'}],listModels:async()=>[{id:'isolated'}],
    async *stream(options){
      const data=JSON.parse(options.messages[0]!.content[0]!.text)
      const check=!!data.待审正文
      calls.push(data.任务+(check?'复核':'起草'))
      const reject=bad||(!rejected&&data.任务==='范围'&&check)
      if(reject)rejected=true
      const output=check?JSON.stringify({pass:true,quotes:[reject?'无效引文':'适用范围']}):
        '适用范围包括'+data.任务+JSON.stringify(data.前置成果)
      const formatted=check?JSON.stringify({pass:true,quotes:['适用范围']}):
        data.任务==='目标'?'{"适用范围":"活动参与人"}':data.任务==='成稿'?
        (calls.filter(x=>x==='成稿起草').length===1?'错误格式':'- [ ] 适用范围核对\n- [ ] 内容审查'):'适用范围清单'
      yield {type:'block-end',block:{type:'text',text:general?formatted:output}}
      yield {type:'finish',reason:{kind:'stop'}}
    }}
  const api=await startDesktopActions(runtime,0,dir,()=>llm,undefined,changes)
  const url='http://127.0.0.1:'+api.port+'/desktop',origin='dsh-app://app'
  const initial=await (await fetch(url,{headers:{origin}})).json() as {key:string;build:string;scope:string}
  const post=async(body:Record<string,unknown>)=>{
    const res=await fetch(url,{method:'POST',headers:{origin,'content-type':'application/json','x-tda-desktop':initial.key},
      body:JSON.stringify({build:initial.build,scope:initial.scope,requestId:crypto.randomUUID(),...body})})
    if(!res.ok)throw Error(await res.text())
  }
  const planId='auto-test'
  await post({action:'prepare-orchestration',planId,goalId:g.id,steps:[a,b,c].map(t=>({taskId:t.id,role:'sidekick',...(general?{format:t===b?'json':t===c?'checklist':'document'}:{})}))})
  const plan=()=>api.runs().plans[0]!
  const control={action:'delegate-plan',revision:0,planId,budgetRevision:0}
  const start={...control,mode:'start',fingerprint:plan().fingerprint,model:'isolated',provider:'local',confirmed:true,outputLimit:512}
  return {dir,api,llm,start,control,post,plan,g,a,b,c,changes,calls,runtime,close:async()=>{await api.close();await runtime.dispose()}}
}

it('单次委托自动发现错误引文，返工后汇总并冻结交付',async()=>{
  const f=await setup()
  try{
    await expect(f.post({...f.start,confirmed:false})).rejects.toThrow()
    await f.post(f.start)
    await expect(f.post(f.start)).rejects.toThrow()
    await expect.poll(()=>f.plan().delegation?.state,{timeout:12500}).toBe('done')
    expect(f.calls).toHaveLength(8)
    expect(f.calls.slice(-2)).toEqual(['成稿起草','成稿复核'])
    expect(f.runtime.taskPool.service.get(f.c.id)?.progress).toContain('适用范围包括目标')
    expect(f.changes.review(f.g.id)?.coverage?.[0]?.tasks[0]?.id).toBe(f.c.id)
    expect(f.runtime.goalTree.service.get(f.g.id)?.outcome).toBe('success')
  }finally{await f.close()}
},16000)

it('错误引文到达上限后停止，不提前交付或启动下游',async()=>{
  const f=await setup(true)
  try{
    await f.post(f.start)
    await expect.poll(()=>f.plan().delegation?.state,{timeout:11000}).toBe('blocked')
    expect(f.calls).toHaveLength(8)
    expect(f.calls.some(v=>v.startsWith('成稿'))).toBe(false)
    expect(f.changes.review(f.g.id)).toBeUndefined()
    expect(f.runtime.goalTree.service.get(f.g.id)?.phase).toBe('active')
  }finally{await f.close()}
},14000)

it('委托暂停、过期命令拒绝、停止后释放项目',async()=>{
  const f=await setup()
  try{
    await f.post(f.start)
    await f.post({...f.control,mode:'pause',version:0})
    await expect(f.post({...f.control,mode:'resume',version:0})).rejects.toThrow()
    expect(f.plan().delegation?.state).toBe('paused')
    await f.post({...f.control,mode:'stop',version:1})
    expect(f.plan().delegation?.state).toBe('stopped')
  }finally{await f.close()}
})

it('通用项目可以在多个分支上独立验收，格式错误自动返工',async()=>{
  const f=await setup(false,true)
  try{
    await expect(f.post({...f.start,owners:[f.a.id,'foreign']})).rejects.toThrow()
    await f.post({...f.start,owners:[f.c.id,f.b.id]})
    await expect.poll(()=>f.plan().delegation?.state,{timeout:13000}).toBe('done')
    expect(f.calls.filter(v=>v==='成稿起草')).toHaveLength(2)
    expect(f.calls.filter(v=>v==='成稿复核')).toHaveLength(1)
    expect(f.changes.review(f.g.id)?.coverage?.map(x=>x.tasks[0]?.id)).toEqual([f.c.id,f.b.id])
  }finally{await f.close()}
},17000)

it('对话保留交付格式，未知格式拒绝，结构损坏的成果不能通过',()=>{
  const draft=(format:string)=>parseDiscussion({title:'通用',criteria:'有列名',steps:[{name:'计划',after:[],format}]})
  expect(draft('table').steps[0]?.format).toBe('table')
  expect(()=>draft('notreal')).toThrow()
  expect(formatIssue('json','[]')).not.toBe('')
  expect(formatIssue('table','[["甲","乙"],["单列"]]')).not.toBe('')
  expect(formatIssue('checklist','- [ ] 一项')).not.toBe('')
  expect(formatIssue('receipt','模型代填')).not.toBe('')
  expect(exportContent('table','[["甲","乙"],["=123",-5]]').content).toContain("'=123")
})

it('任务逐项写回中断后完成交付，已通过的步骤和模型调用不重复',async()=>{
  const f=await setup(false,true)
  const pool=f.runtime.taskPool.service
  const actual=pool.complete.bind(pool)
  let attempts=0
  const spy=vi.spyOn(pool,'complete').mockImplementation(async(...args)=>{
    if(++attempts===2)throw Error('interrupted during second step')
    return actual(...args)
  })
  let again:Awaited<ReturnType<typeof startDesktopActions>>|undefined
  try{
    await f.post(f.start)
    await expect.poll(()=>f.plan().delegation?.state,{timeout:13000}).toBe('blocked')
    expect(f.plan().delegation?.writing).toBe(true)
    const calls=f.calls.length
    const completed=pool.list({goalId:f.g.id}).filter(x=>x.outcome==='success')
    expect(completed).toHaveLength(1)
    await f.api.close()
    again=await startDesktopActions(f.runtime,0,f.dir,()=>f.llm,undefined,f.changes)
    const url='http://127.0.0.1:'+again.port+'/desktop'
    const origin='dsh-app://app'
    const fresh=await (await fetch(url,{headers:{origin}})).json() as {key:string;scope:string;build:string}
    const current=again.runs().plans[0]!.delegation!
    const reply=await fetch(url,{method:'POST',headers:{origin,'content-type':'application/json','x-tda-desktop':fresh.key},
      body:JSON.stringify({...f.control,mode:'resume',version:current.revision,requestId:crypto.randomUUID(),scope:fresh.scope,build:fresh.build})})
    expect(reply.ok).toBe(true)
    await expect.poll(()=>again?.runs().plans[0]?.delegation?.state,{timeout:4000}).toBe('done')
    expect(f.calls).toHaveLength(calls)
    expect(pool.get(completed[0]!.id)?.revision).toBe(completed[0]!.revision)
    expect(f.changes.review(f.g.id)?.frozen).toBe(true)
    expect(attempts).toBe(4)
  }finally{
    spy.mockRestore()
    if(again)await again.close()
    else await f.api.close()
    await f.runtime.dispose()
  }
},21000)
