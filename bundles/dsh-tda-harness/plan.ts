import type { DisplayTaskItem as Task } from '../../plugins/tda-display/src/domain.ts'

export type Step = { format?:import('./deliverables.ts').Format; name: string; after: number[]; role?: 'sidekick' | 'lead' }
export type Draft = {
  facts?:string[];questions?:string[];assumptions?:string[]
  text: string; title: string; criteria: string; steps: Step[]
  planId: string; goalId: string; created: string[]; execution?: 'manual' | 'agents'
}

export function emptyDraft(planId: string): Draft {
  return { text: '', title: '', criteria: '', steps: [], planId, goalId: '', created: [] }
}

// Preserve the user's words. Only explicit separators imply separate steps.
export function outline(text: string): Step[] {
  const parts = text.split(/(?:\r?\n|[；;。]|[，,]?\s*(?:然后|接着|最后|再(?=验证|测试|检查|生成|发布|提交|执行)))/u)
    .map(line => line.trim().replace(/^(?:[-*•]|\d+[.)、]|首先|先(?=验证|测试|检查|生成|构建|执行))\s*/u, '').replace(/[，,]$/u, '').trim())
    .filter(Boolean)
  return parts.map((name, i) => ({ name, after: i ? [i - 1] : [] }))
}

export function validatePlan(steps: Step[]): string {
  if (steps.length < 1 || steps.length > 20) return '每份计划支持 1 至 20 步，请调整步骤数量。'
  for (const [i, step] of steps.entries()) {
    if (!step.name.trim() || step.name.trim().length > 120) return '第 ' + (i + 1) + ' 步需要 1 至 120 字的名称。'
    if (/[\u0000-\u001f]/.test(step.name) || (step.role !== undefined && step.role !== 'sidekick' && step.role !== 'lead')) return '请检查步骤名称与协作角色。'
    if (step.after.some(n => !Number.isInteger(n) || n < 0 || n >= i)) return '前置任务必须排在当前步骤之前。'
  }
  return ''
}

// A stage is a dependency depth, not a promise about scheduling or duration.
export function planLayers(steps: Step[]): number[][] {
  if (validatePlan(steps)) return []
  const depths: number[] = []
  const layers: number[][] = []
  for (const [index, step] of steps.entries()) {
    const depth = step.after.reduce((n, parent) => Math.max(n, depths[parent]! + 1), 0)
    depths.push(depth)
    const layer = layers[depth] ??= []
    layer.push(index)
  }
  return layers
}

export function removeStep(steps: Step[], index: number) {
  if (steps.some(t => t.after.includes(index))) throw new Error('请先解除后续步骤的依赖。')
  return steps.filter((_, i) => i !== index).map(t => ({ ...t, after: t.after.map(n => n > index ? n - 1 : n) }))
}

type Save = (body: Record<string, unknown>) => Promise<{ taskId?: string; goalId: string }>
export async function publish(draft: Draft, send: Save, checkpoint: (draft: Draft) => void, source?:{id:string;revision?:number}) {
  const error = validatePlan(draft.steps)
  if (error || !draft.title.trim() || draft.title.trim().length > 120) throw new Error(error || '请填写 120 字以内的目标。')
  let current = draft
  if (!current.goalId) {
    const { goalId } = await send({ action: 'goal', ...(source?{draftId:source.id,draftRevision:source.revision??0}:{}), objective: draft.title.trim(), criteria: draft.criteria.trim(), requestId: draft.planId + '-goal' })
    current = { ...current, goalId }
    checkpoint(current)
  }
  for (let i = current.created.length; i < current.steps.length; i++) {
    const step = current.steps[i]!
    const result = await send({ action: 'create', goalId: current.goalId, subject: step.name.trim(),
      predecessors: step.after.map(n => current.created[n]!), requestId: draft.planId + '-step-' + i })
    if (!result.taskId) throw new Error('未收到任务编号，请刷新后继续。')
    current = { ...current, created: [...current.created, result.taskId] }
    checkpoint(current)
  }
  if (current.execution === 'agents') {
    await send({ action: 'prepare-orchestration', planId: current.planId, goalId: current.goalId,
      steps: current.steps.map((step, i) => ({ taskId: current.created[i], ...(step.format?{format:step.format}:{}), role: step.role ?? (step.after.length > 1 ? 'lead' : 'sidekick') })),
      requestId: current.planId + '-orchestration' })
  }
  return current
}

export function attention(tasks: readonly Task[]) {
  const byId = new Map(tasks.map(t => [t.id, t]))
  const actions = []
  for (const task of tasks) {
    const waits = (task.blockedBy ?? []).filter(id => byId.get(id)?.outcome !== 'success')
    const label = task.phase === 'complete' ? task.outcome === 'failed' ? '检查失败' : ''
      : task.proposalPending ? '查看提议'
      : task.phase === 'blocked' && !waits.length ? '处理阻塞'
      : task.phase === 'active' && task.stage === 'verifying' && !waits.length ? '核对验收'
      : waits.some(id => !byId.has(id)) ? '检查缺失依赖' : ''
    if (label) actions.push({ task, label, next: tasks.filter(t => t.phase !== 'complete' && t.blockedBy?.includes(task.id)).length })
  }
  return actions.sort((a, b) => b.next - a.next || a.task.updatedAt - b.task.updatedAt)
}
