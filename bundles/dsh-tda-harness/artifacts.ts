import { createElement as h, useState, useEffect } from 'react'
import { buildId } from './build.ts'
import { endpoint } from './workflow.ts'
import type { DeliveryStatus, FileStatus } from './file-review.ts'
import { FilePanel } from './file-panel.ts'
import type { Submit } from './workflow.ts'
import { artifacts, report } from './artifact-domain.ts'
import type { ManualTask, Objective } from './workflow.ts'
import type { OrchestrationSnapshot } from './orchestration-domain.ts'

const labels: Record<DeliveryStatus, string> = {
  new: '未写入', saved: '已写入', withdrawn: '已撤回', changed: '文件冲突', missing: '文件缺失', unavailable: '无法核对',
}
const group = (s?: DeliveryStatus) => s === 'missing' || s === 'changed' || s === 'unavailable' ? 'issue' : s
const keyOf = (goal: string, task: string, id: string) => JSON.stringify([goal, task, id])

export function Artifacts({ scope, access, goals, tasks, data, initial:goal, changeGoal, open, submit, pending, writable }: {
  scope: string; access: string; submit: Submit; pending: boolean; writable: boolean
  goals: readonly Objective[]; tasks: readonly ManualTask[]; data: OrchestrationSnapshot | null
  initial: string; changeGoal:(id:string)=>void; open: (task: ManualTask, run: string) => void
}) {
  const [query, search] = useState('')
  const [id, select] = useState('')
  const [compare, toggle] = useState(false)
  const [notice, notify] = useState('')
  const items = artifacts(goals, tasks, data)
  const [files, setFiles] = useState(new Map<string, FileStatus>())
  const [kind, narrow] = useState('all')
  const [refresh, check] = useState(0)
  const [status, note] = useState('')
  const available = !!access && !!scope && !!data?.durable
  const versions = JSON.stringify(items.map(a => [a.id, a.state, a.task.revision, a.goal.revision]))
  useEffect(() => {
    if (!available || !items.length) { setFiles(new Map()); narrow('all'); note(''); return }
    const cancel = new AbortController()
    note('核对中…')
    void fetch(endpoint, { method: 'POST', signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(10000)]),
      headers: { 'Content-Type': 'application/json', 'X-TDA-Desktop': access },
      body: JSON.stringify({ action: 'file-statuses', scope, build: buildId, requestId: Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-') }),
    }).then(async r => {
      const result = await r.json() as { files?: FileStatus[] }
      if (!r.ok || !Array.isArray(result.files)) throw Error()
      if (cancel.signal.aborted) return
      setFiles(new Map(result.files.map(f => [keyOf(f.goalId, f.taskId, f.id), f])))
      note('核对于 ' + new Date().toLocaleTimeString())
    }).catch(() => {
      if (!cancel.signal.aborted) { setFiles(new Map()); narrow('all'); note('核对失败，请重试') }
    })
    return () => cancel.abort()
  }, [available, scope, access, versions, refresh])
  const record = (a: typeof items[number]) => files.get(keyOf(a.goal.goalId, a.task.id, a.id))
  const matches = items.filter(a => (!goal || a.goal.goalId === goal) &&
    [a.title, a.task.id, a.goal.objective, a.state, a.origin, a.text, ...(a.state === '已验收' ? a.task.evidence ?? [] : [])].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const list = kind === 'all' ? matches : matches.filter(a => group(record(a)?.state) === kind)
  const item = list.find(a => a.id === id) ?? list[0]
  const current = item && record(item)
  const previous = item && items.find(a => a.task.id === item.task.id && a.version === item.version - 1)
  const save = async () => {
    if (!item) return
    const name = item.title.replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,60) + '-v' + item.version + '.md'
    try {
      const file = new Blob([report(item)], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.download = name
      link.href = url
      document.body.append(link)
      try { link.click() } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000) }
      notify('已请求导出 · ' + name)
    } catch { notify('当前窗口无法导出，请复制报告。') }
  }
  return h('section', { className: 'tda-art' },
    h('h2', null, '成果中心'), h('p', null, list.length + ' 份记录 · 选择任务查看原文、来源和验收证据'),
    h('div', { className: 'tda-art-filters' },
      h('input', { placeholder: '搜索任务、成果、状态或证据', 'aria-label': '搜索成果', value: query,
        onChange: (e: { target: { value: string } }) => { search(e.target.value); notify(''); toggle(false) } }),
      h('select', { 'aria-label': '成果目标', value: goal, onChange: (e: { target: { value: string } }) => {
        changeGoal(e.target.value); select(''); toggle(false); notify('')
      } }, h('option', { value: '' }, '全部目标'), ...goals.map(g => h('option', { key: g.goalId, value: g.goalId }, g.objective)))),
    available && items.length ? h('div', { className: 'tda-file-filter', 'aria-label': '文件状态筛选' },
      ...[['all','全部'],['new','未写入'],['saved','已写入'],['withdrawn','已撤回'],['issue','需处理']].map(([value,label]) =>
        h('button', { key: value, 'aria-pressed': kind === value, onClick: () => {
          narrow(value!); toggle(false); notify(''); select('')
        } }, label + ' ' + (value === 'all' ? matches.length : matches.filter(a => group(record(a)?.state) === value).length))),
      h('small', { role: 'status' }, status),
      h('button', { disabled: pending, onClick: () => check(n => n + 1) }, '核对文件')) : null,
    item ? h('div', { className: 'tda-art-grid' },
      h('nav', { 'aria-label': '成果列表' }, ...list.map(a => h('button', { key: a.id, 'aria-pressed': a.id === item.id,
        onClick: () => { select(a.id); toggle(false); notify('') } },
        h('small', null, a.goal.objective), h('strong', null, a.title),
        h('span', { className: 'tda-pill tda-' + (a.state === '已验收' ? 'green' : a.state === '待核对' ? 'amber' : 'gray') }, a.state),
        h('small', null, ' v' + a.version + ' · ' + new Date(a.at).toLocaleDateString()),
        record(a) ? h('span', { className: 'tda-file-state', 'data-group': group(record(a)!.state) }, labels[record(a)!.state]) : null))),
      h('article', null, h('h3', null, item.title),
        h('small', null, item.origin + ' · ' + new Date(item.at).toLocaleString() + (item.usage === undefined ? '' : ' · ' + item.usage + ' tokens')),
        h('div', { className: 'tda-controls' },
          h('button', { className: 'tda-action', onClick: () => open(item.task, item.state === '待核对' ? item.id : '') }, item.state === '待核对' ? '核对结果' : '打开任务'),
          previous ? h('button', { 'aria-pressed': compare, onClick: () => toggle(!compare) }, compare ? '收起对照' : '对照上一版') : null,
          h('button', { onClick: () => void save() }, '导出 Markdown'),
          h('button', { onClick: async () => { try { await navigator.clipboard.writeText(report(item)); notify('已复制报告') } catch { notify('manual') } } }, '复制报告')),
        current && current.state !== 'new' ? h('div', { className: 'tda-location', 'aria-label': '当前文件记录' },
          h('strong', null, labels[current.state]), current.at ? h('small', null, ' · ' + new Date(current.at).toLocaleString()) : null,
          current.archived || current.path ? h('code', null, current.archived ?? current.path) : null,
          current.state === 'missing' ? h('p', null, '原文件或撤回副本已找不到，可预览后重新写入。') : null,
          current.state === 'changed' ? h('p', null, '文件与记录不一致，原文件已保留。可另行导出报告。') : null) : null,
        writable && data?.durable ? h(FilePanel, { onChange: () => { narrow('all'); select(item.id); check(n => n + 1) }, key: item.id + '-' + item.task.revision + '-' + item.goal.revision, item, submit, pending }) : null,
        notice === 'manual' ? h('textarea', { 'aria-label': '报告正文', value: report(item), readOnly: true, rows: 8 }) : h('small', { role: 'status' }, notice),
        h('div', { className: 'tda-versions' },
          compare && previous ? h('section', null, h('strong', null, '上一版 · v' + previous.version), h('pre', null, previous.text)) : null,
          h('section', null, h('strong', null, '成果 · v' + item.version), h('pre', null, item.text))),
        ...(item.goal.criteria ?? []).map((c, i) => h('p', { key: i }, '当前验收标准 · ' + c)),
        item.state === '已验收' ? h('div', null, h('strong', null, '验收证据'), ...(item.task.evidence ?? []).map((v,i) => h('p',{key:i},v))) : null))
    : h('div', { className: 'tda-empty' }, kind !== 'all' || query ? '没有匹配的成果' : '任务工作记录、Agent 结果和验收证据会显示在这里。'))
}

export const artifactStyle = `
.tda-file-filter{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:12px 0}
.tda-file-filter button{font:inherit;background:var(--paper);border:1px solid var(--edge);border-radius:8px;color:inherit;cursor:pointer;padding:7px 11px}
.tda-file-filter button[aria-pressed=true]{color:white;background:#17685e;border-color:#17685e}
.tda-file-filter small{margin-left:auto}
.tda-file-state{display:block;margin-top:7px;color:var(--muted);font-size:12px}
.tda-file-state[data-group=issue]{color:#bd6224}.tda-file-state[data-group=saved]{color:#239780}
.tda-location{background:var(--soft);padding:12px;border-radius:9px;margin-top:12px}
.tda-location code{display:block;user-select:text;margin-top:6px;overflow-wrap:anywhere}
.tda-file section{margin:10px 0;border:1px solid var(--edge);border-left:3px solid #239780;border-radius:10px;padding:14px}.tda-file-diff{margin:10px 0;border:1px solid var(--edge);border-radius:8px;overflow:auto;background:var(--soft);font:12px/1.6 ui-monospace,monospace;max-height:360px}.tda-file-diff strong{display:block;padding:8px;border-bottom:1px solid var(--edge);font:inherit}.tda-file-diff div{padding:1px 8px;white-space:pre-wrap}.tda-diff-add{background:color-mix(in srgb,#239780 14%,transparent)}.tda-diff-remove{background:color-mix(in srgb,#bd6224 14%,transparent)}.tda-file-diff span{display:inline-block;width:18px;color:var(--muted)}
.tda-file code{display:block;overflow-wrap:anywhere;user-select:text;margin:8px 0;color:var(--muted)}
.tda-file section pre{max-height:230px;overflow:auto;font-size:13px;user-select:text}
.tda-art{max-width:1220px;padding:clamp(12px,3cqw,34px);margin:auto;overflow-wrap:anywhere}
.tda-art h2,.tda-art h3{margin:0}.tda-art h3{font-size:18px}.tda-art p,.tda-art small{color:var(--muted);line-height:1.6}
.tda-art-filters,.tda-art-grid,.tda-versions{display:grid;gap:12px;margin:14px 0;grid-template-columns:minmax(0,1fr) minmax(100px,32%)}
.tda-art input,.tda-art select,.tda-art textarea{width:100%;min-width:0;background:var(--paper);color:inherit;border:1px solid var(--edge);padding:9px;border-radius:9px;font:inherit}
.tda-art-grid{grid-template-columns:minmax(180px,28%) minmax(0,1fr);align-items:start}
.tda-art nav,.tda-art article{border:1px solid var(--edge);background:var(--paper);border-radius:12px;overflow:hidden}
.tda-art article{padding:18px}.tda-art nav{overflow:auto;max-height:66vh}
.tda-art nav button{display:block;width:100%;padding:13px;text-align:left;cursor:pointer;border:0;border-bottom:1px solid var(--edge);font:inherit;background:none;color:inherit}
.tda-art nav button[aria-pressed=true]{background:color-mix(in srgb,#219983 10%,var(--paper));box-shadow:inset 3px 0 #239780}
.tda-art nav strong{display:block;margin:5px 0}.tda-versions{grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr))}
.tda-art pre{white-space:pre-wrap;overflow-wrap:anywhere;background:var(--soft);padding:12px;border-radius:9px;line-height:1.75;font:inherit}
@container(max-width:680px){.tda-art-grid{grid-template-columns:minmax(0,1fr)}.tda-art nav{max-height:155px}.tda-art article{padding:13px}}
`
