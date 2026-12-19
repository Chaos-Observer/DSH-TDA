import {DispatchBoard,fleetStyle} from './dispatch-board.ts'
import { BudgetPanel } from './project-budget.ts'
import { createElement as h, useRef, useState } from 'react'
import { maxOutput, quota } from './quota.ts'
import { TextWork } from './text-work.ts'
import type { OrchestrationSnapshot, AgentRole } from './orchestration-domain.ts'
import type { ManualTask, Objective, Submit } from './workflow.ts'

const requestId = () => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
type Props = {
  data: OrchestrationSnapshot | null; goals: readonly Objective[]; tasks: readonly ManualTask[]
  submit: Submit; writable: boolean; pending: boolean; demo: boolean; initialGoal: string; changeGoal:(id:string)=>void; focus?: string; runFocus?: string
  verify:(task:ManualTask)=>void
  locate:(task:ManualTask,id?:string)=>void;open: (goalId: string) => void; newPlan: () => void
}
const roleLabel = (role: AgentRole) => role === 'lead' ? 'Lead · 汇总审查' : 'Sidekick · 收集证据'

export function Orchestration({ locate,verify,data, goals, tasks, submit, writable, pending, demo, initialGoal:goal, changeGoal:choose, focus, runFocus, open, newPlan }: Props) {
  const preparation = useRef({ signature: '', id: '' })
  const preparationId = () => {
    const signature = JSON.stringify([goal, selection, outputBudget])
    if (preparation.current.signature !== signature) preparation.current = { signature, id: 'orch-' + requestId() }
    return preparation.current.id
  }
  const [filter, setFilter] = useState(runFocus&&data?.plans.some(p=>p.status==='cancelled'&&p.runs?.some(r=>r.id===runFocus))?'all':'active')
  const [selection, select] = useState<string[]>([])
  const [multiplier, changeBudget] = useState(2)
  const outputBudget = selection.length * maxOutput * multiplier
  const [composing, compose] = useState(false)
  const [problem, warn] = useState('')
  const [working, wait] = useState(false)
  const label=(p:{goalId:string;objective:string})=>goals.find(g=>g.goalId===p.goalId)?.objective??p.objective
  const allPlans = data?.plans ?? []
  const runs = allPlans.flatMap(plan=>(plan.runs??[]).map(run=>({
    plan, run, current: plan.status==='prepared' && plan.inputs?.some(i=>i.taskId===run.taskId && i.hash===run.inputHash),
    time:run.adoptedAt??run.ended??run.started
  }))).sort((a,b)=>Number(b.run.state==='running')-Number(a.run.state==='running')||b.time-a.time)
  const stages = {running:'运行中',ready:'待核对',failed:'失败',cancelled:'已取消',adopted:'已采纳'}
  const aggregate = {
    goals:new Set(allPlans.map(p=>p.goalId)).size, plans:allPlans.length,
    running:runs.filter(x=>x.run.state==='running').length,
    ready:runs.filter(x=>x.run.state==='ready' && x.current).length,
    cancelled:runs.filter(x=>x.run.state==='cancelled').length,
    tokens:runs.reduce((sum,x)=>sum+(x.run.usage?.total??0),0)
  }
  const items = allPlans.filter(p => (!goal || p.goalId === goal) &&
    (filter === 'all' || (filter === 'cancelled' ? p.status === 'cancelled' : p.status !== 'cancelled')))
    .slice().sort((a, b) => Number(b.id === focus) - Number(a.id === focus) || b.createdAt - a.createdAt)
  const candidates = tasks.filter(t => t.goalId === goal && t.phase === 'active' && !t.ownerId && !t.proposalPending &&
    (t.stage === 'planning' || t.stage === 'waiting'))
  const send = async (body: Record<string, unknown>) => {
    if (working || pending || !writable || demo) return
    wait(true); warn('')
    try { await submit(body); compose(false); select([]) }
    catch (e) { warn(e instanceof Error && e.message ? e.message : '操作未完成，请刷新检查。') }
    finally { wait(false) }
  }
  const actDisabled = !writable || pending || working || demo || !data?.durable || !data.healthy
  return h('section', { className: 'tda-orchestration' },
    h('div', { className: 'tda-home-line' },
      h('div', null, h('h2', null, '协作编排'), h('p', null, '按成果委托项目，自动推进依赖、复核和交付。')),
      h('button', { type: 'button', className: 'tda-action', disabled: !writable || demo || pending, onClick: newPlan }, '＋ 新建协作计划')),
    h('style',null,fleetStyle),
    data&&!demo?h(DispatchBoard,{data,goals,goal,tasks,send,disabled:actDisabled,locate:(task,id)=>{setFilter('all');locate(task,id)}}):null,
    h('section', { className: 'tda-executor-card', 'aria-label': '执行通道状态' },
      h('strong', null, demo ? '示例数据 · 不连接执行器' : !data ? '编排接口尚未连接' : !data.healthy ? '编排记录异常 · 已暂停写入'
        : data.models?.length ? '文字协作 · ' + data.models.length + ' 个 DSH 模型可选' : '未发现可用的 DSH 模型 · 可保存分工'),
      h('p', null, '每批受并发与额度限制，每项限时 90 秒。采纳结果后到任务详情验收。'),
      !demo && data ? h('small', null, data.parents?.length ? '可绑定 ' + data.parents.length + ' 个 DSH 父会话 · 已禁用工具'
        : '暂无可用父会话。请先在 DSH 打开对话，并确认支持子 Agent。') : null,
      !demo && data && !data.durable ? h('p', { role: 'alert' }, '当前服务没有配置持久目录，无法保存编排准备单。') : null),
    h('div', { className: 'tda-orch-tools' },
      h('label', null, '所属目标', h('select', { value: goal, onChange: (e: { target: { value: string } }) => {
        choose(e.target.value); compose(false); select([]); warn('')
      } }, h('option', { value: '' }, '全部目标'),
        ...goals.map(g => h('option', { key: g.goalId, value: g.goalId }, g.objective)))),
      h('div', { role: 'group', 'aria-label': '准备单状态' },
        ...[['active', '当前'], ['cancelled', '已撤回'], ['all', '全部记录']].map(([id, label]) =>
          h('button', { key: id, type: 'button', className: 'tda-filter' + (filter === id ? ' active' : ''),
            'aria-pressed': filter === id, onClick: () => setFilter(id!) }, label))),
      h('button', { type: 'button', className: 'tda-preview', disabled: actDisabled || !goal,
        title: goal ? '从当前目标选择已有任务' : '先选择一个目标',
        onClick: () => { compose(!composing); select([]); warn('') } }, composing ? '收起任务选择' : '从已有任务准备')),
    composing ? h('section', { className: 'tda-orch-compose' },
      h('h3', null, '选择已有任务 · ' + selection.length + ' / 20'),
      h('p', null, '已认领和已完成的任务不可选。前置数量大于 1 的步骤建议由 Lead 汇总，其余由 Sidekick 收集证据。'),
      ...candidates.map(t => h('label', { key: t.id }, h('input', { type: 'checkbox', checked: selection.includes(t.id),
        disabled: working || pending || (!selection.includes(t.id) && selection.length >= 20),
        onChange: () => select(ids => ids.includes(t.id) ? ids.filter(id => id !== t.id) : [...ids, t.id]) }), t.subject ?? t.id)),
      selection.length ? h('label', null, '共享输出额度',
        h('select', { value: multiplier, onChange: (e: { target: { value: string } }) => changeBudget(Number(e.target.value)) },
          ...[1, 2].map(n => h('option', { key: n, value: n }, selection.length * maxOutput * n + ' tokens')))) : null,
      !candidates.length ? h('p', null, '当前目标没有可准备的待执行任务。') : null,
      h('button', { type: 'button', className: 'tda-action', disabled: actDisabled || !selection.length,
        onClick: () => void send({ action: 'prepare-orchestration', planId: preparationId(), outputBudget, goalId: goal,
          steps: selection.map(id => ({ taskId: id, role: (tasks.find(t => t.id === id)?.blockedBy?.length ?? 0) > 1 ? 'lead' : 'sidekick' })) }) },
        working ? '正在保存…' : '保存准备单 · 不启动')) : null,
    problem ? h('p', { role: 'alert' }, problem) : null,
    h('p', { className: 'tda-orch-count', role: 'status' }, '当前范围 ' + items.length + ' 份准备单'),
    goal&&data&&!demo?h(BudgetPanel,{key:JSON.stringify([goal,data.budgets?.find(b=>b.goalId===goal)?.revision]),data,goalId:goal,
      active:goals.some(g=>g.goalId===goal&&g.phase==='active'),disabled:actDisabled,send}):null,
    !goal && !demo ? h('section',{className:'tda-agent-summary','aria-label':'Agent 工作台汇总'},
      h('strong',null,'Agent 工作台汇总'),
      h('span',null,aggregate.goals+' 个目标 · '+aggregate.plans+' 份准备单'),
      h('span',null,'运行中 '+aggregate.running+' · 待核对 '+aggregate.ready+' · 已取消运行 '+aggregate.cancelled),
      h('span',null,'已上报 '+aggregate.tokens.toLocaleString()+' tokens'),
      runs.length ? h('details',{style:{flexBasis:'100%'}},
        h('summary',null,'跨目标运行记录 · '+runs.length),
        ...runs.map(({plan,run,current,time})=>h('details',{key:run.id,className:'tda-health-summary'},
          h('summary',null,(run.phase?(run.phase==='check'?'自主复核':'自主起草'):run.state==='ready'&&!current?'结果已失效':stages[run.state])+' · '+label(plan)+' / '+
            (plan.steps.find(t=>t.taskId===run.taskId)?.subject??run.taskId)+' · '+new Date(time).toLocaleString()),
          h('small',null,'目标 '+plan.goalId+' · 运行 '+run.id+' · '+run.model+' · '+(run.usage?run.usage.total+' tokens':'用量未上报')),
          run.childId?h('small',null,'子会话 '+run.childId):null,
          run.reason||run.output?h('pre',null,run.reason||run.output):null,
          h('button',{onClick:()=>{choose(plan.goalId); setFilter('all');select([]);compose(false)}},'查看该目标的准备单')))) : null) : null,
    ...items.map(p => h('article', { key: p.id, className: 'tda-prepared-card' },
      h('div', { className: 'tda-home-line' }, h('strong', null, label(p)),
        h('span', { className: 'tda-pill tda-' + (p.status === 'cancelled' ? 'gray' : p.delegation?.state==='done'?'green':p.stale ? 'red' : 'amber') },
          p.status === 'cancelled' ? '已撤回' : p.delegation?({active:'自主执行',paused:'暂停',blocked:'需要处理',done:'已交付',stopped:'已停止'})[p.delegation.state]:p.completed === p.steps.length ? '已验收' :
            p.runs?.some(r => r.state === 'running') ? '执行中' :
            p.runs?.some(r => r.state === 'ready' && p.inputs?.some(i => i.hash === r.inputHash)) ? '待核对' : p.inputs?.length && data?.models?.length ? quota(p).available < 256 ? '额度不足' : '可生成' : p.stale ? '版本已变化' : '已准备')),
      h('p', null, p.steps.length + ' 项任务 · ' + p.independent + ' 项依赖已满足 · ' + p.completed + ' 项通过验收'),
      h('small', null, '保存于 ' + new Date(p.createdAt).toLocaleString() + ' · ' + p.id),
      ...p.steps.flatMap(step=>{
        const task=tasks.find(t=>t.goalId===p.goalId&&t.id===step.taskId&&t.phase==='active'&&t.stage==='verifying')
        if(!task||!p.runs?.some(r=>r.taskId===step.taskId&&r.state==='adopted'))return []
        return [h('div',{className:'tda-health-summary',key:'verify-'+step.taskId},
          h('strong',null,'待验收 · '+step.subject),h('small',null,'结果已写入工作记录，核对证据后可完成任务。'),
          h('button',{type:'button',className:'tda-action',disabled:pending,onClick:()=>verify(task)},'去验收'))]
      }),
      h(TextWork, { policy:data?.policy,plan: p, ledger:data?.budgets?.find(b=>b.goalId===p.goalId),plans:allPlans, runFocus: runFocus ?? '', batch: (data?.batchLimit??1)>=2, parents: data?.parents ?? [], models: data?.models ?? [], disabled: actDisabled, send }),
      p.status === 'prepared' ? h('details', null, h('summary', null, '文件操作与子 Agent 条件'), h('ul', { className: 'tda-orch-reasons' }, ...p.reasons.map(r => h('li', { key: r }, r)))) : null,
      h('details', null, h('summary', null, '核对任务分工与保存版本'),
        ...p.steps.map((step, i) => h('div', { className: 'tda-prepared-step', key: step.taskId },
          h('b', null, String(i + 1).padStart(2, '0')), h('div', null, h('strong', null, step.subject),
            h('small', null, step.taskId + ' · 保存版本 ' + step.revision + ' · ' + roleLabel(step.role)),
            h('small', null, step.blockedBy.length ? '等待 ' + step.blockedBy.map(id => p.steps.find(s => s.taskId === id)?.subject ?? id).join('、') : '无前置依赖'))))),
      h('div', { className: 'tda-controls' },
        h('button', { type: 'button', className: 'tda-preview', onClick: () => open(p.goalId) }, '查看目标任务'),
        p.status === 'prepared' ? h('button', { type: 'button', className: 'tda-preview', disabled: actDisabled,
          onClick: () => void send({ action: 'cancel-orchestration', planId: p.id, revision: p.revision }) },
          '撤回准备单') : null),
      h('small', null, '准备单不代表已授权。撤回保留记录，也不删除目标任务。'))),
    !items.length ? h('div', { className: 'tda-orch-empty' }, h('h3', null, '这个范围还没有准备单'),
      h('p', null, '新建计划时选择 Agent 协作准备，或选择目标后从已有任务建立。'),
      !goal ? h('small', null, '每份准备单只包含同一个目标的任务。') : null) : null)
}

export const orchestrationStyle = `
.tda-run-focus{padding:12px;border:1px solid #239780;border-radius:10px;background:var(--soft);scroll-margin-block:15px}
.tda-run-focus>strong{display:block}.tda-run-focus:focus-visible{outline:2px solid #239780}
.tda-quota{padding:12px 14px;margin:12px 0;background:var(--soft);border-radius:10px;font-size:13px}
.tda-quota meter{display:block;width:100%;height:14px;accent-color:#278171;margin:5px 0}
.tda-quota label{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.tda-orchestration .tda-quota select{width:auto;margin:0}
.tda-run-stats{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:baseline;padding:12px;background:var(--soft);border-radius:9px;margin:12px 0;font-size:13px;font-variant-numeric:tabular-nums}
.tda-run-stats small{width:100%;margin:0}.tda-orchestration .tda-text-work select{width:100%;min-width:0}
.tda-text-work section{margin-top:12px;border-top:1px solid var(--edge);padding-top:12px;overflow-wrap:anywhere}
.tda-text-work label,.tda-text-work small{display:block;margin-top:8px}
.tda-text-work select{max-width:100%;display:block;padding:9px;border-radius:8px;border:1px solid var(--edge);background:var(--paper);color:inherit;margin:6px 0}
.tda-text-work pre{font:inherit;line-height:1.7;white-space:pre-wrap;overflow-wrap:anywhere;max-height:300px;overflow:auto;background:var(--soft);padding:12px}
.tda-orchestration{max-width:1120px;margin:auto;padding:clamp(14px,3cqw,34px)}
 .tda-agent-summary{display:flex;flex-wrap:wrap;gap:8px 18px;padding:12px;margin:10px 0;border:1px solid var(--edge);border-radius:10px;background:var(--soft);align-items:baseline}.tda-agent-summary strong{width:100%}.tda-orchestration h2{font-size:21px;margin:0}.tda-orchestration h3{font-size:15px;margin:0 0 10px}
.tda-orchestration p{color:var(--muted);font-size:13px;line-height:1.65;margin:8px 0}
.tda-orchestration small{color:var(--muted);font-size:12px;overflow-wrap:anywhere}
.tda-executor-card{margin:22px 0 16px;padding:16px 18px;background:var(--paper);border:1px solid var(--edge);border-left:3px solid #d49a44;border-radius:12px}
.tda-orch-tools{display:flex;align-items:end;justify-content:space-between;flex-wrap:wrap;gap:14px;margin:18px 0}
.tda-orch-tools label{display:flex;flex-direction:column;gap:6px;font-size:12px;min-width:0;max-width:100%}
.tda-orch-tools select{min-width:160px;max-width:100%;padding:9px;font:inherit;color:inherit;background:var(--paper);border:1px solid var(--edge);border-radius:8px}
.tda-orch-tools [role=group]{display:flex;gap:4px}.tda-orchestration .tda-filter{min-height:34px}
.tda-prepared-card,.tda-orch-compose{border:1px solid var(--edge);border-radius:14px;padding:18px;background:var(--paper);margin:12px 0}
.tda-orch-reasons{padding-left:18px;line-height:1.8;color:var(--muted);font-size:12px}
.tda-orchestration details{border-top:1px solid var(--edge);margin-top:12px;padding-top:10px}
.tda-orchestration summary{cursor:pointer;font-size:13px;font-weight:500}
.tda-prepared-step{display:flex;gap:12px;padding:12px 0;border-bottom:1px solid var(--edge);overflow-wrap:anywhere}
.tda-prepared-step div{min-width:0}.tda-prepared-step strong{display:block;font-size:13px}.tda-prepared-step small{display:block;margin-top:4px}
.tda-orch-compose label{display:flex;align-items:center;gap:8px;padding:8px 0;font-size:13px}
.tda-orch-compose input{accent-color:#278171}
.tda-orch-empty{text-align:center;padding:36px 12px;border:1px dashed var(--edge);border-radius:12px}
.tda-orchestration [role=alert]{color:#b54632}
`
