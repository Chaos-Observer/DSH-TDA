// Exercise both built entries in a disposable RC4 host. Never connect to installed DSH.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
const root = resolve(import.meta.dirname, '..')
const pkg = join(root, 'harness/tda-harness/dist', process.argv.includes('--staging') ? 'dsh-tda-harness-staging' : 'dsh-tda-harness-bundle')
const deps = createRequire(resolve(process.argv[2], 'package.json'))
const load = name => import(pathToFileURL(deps.resolve('@deepseek-ai/' + name)).href)
const { Context } = await load('cordis')
const kit = await load('dsh-agent-loop-testkit')
const { LlmAdapter } = await load('dsh-llm')
const { default: plugin } = await import(pathToFileURL(join(pkg,'index.mjs')).href)
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const [mode,dir,scenario]=process.argv.slice(4)
if(!mode){
  for(const name of ['single','pair','four','damaged']){
    const scratch=mkdtempSync(join(tmpdir(),'tda-crash-'))
    for(const phase of ['run','recover']){
      const child=spawnSync(process.execPath,[fileURLToPath(import.meta.url),process.argv[2],'--staging',phase,scratch,name],
        {windowsHide:true,timeout:16000,encoding:'utf8'})
      assert.equal(child.status,phase==='run'?73:0,child.stderr)
    }
    console.log('PASS dispatch recovery '+name)
  }
}else{
  const journal=join(dir,'desktop-requests.json')
  const request=join(dir,'attempt.json')
  const log=join(dir,'calls.txt')
  if(mode==='recover'&&scenario==='damaged'){
    const records=JSON.parse(readFileSync(journal,'utf8'))
    records.entries.find(e=>e.state==='pending').dispatch.key='0'.repeat(64)
    writeFileSync(journal,JSON.stringify(records))
  }
  class CrashModel extends LlmAdapter{
    async listModels(provider){return [{id:'local',provider,name:'local'}]}
    async *stream(){
      writeFileSync(log,'call',{flag:'a'})
      process.exit(73)
    }
  }
  const ctx=new Context()
  await kit.mountAgentLoopTestDependencies(ctx,{workingDirectory:true})
  await kit.mountAgentLoopTestHarness(ctx)
  ctx.llm.registerAdapter(['fixture'],new CrashModel())
  await ctx.plugin(plugin,{dir,displayPort:0,desktopPort:0})
  const port=ctx.tdaHarness.desktopPort
  assert.ok(port&&port!==7392)
  const url='http://127.0.0.1:'+port+'/desktop'
  const headers={origin:'dsh-app://app'}
  const get=async()=>await (await fetch(url,{headers})).json()
  const info=await get()
  const payload=body=>JSON.stringify({requestId:crypto.randomUUID(),build:info.build,scope:info.scope,...body})
  const send=async raw=>{
    const res=await fetch(url,{method:'POST',headers:{...headers,'content-type':'application/json','x-tda-desktop':info.key},body:raw})
    assert.equal(res.status,200,await res.text())
  }
  const count=scenario==='pair'?2:scenario==='four'?4:1
  if(mode==='run'){
    const runtime=ctx.tdaHarness.runtime
    const goal=await runtime.goalTree.service.create('human',{objective:'crash',completionCriteria:[]})
    const goalId=goal.id,planId='interrupted-plan',steps=[]
    for(let i=0;i<count;i++){
      const t=await runtime.taskPool.service.create('human',{goalId,subject:'work '+i})
      steps.push({taskId:t.id,role:'sidekick'})
    }
    if(count===4)await send(payload({action:'configure-dispatch',policy:{...info.orchestration.policy,slots:4},confirmed:true}))
    await send(payload({action:'prepare-orchestration',goalId,planId,steps,outputBudget:2048}))
    await send(payload({action:'set-project-budget',goalId,limitFen:400,perRunFen:80,budgetRevision:0,confirmed:true}))
    const ref={planId,revision:0,provider:'fixture',model:'local',confirmed:true,outputLimit:512,budgetRevision:1}
    if(count>=2)await send(payload({...ref,count,action:'review-batch'}))
    const p=(await get()).orchestration.plans[0]
    const raw=payload(count>=2?{...ref,action:'start-batch',reviewId:p.review.id,items:p.review.items.map(({taskId,hash})=>({taskId,hash}))}:
      {...ref,action:'start-text',taskId:p.inputs[0].taskId,inputHash:p.inputs[0].hash})
    writeFileSync(request,raw)
    await send(raw)
    throw Error('expected model to exit')
  }
  try{
    assert.equal(info.actionsReady,scenario!=='damaged')
    assert.equal(info.pendingRecovery,scenario==='damaged')
    if(info.actionsReady)await send(readFileSync(request,'utf8'))
    const runs=(await get()).orchestration.plans[0].runs
    assert.equal(runs.length,count)
    assert.ok(runs.every(r=>r.state==='failed'&&r.reservedFen===80&&r.settledFen===undefined))
    assert.equal(readFileSync(log,'utf8'),'call')
  }finally{await ctx.fiber.dispose()}
}
