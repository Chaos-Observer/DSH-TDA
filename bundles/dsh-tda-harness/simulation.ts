import { createElement as h, useState } from 'react'
import { simulate, type worklist } from './overview-domain.ts'

export function Simulation({rows,scope}: {rows: ReturnType<typeof worklist>; scope:string}) {
  const [selection, set] = useState<string[]>([])
  const [expanded, show] = useState(false)
  const focus = scope ? rows.filter(r=>r.task.goalId===scope) : rows
  const {candidates,chosen,affected}=simulate(focus,selection)
  if (!candidates.length) return null
  const names=new Map(rows.map(r=>[r.task.id,r.task.subject??r.task.id]))
  const free=affected.filter(r=>!r.remaining.length).length
  return h('div',{className:'tda-sim'},
    h('button',{className:'tda-sim-title','aria-expanded':expanded,onClick:()=>show(!expanded)},
      h('span',null,'完成后会怎样？'),h('b',null,expanded?'收起 ↑':'推演依赖 →')),
    expanded ? h('div',null,
      h('p',null,'勾选假设已通过验收的任务。只推演前置关系，不改任务或启动 Agent。'),
      ...candidates.map(({task,goal})=>h('label',{key:task.id},h('input',{type:'checkbox',checked:chosen.has(task.id),
        onChange:()=>set(chosen.has(task.id)?[...chosen].filter(id=>id!==task.id):[...chosen,task.id])}),
        h('span',null,task.subject??task.id,h('small',null,goal?.objective)))),
      h('div',{'aria-live':'polite'},h('strong',null,free+' 项前置全部满足 · '+(affected.length-free)+' 项仍需等待'),
        ...affected.map(({task,remaining,goal})=>h('div',{key:task.id,className:'tda-sim-impact'},
          h('b',null,task.subject??task.id),h('small',null,goal?.objective),
          h('span',null,remaining.length?'还差 '+remaining.map(id=>names.get(id)??id).join('、'):'前置已满足，仍需核对任务状态')))),
      h('button',{className:'tda-preview',onClick:()=>set([]),disabled:!chosen.size},'清空推演')):null)
}
