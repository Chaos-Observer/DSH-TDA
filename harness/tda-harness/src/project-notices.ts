import { createHash } from 'node:crypto';
import { asGoalId } from '@tda/kernel';
import type { ProjectLink, ProjectNotice, TaskChange } from '../../../bundles/dsh-tda-harness/project-domain.ts';
import type { HealthLog, ProjectNote } from '../../../bundles/dsh-tda-harness/brief-domain.ts';
import type { OrchestrationSnapshot } from '../../../bundles/dsh-tda-harness/orchestration-domain.ts';
import type { TdaRuntime } from './runtime.ts';

// Reconstruct actionable events from durable project records. Reading does not consume them.
export function projectNotices(runtime:TdaRuntime, work:OrchestrationSnapshot|undefined,
  links:ProjectLink[], records:TaskChange[], notes:ProjectNote[], seen:Set<string>, session?:string,healthLog?:(id:string)=>HealthLog) {
  const goals = new Map<string,boolean>();
  for (const link of links) {
    if ((session!==undefined && session!==link.sessionId) || link.notify==='off') continue;
    goals.set(link.goalId,link.notify==='all' || !!goals.get(link.goalId));
  }
  const notices:ProjectNotice[]=[];
  for (const [goalId,all] of goals) {
    const goal=runtime.goalTree.service.get(asGoalId(goalId));
    if (!goal || goal.clearedAt!==undefined ) continue;
    function add(kind:ProjectNotice['kind'], key:unknown, title:string, at:number, taskId?:string, runId?:string) {
      const id=createHash('sha256').update(JSON.stringify([goalId,kind,key])).digest('hex');
      if (!seen.has(id)) notices.push({id,goalId,objective:goal!.objective,title,kind,at,
        ...(taskId?{taskId}:{}),...(runId?{runId}:{})});
    }
    for(const plan of work?.plans??[]){
      const a=plan.delegation
      if(plan.goalId!==goalId||!a)continue
      if(a.state==='done'&&goal.outcome==='success')add('项目已交付',plan.id,plan.objective,a.at)
      if(a.state==='blocked'&&goal.phase==='active')add('委托需处理',[plan.id,a.revision],a.message,a.at)
    }
    if(goal.phase!=='active')continue
    for (const c of records) if (c.goalId===goalId && c.state==='pending') {
      add('变更待决策',c.id,c.subject,c.createdAt,c.taskId);
    }
    if (all) for (const n of notes) if (n.goalId===goalId && n.kind==='待确认' && n.resolvedAt===undefined) {
      add('问题待确认',n.id,n.text,n.at);
    }
    const plans=work?.plans.filter(p=>p.goalId===goalId && p.status==='prepared')??[];
    const runs=plans.flatMap(plan=>(plan.runs??[]).map(run=>({plan,run})))
      .sort((a,b)=>b.run.started-a.run.started);
    const log=healthLog?.(goalId);
    const tasks=runtime.taskPool.service.list({goalId:goal.id});
    const dependencies=new Map(tasks.map(t=>[String(t.id),t]));
    for (const task of tasks) {
      if (task.deletedAt!==undefined || task.phase!=='active' || task.proposal?.status==='rejected') continue;
      const key=[task.id,task.revision];
      if (task.proposal?.status==='pending_approval') {
        add('提议待决策',key,task.subject,task.updatedAt,task.id);
      } else if (task.stage==='verifying') {
        add('任务待验收',key,task.subject,task.updatedAt,task.id);
      } else {
        const latest=runs.find(x=>x.run.taskId===task.id);
        if(all&&log&&!task.blockedReason&&!task.blockedBy.some(id=>dependencies.get(id)?.outcome!=='success')&&
          !['ready','running','failed'].includes(latest?.run.state??'')){
          const updated=Math.max(task.updatedAt,latest?.run.ended??latest?.run.started??0,...task.blockedBy.map(id=>dependencies.get(id)?.updatedAt??0));
          const due=updated+log.days*86400000;
          if(Date.now()>=due)add('长期未更新',[...key,updated,log.revision],task.subject,due,task.id);
        }
        if (!latest) continue;
        const {plan,run}=latest;
        if (!plan.inputs?.some(i=>i.taskId===task.id && i.hash===run.inputHash)) continue;
        if (run.state==='failed' || run.state==='ready') {
          add(run.state==='failed'?'协作失败':'结果待核对',run.id,task.subject,run.ended??run.started,task.id,run.id);
        }
      }
    }
  }
  return notices.sort((a,b)=>b.at-a.at || a.id.localeCompare(b.id));
}
