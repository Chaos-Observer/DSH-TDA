import {quota,projectBalance,yuan} from '../../../bundles/dsh-tda-harness/quota.ts';
import { asGoalId } from '@tda/kernel';
import type { ProjectBrief, BriefRow } from '../../../bundles/dsh-tda-harness/brief-domain.ts';
import type { ProjectServices } from './project-tools.ts';
import type { TdaRuntime } from './runtime.ts';
import { DesktopInputError } from './desktop-input.ts';

export function projectBrief(runtime:TdaRuntime, services:ProjectServices, goalId:string, now=Date.now()):ProjectBrief {
  const goal = runtime.goalTree.service.get(asGoalId(goalId));
  if (!goal || goal.clearedAt !== undefined) throw new DesktopInputError('目标已移除。');
  if (!services.changes.healthy) throw new DesktopInputError('项目记录不可读取，请核对文件后重试。');
  const memory = services.changes.memory(goalId);
  const pool = runtime.taskPool.service;
  const all = pool.list({ goalId:goal.id }).filter(t=>t.deletedAt===undefined && t.proposal?.status !== 'rejected');
  const byId = new Map(all.map(t=>[String(t.id),t]));
  const impact = new Map<string,number>();
  for (const t of all) if (t.phase !== 'complete') for (const id of t.blockedBy) {
    if (byId.get(id)?.outcome !== 'success') impact.set(id,(impact.get(id)??0)+1);
  }
  const snapshot = services.runs();
  const plans = (snapshot?.plans ?? []).filter(p=>p.goalId===goalId);
  const runs = plans.flatMap(p=>p.runs??[]).sort((a,b)=>b.started-a.started);
  const ledger=snapshot?.budgets?.find(b=>b.goalId===goalId);
  const funds=ledger?{
    ...projectBalance(plans,ledger),limitFen:ledger.limitFen,perRunFen:ledger.perRunFen,
    unsettled:runs.filter(r=>r.reservedFen!==undefined&&r.state!=='running'&&r.settledFen===undefined).length
  }:undefined;
  const affordable=funds?Math.max(0,Math.floor(funds.remaining/funds.perRunFen)):Infinity;
  const pending = new Set(services.changes.list(snapshot).filter(c=>c.goalId===goalId).map(c=>c.taskId));
  const risks:string[] = [];
  const questions=memory.notes.filter(n=>n.kind==='待确认'&&!n.resolvedAt);
  if (questions.length) risks.push(questions.length+' 个问题待确认');
  if(funds&&goal.phase==='active'){
    if(funds.unsettled)risks.push(funds.unsettled+' 笔运行费用待核账，共预留 '+yuan(funds.held));
    if(!affordable)risks.push('项目余额不足一次预留，请核对账单或调整预算');
  }
  const stale=plans.filter(p=>p.status==='prepared' && p.stale && p.completed<p.steps.length).length;
  if(stale && goal.phase==='active') risks.push(stale+' 份准备单有版本变化，执行前请核对');
  const healthLog=services.changes.healthLog(goalId);
  const attention:string[]=[];
  let waitingCount=0, delayed=0;
  const tasks:BriefRow[]=all.map(t=>{
    const waiting=t.blockedBy.filter(id=>byId.get(id)?.outcome!=='success');
    const count=impact.get(t.id)??0;
    const recent=runs.filter(r=>r.taskId===t.id);
    const ready=plans.some(p=>p.status==='prepared' && p.runs?.some(r=>r.taskId===t.id && r.state==='ready' && p.inputs?.some(i=>i.hash===r.inputHash)));
    const idle=Math.floor((now-Math.max(t.updatedAt,...recent.map(r=>r.ended??r.started),...t.blockedBy.map(id=>byId.get(id)?.updatedAt??0)))/86400000);
    let state='可开始', reason=count?'影响 '+count+' 项后续任务':'前置已满足';
    if (waiting.length && t.phase!=='complete') waitingCount++;
    if (t.phase==='complete') {
      state=t.outcome==='success'?'已通过':'已结束';
      reason=t.evidence?.length?'有验收记录':'缺少验收证据';
      if(!t.evidence?.length) risks.push(t.subject+' · '+reason);
    } else if (t.phase==='paused') { state='暂停'; reason='任务已暂停'; }
    else if (goal.phase!=='active') { state='暂停'; reason='目标未激活'; }
    else if (recent.some(r=>r.state==='running')) { state='协作中';reason='等待 Agent 返回'; }
    else if (pending.has(t.id)||t.proposal?.status==='pending_approval') {state='待决策';reason='核对任务提议或修改申请';}
    else if (t.budget.zone!=='normal') {state='预算受限';reason='检查任务预算';risks.push(t.subject+' · '+reason);}
    else if (waiting.length || t.phase==='blocked' || t.blockedReason) {
      state='受阻';reason=t.blockedReason?.message || (waiting.length ? '等待 '+waiting.map(id=>byId.get(id)?.subject??id).join('、') : '检查阻塞原因');
      risks.push(t.subject+' · '+reason);
    } else if (ready || t.stage==='verifying') {state='待核对';reason=ready?'查看 Agent 结果':'核对工作记录并验收';}
    else if (t.phase!=='active'||t.stage!=='planning'||t.ownerId||t.recurrence) {state='跟进中';reason=t.ownerId?'已有负责人':'检查当前阶段';}
    if(t.phase!=='complete' && goal.phase==='active'){
      if(idle>=healthLog.days && !waiting.length && !['暂停','协作中','受阻'].includes(state)) { delayed++; attention.push(t.id); risks.push(t.subject+' · '+idle+' 天未更新'); }
      if(recent[0]?.state==='failed') risks.push(t.subject+' · 最近协作失败，请检查后再试');
    }
    return { id:t.id,title:t.subject,state,reason,impact:count,evidence:[...(t.evidence??[])] };
  });
  const order=['待决策','待核对','可开始','跟进中'];
  const suggested=tasks.filter(t=>order.includes(t.state)).sort((a,b)=>order.indexOf(a.state)-order.indexOf(b.state)||b.impact-a.impact).slice(0,3).map(t=>t.id);
  const states={running:'运行中',ready:'已返回',adopted:'已采纳',cancelled:'已取消',failed:'失败'};
  const waiting=waitingCount;
  const paused=tasks.filter(t=>t.state==='暂停').length;
  const healthState=delayed?'长期未更新':paused?'已暂停':waiting?'等待前置':risks.length?'需关注':'正常';
  const healthSummary=delayed?'有任务已达 '+healthLog.days+' 天未更新，请确认进度':paused?'有暂停的任务，请核对恢复条件':waiting?'请先完成前置验收':risks[0]??'当前没有待处理风险';
  const baseline=plans.slice().sort((a,b)=>a.createdAt-b.createdAt)[0];
  const before=new Map(baseline?.steps.map(t=>[t.taskId,t.subject]));
  const retrospective= (goal.outcome==='success' && services.changes.review(goalId)) || {
    frozen:false,at:now,revision:goal.revision,criteria:[...goal.completionCriteria],
    risks:[...questions.map(n=>'待确认 · '+n.text), ...risks.slice(questions.length?1:0)],
    passed:all.filter(t=>t.outcome==='success').length,
    usage:runs.reduce((sum,r)=>sum+(r.usage?.total??0),0),
    unreported:runs.filter(r=>!r.usage).length,
    failed:runs.filter(r=>r.state==='failed').length,
    cancelled:runs.filter(r=>r.state==='cancelled').length,
    runs:runs.map(r=>({id:r.id,taskId:r.taskId,model:r.model,state:states[r.state],...(r.usage?{total:r.usage.total}:{})})),
    ...(baseline?{baseline:baseline.id}:{}),
    summary:baseline?'对照首份准备单 '+baseline.id+' · '+baseline.steps.length+' 项，当前 '+tasks.length+' 项':'缺少准备单，仅列出当前 '+tasks.length+' 项任务',
    rows:[...tasks.map(t=>{
      const original=before.get(t.id);
      const change=!baseline?'':original===undefined?'新增 · ':original!==t.title?'改名 · ':'';
      return {id:t.id,...(original!==undefined?{before:original}:{}),after:t.title,state:change+t.state,evidence:t.evidence};
    }),...(baseline?.steps??[]).filter(t=>!byId.has(t.taskId)).map(t=>({id:t.taskId,before:t.subject,state:'未列入当前清单',evidence:[]}))],
  };
  const policy=snapshot?.policy
  const occupied=snapshot?.plans.flatMap(p=>p.runs??[]).filter(r=>r.state==='running').length??0
  const held=policy&&(policy.paused||(!policy.native&&!policy.direct)||(policy.budgetRequired&&!funds))
  const capacity=held?0:Math.min(2,Math.max(0,(policy?.slots??snapshot?.batchLimit??1)-occupied))
  const busy=!capacity
  const options=plans.filter(p=>p.status==='prepared' && !p.stale).map(plan=>{
    const available=quota(plan).available;
    const candidates=tasks.filter(t=>t.state==='可开始' && plan.inputs?.some(i=>i.taskId===t.id))
      .sort((a,b)=>b.impact-a.impact);
    const ready=candidates.slice(0,Math.min(capacity, affordable, Math.floor(available/256)));
    return {plan,available,ready,candidates};
  }).sort((a,b)=>b.ready.length-a.ready.length || b.plan.createdAt-a.plan.createdAt);
  const selected=options[0];
  const batchReady=selected?.ready??[];
  const reason=held?'工作区暂停派发、通道关闭或尚未配置预算':!affordable?'项目余额不足一次预留，请先核账或调整预算':!selected?'请先保存有效准备单，或更新已失效的版本':busy?'并行名额已占用，等待运行结束后重算':
    !selected.candidates.length?'没有满足前置条件的可执行输入':selected.available<256?'输出额度不足 256 tokens':
    (batchReady.length===2?'按后续影响排序':affordable===1&&selected.candidates.length>1?'项目余额仅够一项':'仅一项候选')+' · 剩余额度 '+selected.available+' tokens · '+
    (snapshot?.parents?.some(p=>p.limit-p.running>=batchReady.length)?'父会话名额可用':'父会话名额不足，可核对直接生成方式');
  return {goalId,...(funds?{funds}:{}),title:goal.objective,at:now,criteria:[...goal.completionCriteria],tasks,risks,suggested,delivered:goal.outcome==='success',
    notes:memory.notes, noteHistory:memory.noteHistory, health:{...healthLog,attention:attention.sort(),state:healthState,summary:healthSummary,waiting,paused,delayed}, batch:{taskIds:batchReady.map(t=>t.id),limit:2,reason,...(selected?{planId:selected.plan.id,revision:selected.plan.revision}:{} )}, retrospective, changes:memory.changes.map(r=>({pending:'待处理',accepted:'已应用',declined:'已退回'})[r.state]+' · '+r.before+' → '+r.subject+' · '+r.reason),
    runs:runs.slice(0,10).map(r=>(byId.get(r.taskId)?.subject??r.taskId)+' · '+states[r.state]+' · '+r.model+' · '+(r.usage?r.usage.total+' tokens':'用量未上报'))};
}
