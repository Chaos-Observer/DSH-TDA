import type { ManualTask } from './workflow.ts'
import type { OrchestrationSnapshot } from './orchestration-domain.ts'

const actions: Record<string, string> = {
  create: '建立任务', claim: '开始执行', release: '释放任务', edit: '更新任务', reassign: '调整分工',
  pause: '暂停任务', resume: '恢复任务', block: '标记阻塞', complete: '结束任务', approve: '批准提议',
  reject: '退回提议', consume: '更新用量', propose: '提出任务',
}
const states = { running: '运行中', ready: '结果返回', failed: '执行失败', cancelled: '停止执行', adopted: '结果返回' }

export function activity(tasks: readonly ManualTask[], data: OrchestrationSnapshot | null) {
  const byId = new Map(tasks.map(t => [t.id, t]))
  const events: { key: string; at: number; task: ManualTask; label: string; note: string; tone: string }[] = []
  for (const task of tasks) {
    for (const change of task.history ?? []) {
      events.push({ task, key: task.id + '-' + change.revision, at: change.at, label: actions[change.action] ?? '更新任务',
        note: '版本 ' + change.revision, tone: change.action === 'complete' ? 'green' : change.action === 'block' ? 'red' : 'gray' })
    }
    if (!task.history?.length) events.push({ task, key: task.id, at: task.updatedAt, label: '最近更新', note: '', tone: 'gray' })
  }
  for (const plan of data?.plans ?? []) for (const run of plan.runs ?? []) {
    const task = byId.get(run.taskId)
    if (!task) continue
    events.push({ task, key: run.id, at: run.started, label: run.childId ? '启动子 Agent' : '启动文字协作',
      note: run.model, tone: 'blue' })
    if (run.ended) events.push({ task, key: run.id + '-end', at: run.ended, label: states[run.state],
      note: run.usage ? run.usage.total + ' tokens' : run.reason ?? '', tone: run.state === 'failed' ? 'red' : 'violet' })
    if (run.adoptedAt) events.push({ task, key: run.id + '-adopt', at: run.adoptedAt, label: '采纳并提交验收', note: run.model, tone: 'green' })
  }
  return events.sort((a, b) => b.at - a.at)
}

// Longest remaining chain by number of unfinished steps. No duration estimate is assumed.
export function remainingChain(tasks: readonly ManualTask[]): string[] {
  const open = new Set(tasks.filter(t => t.phase !== 'complete').map(t => t.id))
  const next = new Map<string, string[]>()
  const incoming = new Map<string, number>()
  const prev = new Map<string, string>()
  const depth = new Map<string, number>()
  const queue: string[] = []
  for (const t of tasks) {
    if (!open.has(t.id)) continue
    const parents = (t.blockedBy ?? []).filter(id => open.has(id))
    incoming.set(t.id, parents.length)
    if (!parents.length) queue.push(t.id)
    depth.set(t.id, 1)
    for (const p of parents) {
      const list = next.get(p) ?? []
      list.push(t.id)
      next.set(p, list)
    }
  }
  let end = ''
  for (const id of queue) {
    if ((depth.get(end) ?? 0) < depth.get(id)!) end = id
    for (const child of next.get(id) ?? []) {
      if (depth.get(child)! <= depth.get(id)!) {
        depth.set(child, depth.get(id)! + 1)
        prev.set(child, id)
      }
      const n = incoming.get(child)! - 1
      incoming.set(child, n)
      if (n === 0) queue.push(child)
    }
  }
  const result = []
  while (end) { result.push(end); end = prev.get(end) ?? '' }
  return result.reverse()
}
