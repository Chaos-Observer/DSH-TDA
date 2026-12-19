import type { ManualTask, Objective } from './task-types.ts'
import type { OrchestrationSnapshot } from './orchestration-domain.ts'

export type Artifact = {
  id: string; task: ManualTask; goal: Objective; at: number; title: string; text: string
  origin: string; state: '待核对' | '已采纳' | '已验收' | '历史版本' | '工作记录'
  usage?: number; version: number
}

export function artifacts(goals: readonly Objective[], tasks: readonly ManualTask[], data: OrchestrationSnapshot | null) {
  const result: Artifact[] = []
  const goalsById = new Map(goals.map(g => [g.goalId, g]))
  const byTask = new Map(tasks.map(t => [t.id, t]))
  const saved = new Map<string, string>()
  for (const p of data?.plans ?? []) for (const r of p.runs ?? []) {
    const task = byTask.get(r.taskId)
    const goal = goalsById.get(p.goalId)
    if (r.phase==='check' || !r.output || !task || !goal || task.goalId !== p.goalId) continue
    const adopted = r.state === 'adopted' && r.output === task.progress
    if (adopted) saved.set(task.id, r.id)
    const ready = r.state === 'ready' && p.status === 'prepared' && p.inputs?.some(i => i.taskId === r.taskId && i.hash === r.inputHash)
    result.push({ id: r.id, task, goal, at: r.ended ?? r.started, title: task.subject ?? task.id, text: r.output,
      origin: (r.childId ? '子 Agent' : '文字协作') + ' · ' + r.provider + ' / ' + r.model,
      state: adopted ? task.outcome === 'success' ? '已验收' : '已采纳' : ready ? '待核对' : '历史版本',
      ...(r.usage ? { usage: r.usage.total } : {}), version: 0 })
  }
  for (const task of tasks) {
    const goal = goalsById.get(task.goalId)
    if (!goal || saved.has(task.id)) continue
    const text = task.progress || task.evidence?.join('\n')
    if (text) result.push({ id: 'task-' + task.id + '-' + (task.revision ?? task.updatedAt), task, goal, at: task.updatedAt,
      title: task.subject ?? task.id, text, origin: task.progress ? '任务记录' : '验收证据',
      state: task.outcome === 'success' ? '已验收' : '工作记录', version: 0 })
  }
  const counts = new Map<string, number>()
  for (const item of result.sort((a, b) => a.at - b.at)) {
    item.version = (counts.get(item.task.id) ?? 0) + 1
    counts.set(item.task.id, item.version)
  }
  return result.reverse()
}

export function report(item: Artifact) {
  return ['# ' + item.title, '', '目标 · ' + item.goal.objective, '任务 · ' + item.task.id,
    '状态 · ' + item.state + ' · 版本 ' + item.version, '来源 · ' + item.origin, '记录编号 · ' + item.id,
    ...(item.usage === undefined ? [] : ['模型用量 · ' + item.usage + ' tokens']),
    '时间 · ' + new Date(item.at).toISOString(), '', '## 成果', '', item.text,
    ...(item.goal.criteria?.length ? ['', '## 当前验收标准', ...item.goal.criteria.map(x => '- ' + x)] : []),
    ...(item.state === '已验收' && item.task.evidence?.length ? ['', '## 验收证据', ...item.task.evidence.map(x => '- ' + x)] : []),
    ''].join('\n')
}
