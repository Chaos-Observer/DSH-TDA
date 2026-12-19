import { createElement as h, useEffect, useState } from 'react'
import { endpoint } from './workflow.ts'
import { planLayers, type Step } from './plan.ts'

type Role = { role: string; maxParallel: number; sandbox: string }
type Preview = {
  provider: string; total: number; independent: number; parallelLimit: number
  layers: number[][]; roles: Role[]; missingCapabilities: string[]
  startsAgent: false; requiresApproval: true
}
const capabilityNames: Record<string, string> = {
  agentOptions: '模型配置', outputSchema: '结构化结果', depthLimit: '嵌套限制',
  toolFilter: '工具限制', persona: '角色设定',
}
const sandboxes: Record<string, string> = { 'read-only': '只读', 'workspace-write': '工作区可写' }
const roleNames: Record<string, string> = { sidekick: '收集证据', lead: '审查结果' }

async function query(scope: string, key: string, steps: Step[], signal: AbortSignal): Promise<Preview> {
  const response = await fetch(endpoint, {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'X-TDA-Desktop': key },
    body: JSON.stringify({ action: 'preview-agent-plan', scope, requestId: Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),
      steps: steps.map(step => ({ name: step.name.trim(), after: step.after })) }),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error || '暂时无法读取协作策略。')
  const data: Preview = result.preview
  if (!data || data.startsAgent !== false || data.requiresApproval !== true ||
      data.total !== steps.length || data.independent !== data.layers?.[0]?.length ||
      JSON.stringify(data.layers) !== JSON.stringify(planLayers(steps)) ||
      !Number.isInteger(data.parallelLimit) || data.parallelLimit < 0 ||
      !Array.isArray(data.roles) || !data.roles.every(r => r && typeof r.role === 'string' &&
        typeof r.sandbox === 'string' && Number.isInteger(r.maxParallel)) ||
      !Array.isArray(data.missingCapabilities) || !data.missingCapabilities.every(c => typeof c === 'string')) {
    throw new Error('预览与当前计划不一致，请刷新插件后重试。')
  }
  return data
}

function Summary({ data, steps, trial }: { data: Preview; steps: Step[]; trial: boolean }) {
  const first = Math.min(data.parallelLimit, data.independent)
  const gaps = data.missingCapabilities.map(c => capabilityNames[c] ?? c)
  const simulated = data.provider === 'scripted-spawn'
  return h('div', { className: 'tda-coop-summary' },
    h('div', { className: 'tda-coop-stats' },
      ...[['总步骤', data.total], ['无前置', data.independent], ['并发上限', data.parallelLimit]].map(([label, n]) =>
        h('div', { key: label }, h('small', null, label), h('strong', null, n)))),
    h('p', { role: 'status' }, gaps.length ? '缺少能力 · ' + gaps.join('、') + '。请继续手动跟进。'
      : '按策略首批最多 ' + first + ' 步' + (data.independent > first ? '，另有 ' + (data.independent - first) + ' 步等待名额' : '') + '。'),
    h('small', null, simulated ? '文件操作使用模拟策略。文字协作可在编排页选择 DSH 模型。' : '实际并行还需核对空闲名额、预算和写入范围。'),
    h('details', null, h('summary', null, '查看分工建议与沙箱权限'),
      ...data.roles.map(r => h('div', { key: r.role, className: 'tda-coop-role' },
        h('strong', null, r.role + ' · ' + (roleNames[r.role] ?? '协作')),
        h('small', null, '沙箱 ' + (sandboxes[r.sandbox] ?? r.sandbox) + ' · 上限 ' + r.maxParallel))),
      h('p', null, '按依赖关系建议分工，实际操作由你跟进。'),
      ...steps.map((step, i) => h('div', { className: 'tda-coop-role', key: i },
        h('span', null, (i + 1) + ' · ' + step.name),
        h('small', null, (step.role ?? (step.after.length > 1 ? 'lead' : 'sidekick')) === 'lead' ? 'lead 汇总审查' : 'sidekick 收集证据')))),
    h('p', null, trial ? '试排不会保存任务。正式计划仍需单独授权才能启动 Agent。' : '确认计划只建立任务。启动 Agent 仍需单独授权。'))
}

// The parent remounts this component whenever the plan or host changes.
export function AgentPreview({ scope, previewKey, steps, trial }: { scope: string; previewKey: string; steps: Step[]; trial: boolean }) {
  const [loading, setLoading] = useState(false)
  const [data, show] = useState<Preview | null>(null)
  const [failure, warn] = useState('')
  useEffect(() => {
    if (!loading) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)])
    void query(scope, previewKey, steps, signal).then(value => {
      if (!controller.signal.aborted) show(value)
    }).catch(err => {
      if (!controller.signal.aborted) warn(err instanceof Error && err.name === 'Error'
        ? err.message : '未能读取协作策略，请检查插件连接后重试。')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [loading, scope, previewKey, steps])
  return h('section', { className: 'tda-coop', 'aria-label': 'Agent 协作预览', 'aria-busy': loading },
    h('div', { className: 'tda-home-line' },
      h('button', { type: 'button', className: 'tda-preview', disabled: loading || !previewKey,
        'aria-expanded': !!data, onClick: () => { warn(''); if (data) show(null); else setLoading(true) } },
        loading ? '正在评估…' : data ? '收起协作预览' : failure ? '重试协作预览' : '预览 Agent 协作'),
      h('small', null, '仅评估，不启动')),
    !previewKey ? h('p', null, '暂未连接支持预览的插件，请检查连接或重载插件。') : null,
    failure ? h('p', { role: 'alert' }, failure) : null,
    data ? h(Summary, { data, steps, trial }) : null)
}

export const agentStyle = `
.tda-coop{margin-top:12px;padding-top:12px;border-top:1px solid var(--edge);overflow-wrap:anywhere}
.tda-coop-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:14px 0 8px}
.tda-coop-stats>div{padding:9px 10px;background:var(--paper);border:1px solid var(--edge);border-radius:9px}
.tda-coop-stats strong{display:block;font-size:20px;font-variant-numeric:tabular-nums}
.tda-coop summary{font-weight:500;font-size:13px;cursor:pointer;padding:10px 0}
.tda-coop-role{display:flex;align-items:baseline;justify-content:space-between;gap:4px 12px;flex-wrap:wrap;font-size:13px;border-top:1px solid var(--edge);padding:7px 0}
.tda-coop-summary>p:last-child{margin-bottom:0}
`
