import type {ManualTask,Objective} from './task-types.ts'
import type {OrchestrationSnapshot} from './orchestration-domain.ts'
import {defaultPolicy} from './orchestration-domain.ts'
import {projectBalance,quota} from './quota.ts'

export function fairQueue(data:OrchestrationSnapshot,tasks:readonly ManualTask[],goals:readonly Objective[]=[]){
  const policy=data.policy??defaultPolicy
  const runs=data.plans.flatMap(p=>(p.runs??[]).map(r=>({p,r})))
  const busy=runs.filter(({r})=>r.state==='running').length
  const next:(ManualTask&{impact:number;planId:string})[]=[]
  if(policy.paused||!data.healthy||!data.models?.length||(!policy.direct&&(!policy.native||!data.parents?.some(p=>p.limit>p.running))))return {busy,next}
  const seen=new Set(runs.filter(({p,r})=>r.state==='running'||(p.status==='prepared'&&r.state==='ready'&&p.inputs?.some(i=>i.hash===r.inputHash))).map(({r})=>r.taskId))
  const buckets=new Map<string,typeof next>()
  const caps=new Map<string,number>()
  const credits=new Map<string,number>()
  for(const plan of [...data.plans].sort((a,b)=>b.createdAt-a.createdAt)){
    if(plan.status!=='prepared'||plan.stale)continue
    const id=plan.goalId
    const budget=data.budgets?.find(b=>b.goalId===id)
    const cap=budget?Math.floor(projectBalance(data.plans,budget).remaining/budget.perRunFen):policy.budgetRequired?0:Infinity
    if(cap<=0||quota(plan).available<256)continue
    caps.set(id,cap);credits.set(plan.id,Math.floor(quota(plan).available/256))
    const bucket=buckets.get(id)??[]
    for(const input of plan.inputs??[]){
      const task=tasks.find(t=>t.goalId===id&&t.id===input.taskId)
      if(!task||seen.has(task.id)||task.proposalPending||task.phase!=='active')continue
      seen.add(task.id)
      bucket.push({...task,planId:plan.id,impact:tasks.filter(t=>t.goalId===id&&t.phase!=='complete'&&t.blockedBy?.includes(task.id)).length})
    }
    buckets.set(id,bucket)
  }
  const last=(id:string)=>runs.reduce((n,x)=>x.p.goalId===id?Math.max(n,x.r.started):n,0)
  const meta=new Map(goals.map(g=>[g.goalId,g.schedule]))
  const groups=[...buckets].sort(([a],[b])=>Number(!!meta.get(b)?.pinned)-Number(!!meta.get(a)?.pinned)||
    (meta.get(a)?.due||'9999').localeCompare(meta.get(b)?.due||'9999')||last(a)-last(b)||a.localeCompare(b))
  for(const [,rows] of groups)rows.sort((a,b)=>b.impact-a.impact||a.updatedAt-b.updatedAt)
  while(next.length<policy.slots-busy){
    const count=next.length
    for(const [id,rows] of groups){
      if(next.length>=policy.slots-busy)break
      const row=rows.find(t=>credits.get(t.planId)!>0)
      if(!row||caps.get(id)!<=0)continue
      rows.splice(rows.indexOf(row),1)
      caps.set(id,caps.get(id)!-1);credits.set(row.planId,credits.get(row.planId)!-1)
      next.push(row)
    }
    if(count===next.length)break
  }
  return {busy,next}
}
