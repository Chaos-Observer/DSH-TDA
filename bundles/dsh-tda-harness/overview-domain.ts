import type { ManualTask, Objective } from './task-types.ts'
export const categories = ['待决策','待核对','进行中','可开始','受阻','已通过','其他'] as const
export type Category = typeof categories[number]
export function worklist(goals: readonly Objective[], tasks: readonly ManualTask[],
  collaboration: (id:string)=>string, decisions: ReadonlySet<string>) {
  const byId = new Map(tasks.map(t=>[t.id,t]))
  const targets = new Map(goals.map(g=>[g.goalId,g]))
  const impact = new Map<string,number>()
  const rows = tasks.filter(t => t.proposalStatus !== 'rejected').map(task => {
    const waiting = (task.blockedBy ?? []).filter(id=>byId.get(id)?.outcome !== 'success')
    if (task.phase !== 'complete') for (const id of waiting) impact.set(id,(impact.get(id) ?? 0)+1)
    const goal = targets.get(task.goalId)
    const work = collaboration(task.id)
    const kind: Category = task.outcome === 'success' ? '已通过' :
      task.phase === 'complete' ? '其他' :
      decisions.has(task.id) || task.proposalPending ? '待决策' :
      task.phase === 'blocked' || waiting.length || task.blockedReason ? '受阻' :
      task.phase !== 'active' || goal?.phase !== 'active' ? '其他' :
      work === '待核对' || task.stage === 'verifying' ? '待核对' :
      work === '协作中' || task.stage === 'executing' ? '进行中' :
      task.stage === 'planning' && !task.ownerId ? '可开始' : '其他'
    return {task,goal,kind,waiting,work}
  })
  return rows.map(r=>({...r,impact:impact.get(r.task.id) ?? 0})).sort((a,b)=>
    categories.indexOf(a.kind)-categories.indexOf(b.kind) || Number(!!b.goal?.schedule?.pinned)-Number(!!a.goal?.schedule?.pinned) ||
    (a.goal?.schedule?.due||'9999').localeCompare(b.goal?.schedule?.due||'9999') || b.impact-a.impact || b.task.updatedAt-a.task.updatedAt)
}

export function simulate(rows: ReturnType<typeof worklist>, selected: readonly string[]) {
  const candidates = rows.filter(r=>r.impact && ['可开始','待核对','进行中'].includes(r.kind) && !r.waiting.length)
  const chosen = new Set(candidates.filter(r=>selected.includes(r.task.id)).map(r=>r.task.id))
  const affected = rows.filter(r=>r.kind === '受阻' && r.waiting.some(id=>chosen.has(id))).map(r=>{
    const remaining = r.waiting.filter(id=>!chosen.has(id))
    return {task:r.task, remaining, goal:r.goal}
  })
  return { candidates, chosen, affected }
}

export type DeskMemory={goal:string;filter:Category|'';query:string;limit:number;scroll:number}
export const initialDesk=():DeskMemory=>({goal:'',filter:'',query:'',limit:8,scroll:0})
export function nextAction(rows:ReturnType<typeof worklist>){
  const row=rows.find(r=>r.kind==='待决策'||r.kind==='待核对')??
    rows.find(r=>r.kind==='可开始'&&r.impact>0)??rows.find(r=>r.kind==='受阻')??
    rows.find(r=>r.kind==='可开始')??rows.find(r=>r.kind==='进行中')
  if(!row)return
  const {kind,work,impact,waiting,task}=row
  const action=kind==='待决策'?'核对决策':kind==='待核对'?work==='待核对'?'查看协作结果':'去验收':
    kind==='受阻'?'查看依赖':kind==='进行中'?'查看进度':'查看任务'
  const reason=kind==='待决策'?'任务提议或变更等待确认':kind==='待核对'?work==='待核对'?'Agent 已返回，先检查结果再采纳':'检查记录和证据后完成验收':
    kind==='受阻'?task.blockedReason||(waiting.length?'还需完成 '+waiting.length+' 项前置任务':'请检查阻塞原因'):
    kind==='进行中'?work==='协作中'?'Agent 正在执行，可查看运行详情':'查看负责人和最新记录':'前置条件已满足'
  return {row,action,reason:reason+(impact?' · 影响 '+impact+' 项后续任务':'')}
}

export function hasAcceptanceEvidence(task:ManualTask){
  return task.phase==='complete' && task.outcome==='success' && !!task.evidence?.some(text=>text.trim())
}

export function projectLabel(goal:Objective,goals:readonly Objective[]){
  return goals.some(g=>g.goalId!==goal.goalId && g.objective===goal.objective)
    ? goal.objective+' · '+goal.goalId : goal.objective
}
