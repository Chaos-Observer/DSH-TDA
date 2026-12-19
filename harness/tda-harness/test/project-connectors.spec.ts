import {expect,it} from 'vitest'
import {mkdtemp,readFile,writeFile,link} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {statistics,folder,connect,inspectBinding,archive} from '../src/project-connectors.ts'
import {openDesktopOrchestration} from '../src/desktop-orchestration.ts'
import {assembleRuntime} from '../src/runtime.ts'
import type {NativeBridge} from '../src/desktop-native.ts'
import type {DesktopModel} from '../src/desktop-model.ts'
import {smartPlan} from '../../../bundles/dsh-tda-harness/capabilities.ts'
import type {Binding} from '../../../bundles/dsh-tda-harness/capabilities.ts'

it('目标识别、静态格式路由和精确数值统计',()=>{
  const plan=smartPlan('统计销售金额；拟定检查清单；汇总对照表')
  expect(plan.steps.map(s=>s.format)).toEqual(['receipt','checklist','table'])
  expect(plan.steps[2]!.after).toEqual([0,1])
  expect(statistics('file.csv','人,金额\n"甲,乙",0.1\n乙,0.2','金额')).toContain('合计 0.3')
  expect(statistics('file.json','[{"金额":-2.04},{"金额":"2.04"}]','金额')).toContain('合计 0 ·')
  for(const s of ['金额,数量\n,1','金额,金额\n1,2','金额\n12个','金额\n1.1234567','金额\n"2'])expect(()=>statistics('x.csv',s,'金额')).toThrow()
})

async function fixture(){
  const dir=await mkdtemp(join(tmpdir(),'tda-adapter-'))
  const root=await mkdtemp(join(tmpdir(),'tda-exports-'))
  const runtime=await assembleRuntime({dir,displayEnabled:true})
  const goal=await runtime.goalTree.service.create('human',{objective:'复盘项目',completionCriteria:['可核对实际统计','取得业务回执']})
  const create=(subject:string)=>runtime.taskPool.service.create('human',{goalId:goal.id,subject})
  const a=await create('统计金额'),b=await create('取得业务回执')
  const c=await runtime.taskPool.service.create('human',{goalId:goal.id,subject:'生成报告',blockedBy:[a.id]})
  const base={root,sessionId:'fixture'}
  const native={roots:()=>[base],parents:()=>[]} as unknown as NativeBridge
  const calls:string[]=[]
  const llm:DesktopModel={listProviders:()=>[{id:'test'}],listModels:async()=>[{id:'writer'},{id:'judge'}],
    async *stream(options){
      calls.push(options.model)
      const text=options.model==='judge'?JSON.stringify({pass:true,quotes:['统计结果']}):'统计结果 '+options.messages[0]?.content[0]?.text
      yield {type:'block-end',block:{type:'text',text}}
      yield {type:'finish',reason:{kind:'stop'}}
    }}
  let linked=true
  const reopen=()=>openDesktopOrchestration(runtime,dir,()=>llm,native,()=>[],()=>linked)
  const svc=await reopen()
  const planId='test-plan'
  await svc.prepare({planId,goalId:goal.id,steps:[a,b,c].map(t=>({taskId:t.id,role:'sidekick',format:t===c?'document':'receipt'}))})
  const plan=()=>svc.snapshot().plans[0]!
  const csv=join(root,'list.csv')
  await writeFile(csv,'金额\n0.1\n0.2')
  const data:Binding={taskId:a.id,kind:'data',path:'list.csv',argument:'金额'}
  const exchange:Binding={taskId:b.id,kind:'exchange',path:'',argument:''}
  const connection={...base,archive:true,bindings:[data,exchange]}
  const control={planId,mode:'start',confirmed:true,connection,revision:0,provider:'test',model:'writer',outputLimit:512,
    owners:[c.id,b.id],fingerprint:plan().fingerprint,budgetRevision:0,reviewer:{provider:'test',model:'judge'}}
  return {root,dir,plan,svc,control,base,connection,unlink:()=>{linked=false},calls,reopen,csv,a,b,c,
    close:async()=>{await svc.close();await runtime.dispose()}}
}

it('跨应用回执拒绝错误编号，独立复核，数据改变仅重做受影响分支，重启可恢复',async()=>{
  const f=await fixture()
  try{
    await f.svc.control(f.control)
    const conn=f.plan().delegation!.connection!
    const dir=join(f.root,folder(conn))
    let delivered=0
    const next=async()=>{await f.svc.advance(async()=>{delivered++});await new Promise(r=>setTimeout(r,25))}
    for(let i=0;i<5;i++)await next()
    expect(f.calls).toEqual(['writer','judge'])
    expect(f.plan().delegation?.approved).toHaveLength(2)
    const request=JSON.parse(await readFile(join(dir,'request-2.json'),'utf8'))
    const response={...request,status:'success',reference:'fixture-21',summary:'已核对项目材料'}
    const result=join(dir,'result-2.json')
    await writeFile(result,JSON.stringify({...response,taskId:'other'}))
    await expect(inspectBinding(f.dir,f.plan(),conn.bindings[1]!)).rejects.toThrow()
    await writeFile(result,JSON.stringify(response))
    await writeFile(f.csv,'金额\n10\n25')
    const reopened=await f.reopen()
    try{
      for(let i=0;i<10;i++){
        await reopened.advance(async()=>{delivered++})
        await new Promise(r=>setTimeout(r,25))
      }
      const p=reopened.snapshot().plans[0]!
      expect(p.delegation?.state).toBe('done')
      expect(delivered).toBe(1)
      expect(p.delegation?.replan?.[0]?.affected).toEqual([f.a.id,f.c.id])
      expect(f.calls).toEqual(['writer','judge','writer','judge'])
      expect(await readFile(join(dir,'artifact-3.md'),'utf8')).toContain('合计 35')
      const file=join(dir,'artifact-1.txt')
      await writeFile(file,'外部更新')
      await expect(archive(f.dir,p)).rejects.toThrow()
      expect(await readFile(file,'utf8')).toBe('外部更新')
    }finally{await reopened.close()}
  }finally{await f.close()}
},15000)

it('拒绝越界、链接、撤销关联和变更后的测试，真实副本用例通过',async()=>{
  const f=await fixture()
  try{
    const bind=(b:Binding)=>connect(f.dir,f.plan(),[f.base],{...f.connection,bindings:[b]})
    const t:Binding={kind:'test',taskId:f.a.id,path:'math.cjs',argument:'math.test.cjs'}
    await writeFile(join(f.root,t.path),'module.exports=1+2')
    await writeFile(join(f.root,t.argument),"require('node:test')('sum',()=>require('node:assert').equal(require('./math.cjs'),3))")
    await expect(bind({...t,path:'../math.cjs'})).rejects.toThrow()
    await link(join(f.root,t.path),join(f.root,'linked.cjs'))
    await expect(bind(t)).rejects.toThrow()
    const source={...t,path:'original.cjs'}
    await writeFile(join(f.root,source.path),'module.exports=3')
    await writeFile(join(f.root,t.argument),"require('node:test')('sum',()=>require('node:assert').equal(require('./original.cjs'),3))")
    const connection=await bind(source)
    await f.svc.control({...f.control,connection})
    const b=f.plan().delegation!.connection!.bindings[0]!
    expect((await inspectBinding(f.dir,f.plan(),b)).note).toContain('通过 1 / 1')
    await writeFile(join(f.root,t.argument),'throw Error()')
    await expect(inspectBinding(f.dir,f.plan(),b)).rejects.toThrow('已改变')
    f.unlink()
    await f.svc.advance(async()=>{throw Error()})
    expect(f.plan().delegation?.message).toContain('等待原项目')
  }finally{await f.close()}
},15000)
