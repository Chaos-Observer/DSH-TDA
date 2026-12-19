import { createElement as h, useState } from 'react'
import type { ManualTask, Objective } from './workflow.ts'
import type { OrchestrationSnapshot } from './orchestration-domain.ts'
import { activity } from './work-activity.ts'

export function GoalRail({ tasks, goals, goal, choose }: {
  tasks: readonly ManualTask[]; goals: readonly Objective[]; goal: string; choose: (id: string) => void
}) {
  return h('aside', { className: 'tda-rail', 'aria-label': '目标导航' },
    h('h3', null, '工作目标'),
    h('button', { 'aria-pressed': !goal, onClick: () => choose('') }, '全部任务', h('small', null, tasks.length)),
    ...goals.map(g => {
      const items = tasks.filter(t => t.goalId === g.goalId)
      const passed = items.filter(t => t.outcome === 'success').length
      const blocks = items.filter(t => t.phase === 'blocked').length
      return h('button', { key: g.goalId, 'aria-pressed': goal === g.goalId, onClick: () => choose(g.goalId) },
        h('strong', null, g.objective), h('progress', { max: items.length || 1, value: passed }),
        h('small', null, g.outcome === 'success' ? '已交付' : passed + ' / ' + items.length + ' 已通过'),
        blocks ? h('small', { className: 'tda-pill tda-amber' }, blocks + ' 项阻塞') : null)
    }))
}

export function RunLog({ tasks, selected, data, choose }: {
  tasks: readonly ManualTask[]; selected: string; data: OrchestrationSnapshot | null; choose: (task: ManualTask) => void
}) {
  const [only, filter] = useState(false)
  const events = activity(only && selected ? tasks.filter(t => t.id === selected) : tasks, data)
  return h('section', { className: 'tda-log', 'aria-label': '运行时间线' },
    h('div', { className: 'tda-log-cap' }, h('strong', null, '运行时间线'),
      h('small', null, '最近 ' + Math.min(100, events.length) + ' 条'),
      selected ? h('button', { 'aria-pressed': only, onClick: () => filter(!only) }, only ? '显示全部' : '仅当前任务') : null),
    h('div', { className: 'tda-log-scroll' }, ...events.slice(0, 100).map(ev =>
      h('button', { key: ev.key, onClick: () => choose(ev.task), title: ev.note, 'aria-current': ev.task.id === selected },
        h('time', { title: new Date(ev.at).toLocaleString() }, new Date(ev.at).toLocaleTimeString('zh-CN', { hour12: false })),
        h('span', { className: 'tda-pill tda-' + ev.tone }, ev.label),
        h('strong', null, ev.task.subject ?? ev.task.id), h('small', null, ev.note))),
      !events.length ? h('small', null, '当前范围没有任务记录') : null))
}

export const expandedStyle = `
.tda-app:popover-open{position:fixed;inset:0;margin:0;width:100vw;height:100dvh;max-width:none;max-height:none;padding:0;border:0;display:flex;z-index:10000}
.tda-app:popover-open::backdrop{background:var(--soft)}
.tda-app .tda-expand{border:1px solid var(--edge);border-radius:8px;color:inherit;background:var(--paper);padding:7px 10px;font:inherit;cursor:pointer}
.tda-rail{width:clamp(176px,17cqw,240px);padding:16px 12px;background:var(--paper);border-right:1px solid var(--edge);overflow:auto;flex:none}
.tda-rail h3{font-size:13px;color:var(--muted);margin:6px 10px 16px}
.tda-rail button,.tda-log button{font:inherit;cursor:pointer;text-align:left;border:0;color:inherit;background:none}
.tda-rail button{display:block;width:100%;border-radius:10px;padding:14px 10px;overflow-wrap:anywhere;margin-bottom:6px}
.tda-rail strong{display:block;font-size:14px;font-weight:600}
.tda-rail small,.tda-log small,.tda-log time{font-size:12px;color:var(--muted)}
.tda-rail small{margin-left:6px}.tda-rail progress{display:block;width:100%;height:6px;accent-color:#208270;margin:10px 0 6px}
.tda-rail button[aria-pressed=true],.tda-log button[aria-current=true],.tda-log-cap button[aria-pressed=true]{background:color-mix(in srgb,#219983 10%,var(--paper))}
.tda-rail button[aria-pressed=true]{box-shadow:inset 3px 0 #239780}
.tda-rail button:hover,.tda-log button:hover{background:var(--soft)}
.tda-log{background:var(--paper);border-top:1px solid var(--edge);display:flex;flex-direction:column;flex:0 0 min(24vh,210px);min-height:0}
.tda-log-cap{display:flex;align-items:center;gap:12px;padding:8px 18px}
.tda-log-cap button{padding:4px 9px;border:1px solid var(--edge);border-radius:6px;margin-left:auto;font-size:12px}
.tda-log-scroll{overflow:auto;padding:0 12px 8px}
.tda-log-scroll button{display:grid;align-items:center;gap:12px;padding:6px 10px;grid-template-columns:70px 130px 1fr minmax(90px,30%);width:100%;border-top:1px solid var(--edge)}
.tda-log-scroll button>*{text-overflow:ellipsis;overflow:hidden;white-space:nowrap;font-weight:400}.tda-log-scroll .tda-pill{justify-self:start}
.tda-log time{font-variant-numeric:tabular-nums}.tda-app:popover-open .tda-inspector{flex-shrink:0}
.tda-app:popover-open .tda-body:has(.tda-map){display:flex;flex-direction:column}
.tda-app:popover-open .tda-body:has(.tda-map)>div{height:100%}
.tda-app:popover-open .tda-map{flex:1;min-height:240px}
@container(max-width:980px){.tda-rail{display:none}}
@container(max-width:560px){.tda-log-scroll button{grid-template-columns:56px 96px 1fr;gap:5px;padding:6px 0}.tda-log-scroll button small{display:none}.tda-brand{gap:5px}.tda-app .tda-expand{padding:6px}.tda-app .tda-brand-copy strong{font-size:14px}}
@container(max-width:370px){.tda-app .tda-brand-icon,.tda-brand-copy span{display:none}}
`
