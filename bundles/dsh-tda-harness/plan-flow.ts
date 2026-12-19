import { createElement as h } from 'react'
import type { Step } from './plan.ts'

type FlowProps = {
  steps: Step[]
  layers: number[][]
  locate: (index: number) => void
}

// Use numbered references for non-adjacent edges or densely populated layers.
// Drawing those edges across intermediate buttons would hide dependencies.
export function PlanFlow({ steps, layers, locate }: FlowProps) {
  const compact = layers.some(row => row.length > 3) || layers.length > 6
  const center = (row: number[], i: number) => 100 * (row.indexOf(i) + 0.5) / row.length
  return h('div', { className: 'tda-diagram' + (compact ? ' compact' : '') },
    ...layers.map((row, depth) => {
      const previous = layers[depth - 1] ?? []
      return h('div', { key: depth },
        !compact && depth > 0 ? h('svg', { viewBox: '0 0 100 30', preserveAspectRatio: 'none', 'aria-hidden': true },
          ...row.flatMap(i => steps[i]!.after.filter(parent => previous.includes(parent)).map(parent => {
            const x = center(previous, parent)
            const y = center(row, i)
            return h('path', { key: parent + '-' + i, d: 'M' + x + ' 0 C' + x + ' 18 ' + y + ' 12 ' + y + ' 30',
              fill: 'none', stroke: '#469985', strokeWidth: 1.6, vectorEffect: 'non-scaling-stroke' })
          }))) : null,
        h('div', { className: 'tda-flow-row' }, ...row.map(i => {
          const step = steps[i]!
          const caption = depth ? '等待 ' + step.after.map(j => j + 1).join('、') : '可先做'
          return h('button', { key: i, type: 'button', onClick: () => locate(i),
            title: '定位第 ' + (i + 1) + ' 步 · ' + step.name, className: depth ? '' : 'ready',
            'aria-label': '定位第 ' + (i + 1) + ' 步 ' + step.name + '，' + caption },
            h('span', null, String(i + 1).padStart(2, '0') + ' · ' + caption), h('strong', null, step.name))
        })))
    }))
}

export const flowStyle = `
.tda-diagram{margin:16px 0;max-height: min(45vh,480px);overflow:auto;padding:2px}
.tda-diagram svg{display:block;width:100%;height:30px}
.tda-flow-row{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}
.tda-flow-row button{display:flex;flex-direction:column;gap:4px;align-items:start;justify-self:center;min-width:0;width:calc(100% - 8px);max-width:260px;cursor:pointer;color:inherit;font:inherit;text-align:left;background:var(--paper);border:1px solid var(--edge);border-radius:10px;box-shadow:0 2px 3px #20384709;padding:10px}
.tda-flow-row button.ready{border-color:#43948470;background:color-mix(in srgb,#30ae90 8%,var(--paper))}
.tda-flow-row button:hover,.tda-plan article:focus-within{border-color:#278171;box-shadow:0 0 0 2px #27817116}
.tda-flow-row span{color:var(--muted);font-size:12px;overflow-wrap:anywhere}
.tda-flow-row .ready span{color:color-mix(in srgb,#209776 70%,currentColor)}
.tda-flow-row strong{font-weight:550;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere;max-width:100%}
.tda-diagram.compact .tda-flow-row{grid-auto-flow:row;gap:5px;margin-bottom:10px}
.tda-diagram.compact button{max-width:none;display:grid;grid-template-columns:30% 1fr;padding:7px}
.tda-plan article{scroll-margin:18px}
.tda-plan .tda-order{background:var(--paper);padding:18px}
.tda-plan .tda-order .tda-coop-stats>div{background:var(--soft);border:0}
@container (min-width:850px){
  .tda-plan.tda-planned{max-width:1160px}
  .tda-plan-grid{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);grid-template-rows:max-content minmax(max-content,1fr);gap:0 24px;align-items:start}
  .tda-plan-grid .tda-order{grid-column:2;grid-row:1/3;position:sticky;top:14px;margin:12px 0 0;max-height:max(280px,calc(100vh - 270px));overflow:auto}
  .tda-plan-grid>div{grid-column:1;min-width:0}
}
`
