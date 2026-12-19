import { createElement as h, useMemo, useState, useRef, useLayoutEffect, type ReactNode, type PointerEvent } from 'react'
import type { DisplayTaskItem as Task, GoalSummary } from '../../plugins/tda-display/src/domain.ts'
import { dependencyMap, reachable } from './dependency-map.ts'

type Props = {
  chain?: string[] | undefined
  tasks: readonly Task[]
  goals: Map<string, GoalSummary>
  current: Task
  choose: (id: string) => void
  status: (task: Task) => { label: string; tone: string }
}

const width = 192
const height = 116
const gap = 66
const row = height + 22
const style = `
.tda-map{display:flex;flex-direction:column;gap:10px;height:100%;padding:14px;min-height:280px}
.tda-map-tools,.tda-map-note,.tda-map-switch{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.tda-map-switch{padding:12px 14px 0}
.tda-map-tools select{flex:1;min-width:100px;max-width:320px;height:32px}
.tda-map-tools button,.tda-map-tools select,.tda-map-switch button{border:1px solid var(--dsh-color-border,#dce3ed);background:var(--dsh-color-bg-primary,white);color:inherit;font-size:12px;border-radius:8px;padding:6px 10px;cursor:pointer}
.tda-map-tools button:hover,.tda-map-switch button:hover,.tda-map [aria-pressed=true],.tda-map-switch [aria-pressed=true]{background:#e8f1ff;color:#1858b5;border-color:#83acf1}
.tda-map-note{color:var(--dsh-color-text-secondary,#586b83);font-size:12px}
.tda-map-note b{font-variant-numeric:tabular-nums}
.tda-viewport{flex:1;position:relative;overflow:auto;min-height:160px;overscroll-behavior:contain;cursor:grab;touch-action:pan-x pan-y;border:1px solid var(--dsh-color-border,#dce3ed);border-radius:12px;background:radial-gradient(#91aacf55 1px,transparent 1px) 0 0/16px 16px}
.tda-viewport:active{cursor:grabbing}
.tda-sheet{position:relative;margin:auto;overflow:hidden;user-select:none}
.tda-sheet>svg{position:absolute;inset:0;pointer-events:none}
.tda-map-node{display:flex;flex-direction:column;gap:5px;position:absolute;text-align:left;align-items:flex-start;background:var(--dsh-color-bg-primary,white);color:inherit;border:1px solid var(--dsh-color-border,#ccd7e7);border-radius:12px;padding:10px 12px;cursor:pointer;box-shadow:0 3px 7px #20385a09}
.tda-map-node strong,.tda-map-node small{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tda-map-node small{font-size:12px;color:var(--dsh-color-text-secondary,#586b83)}
.tda-map-node[data-role=before]{border-color:#d79436}
.tda-map-node[data-role=after]{border-color:#8f82d6}
.tda-map-node[data-role=current],.tda-map-node:hover{border-color:#246bdb;box-shadow:0 0 0 3px #377eeb28}
.tda-map-node[data-role=other]{opacity:.72}
.tda-map-node[data-role=other]:hover{opacity:1}
.tda-map-scale{min-width:38px;text-align:center;font-size:12px}
.tda-map-column{position:absolute;font-size:12px;color:var(--dsh-color-text-secondary,#586b83)}
`

export function TaskMap({ tasks, chain, goals, current, choose, status }: Props): ReactNode {
  const [scale, setScale] = useState(1)
  const [focused, focus] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const graph = useMemo(() => dependencyMap(tasks), [tasks])
  const before = reachable(current.id, graph.incoming)
  const after = reachable(current.id, graph.outgoing)
  const role = (id: string) => id === current.id ? 'current' : before.has(id) ? 'before' : after.has(id) ? 'after' : 'other'
  const chainIds = new Set(chain)
  const columns = graph.layers.map(layer => layer.filter(id => chain?.length ? chainIds.has(id) : !focused || role(id) !== 'other')).filter(layer => layer.length)
  const byId = new Map(tasks.map(task => [task.id, task]))
  const points = new Map<string, { x: number; y: number }>()
  const rows = columns.reduce((max, layer) => Math.max(max, layer.length), 1)
  const w = Math.max(1, columns.length * (width + gap) - gap + 40)
  const fullHeight = rows * row + 52
  const xOf = (i: number) => 20 + i * (width + gap)
  columns.forEach((layer, i) => layer.forEach((id, j) => {
    points.set(id, { x: xOf(i), y: 44 + (j + (rows - layer.length) / 2) * row })
  }))

  const edges: ReactNode[] = []
  for (const [id, a] of points) {
    for (const next of graph.outgoing.get(id)!) {
      const b = points.get(next)
      if (!b || b.x === a.x) continue
      const start = a.x + width
      const sy = a.y + height / 2
      const ey = b.y + height / 2
      const end = b.x - 2
      const strong = (before.has(id) && (before.has(next) || next === current.id)) ||
        (after.has(next) && (after.has(id) || id === current.id))
      const color = strong ? before.has(id) ? '#cd8521' : '#8570ce' : '#91a7c6'
      // Route long edges above the task cards to avoid crossing intermediate nodes.
      const path = end - start > gap
        ? `M${start} ${sy} h22 V35 H${end - 22} V${ey} H${end}`
        : `M${start} ${sy} C${start+32} ${sy} ${end-32} ${ey} ${end} ${ey}`
      edges.push(h('path', { key: edges.length, d: path + ' m-7 -4 l7 4 -7 4', fill: 'none', stroke: color, strokeWidth: strong ? 2 : 1.4 }))
    }
  }
  const center = (id: string, zoom = scale) => {
    const point = points.get(id)
    const el = viewport.current
    if (!el || !point) return
    el.scrollLeft = (point.x + width / 2) * zoom - el.clientWidth / 2
    el.scrollTop = (point.y + height / 2) * zoom - el.clientHeight / 2
  }
  useLayoutEffect(() => {
    center(current.id)
  }, [current.id, focused, w, fullHeight, chain?.length])
  const zoom = (value: number) => {
    const next = Math.max(.35, Math.min(1.6, value))
    setScale(next)
    requestAnimationFrame(() => center(current.id, next))
  }
  const fit = () => {
    const el = viewport.current
    if (el) zoom(Math.min(1, (el.clientWidth - 4) / w, (el.clientHeight - 4) / fullHeight))
  }
  useLayoutEffect(() => {
    if (!chain?.length || !viewport.current) return
    const el = viewport.current
    const adjust = () => {
      if (el.clientWidth && el.clientHeight) setScale(Math.min(1, (el.clientWidth - 4) / w, (el.clientHeight - 4) / fullHeight))
    }
    adjust()
    const observer = new ResizeObserver(adjust)
    observer.observe(el)
    return () => observer.disconnect()
  }, [chain?.length, w, fullHeight])
  return h('div', { className: 'tda-map' },
    h('style', null, style),
    h('div', { className: 'tda-map-tools' },
      h('select', { value: current.id, 'aria-label': '定位全图任务', onChange: (e: { target: { value: string } }) => {
        const id = e.target.value
        if (!points.has(id)) focus(false)
        choose(id)
      } }, ...tasks.filter(t => !chain?.length || chainIds.has(t.id)).map(t => h('option', { key: t.id, value: t.id }, (t.subject ?? t.id) + ' · ' + (goals.get(t.goalId)?.objective ?? t.goalId)))),
      !chain?.length && h('button', { type: 'button', 'aria-pressed': focused, onClick: () => focus(!focused) }, '只看关联'),
      h('button', { type: 'button', onClick: () => zoom(scale - .15), 'aria-label': '缩小画布' }, '−'),
      h('span', { className: 'tda-map-scale' }, Math.round(scale * 100) + '%'),
      h('button', { type: 'button', onClick: () => zoom(scale + .15), 'aria-label': '放大画布' }, '+'),
      h('button', { type: 'button', onClick: fit }, '适应窗口'),
      h('button', { type: 'button', onClick: () => zoom(1) }, '定位当前')),
    h('div', { className: 'tda-map-note' },
      h('b', null, `显示 ${points.size}/${tasks.length} 项`), '·',
      h('span', { style: { color: '#b06b0c' } }, `前置 ${before.size}`), '→ 当前任务 →',
      h('span', { style: { color: '#7965c2' } }, `影响后续 ${after.size}`)),
    graph.missing.size ? h('div', { className: 'tda-warning' }, `${graph.missing.size} 项任务有快照外的前置项，影响范围可能不完整。`) : null,
    graph.unresolved.size ? h('div', { className: 'tda-warning' }, '检测到循环依赖，相关任务单独列出。请在详情中检查前置关系。') : null,
    h('div', { className: 'tda-viewport', ref: viewport, tabIndex: 0, 'aria-label': '任务依赖画布',
      onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 || e.pointerType === 'touch' || (e.target as Element).closest('button')) return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX + e.currentTarget.scrollLeft, y: e.clientY + e.currentTarget.scrollTop }
      },
      onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
        if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        e.currentTarget.scrollLeft = drag.current.x - e.clientX
        e.currentTarget.scrollTop = drag.current.y - e.clientY
      },
      onLostPointerCapture: () => { drag.current = null },
    }, h('div', { style: { width: w * scale, height: fullHeight * scale, margin: 'auto', overflow: 'hidden' } },
      h('div', { className: 'tda-sheet', style: { width: w, height: fullHeight, transform: 'scale(' + scale + ')', transformOrigin: '0 0' } },
        h('svg', { width: w, height: fullHeight, 'aria-hidden': true }, ...edges),
        ...columns.map((layer, i) => h('span', { className: 'tda-map-column', key: 'layer-' + i, style: { left: xOf(i), top: 12 } },
          (graph.unresolved.has(layer[0]!) ? '循环及受影响任务' : '第 ' + (i + 1) + ' 层') + ' · ' + layer.length)),
        ...[...points].map(([id, p]) => {
          const t = byId.get(id)!
          const state = status(t)
          const objective = goals.get(t.goalId)?.objective ?? t.goalId
          return h('button', { type: 'button', key: 'task-' + id, className: 'tda-map-node', 'data-role': role(id),
            style: { left: p.x, top: p.y, width, height }, 'aria-pressed': current.id === id,
            title: [t.subject ?? id, objective, t.ownerId ?? '未分配'].join(' · '), onClick: () => choose(id) },
            h('span', { className: 'tda-pill tda-' + state.tone }, state.label),
            h('strong', null, t.subject ?? id), h('small', null, objective), h('small', null, '会话 · ' + (t.ownerId ?? '未分配')))
        })))),
    h('div', { className: 'tda-map-note' }, '拖动画布平移，点选任务查看完整上下游。箭头指向等待方。'))
}
