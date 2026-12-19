import {createElement as h} from 'react'
import type { ProjectNotice } from './project-domain.ts'
import type { Submit } from './workflow.ts'
import { buildId } from './build.ts'

export function Notices({items,submit,disabled,open}:{
  items:ProjectNotice[];submit:Submit;disabled:boolean;open:(item:ProjectNotice)=>void
}) {
  if (!items.length) return null
  const read=async(n:ProjectNotice,minutes?:number)=>{
    try { await submit({action:'ack-project-notice',noticeId:n.id,minutes,goalId:n.goalId,build:buildId}) }
    catch { /* The workspace reports submission errors. */ }
  }
  return h('details',{className:'tda-notices','aria-label':'项目提醒'},
    h('summary',null,h('strong',{'aria-live':'polite'},'项目提醒 · '+items.length),
      h('span',null,items[0]!.kind+' · '+items[0]!.objective)),
    h('div',null,
      h('small',null,'稍后提醒和已读状态在本工作区共享。标为已读后仍可在原任务处理。'),
      ...items.map(n=>h('article',{key:n.id},
        h('div',null,h('strong',null,n.kind+' · '+n.title),
          h('small',null,n.objective+' · '+n.goalId+' · '+new Date(n.at).toLocaleString())),
        h('div',{className:'tda-controls'},
          h('button',{className:'tda-preview',disabled,onClick:()=>open(n)},'查看事项'),
          h('button',{disabled,onClick:()=>void read(n,60)},'1 小时后提醒'),
          h('button',{disabled,onClick:()=>void read(n,1440)},'明天此时提醒'),
          h('button',{disabled,onClick:()=>void read(n)},'标为已读'))))))
}
export const noticesStyle=`
.tda-notices{flex:none;margin:6px 10px;padding:8px 12px;background:var(--soft);border-radius:10px;border:1px solid var(--edge);font-size:13px;overflow-wrap:anywhere}
.tda-notices summary{cursor:pointer;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.tda-notices summary strong{color:var(--accent,inherit);margin-right:10px}
.tda-notices>div{max-height:30vh;overflow:auto;padding-top:8px}
.tda-notices article{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;padding:9px 0;border-top:1px solid var(--edge)}
.tda-notices small{color:var(--muted);display:block;margin:4px 0}
`
