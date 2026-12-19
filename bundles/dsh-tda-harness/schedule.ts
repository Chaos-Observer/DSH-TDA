import {createElement as h,useState} from 'react'
import {validSchedule,type Schedule} from './project-domain.ts'
import type {Objective,Submit} from './workflow.ts'
import {buildId} from './build.ts'

export function Milestone({goal,submit,pending}:{goal:Objective;submit:Submit;pending:boolean}){
  const [form,set]=useState<Schedule>(goal.schedule??{group:'',milestone:'',start:'',due:'',pinned:false,revision:0})
  const field=(key:'group'|'milestone'|'start'|'due',title:string,type='text')=>h('label',null,title,
    h('input',{type,value:form[key],maxLength:80,onChange:(e:{target:{value:string}})=>set({...form,[key]:e.target.value})}))
  return h('details',{className:'tda-dates'},
    h('summary',null,'项目组与里程碑',h('span',null,[goal.schedule?.group,goal.schedule?.milestone,goal.schedule?.due].filter(Boolean).join(' · ')||'未排期')),
    h('div',null,field('group','项目组'),field('milestone','里程碑或版本'),field('start','开始日期','date'),field('due','计划交付日期','date')),
    h('label',null,h('input',{type:'checkbox',checked:form.pinned,onChange:()=>set({...form,pinned:!form.pinned})}),'优先推荐此目标'),
    !validSchedule(form)?h('p',{role:'alert'},'请检查日期顺序和分组名称。'):null,
    h('p',null,'排期用于展示和建议。保存不会启动任务或调整预算。'),
    h('button',{className:'tda-preview',disabled:pending||!validSchedule(form),
      onClick:()=>void submit({action:'set-schedule',goalId:goal.goalId,revision:goal.revision,schedule:form,build:buildId}).catch(()=>{})},'保存里程碑'))
}
export function Portfolio({goals,open}:{goals:readonly Objective[];open:(id:string)=>void}){
  const items=goals.filter(g=>g.schedule&&(g.schedule.group||g.schedule.due||g.schedule.start||g.schedule.milestone||g.schedule.pinned))
    .sort((a,b)=>a.schedule!.group.localeCompare(b.schedule!.group)||a.schedule!.due.localeCompare(b.schedule!.due))
  if(!items.length)return null
  const now=new Date()
  const today=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)
  const days=items.flatMap(g=>[g.schedule!.start,g.schedule!.due]).filter(Boolean).sort()
  const from=Date.parse(days[0]??today),end=Date.parse(days.at(-1)??today)+86400000
  return h('details',{className:'tda-road'},
    h('summary',null,'项目排期 · '+items.length+' 个目标',h('span',null,days.length?days[0]+' 至 '+days.at(-1):'未设置日期')),
    ...items.map(g=>{
      const s=g.schedule!
      const start=Date.parse(s.start||s.due),finish=Date.parse(s.due||s.start)+86400000
      const late=g.phase==='active'&&s.due&&s.due<today
      return h('button',{type:'button',key:g.goalId,onClick:()=>open(g.goalId)},
        h('small',null,[s.group||'未分组',s.milestone,s.pinned?'优先':''].filter(Boolean).join(' · ')),
        h('strong',null,g.objective),
        h('small',null,[g.outcome==='success'?'已交付':late?'已过计划日期':'',s.start&&'开始 '+s.start,s.due&&'交付 '+s.due].filter(Boolean).join(' · ')),
        Number.isFinite(start)?h('div',null,h('i',{style:{left:100*(start-from)/(end-from)+'%',width:100*(finish-start)/(end-from)+'%',background:late?'#cc613e':'#279384'}})):null)
    }))
}
export const scheduleStyle=`
.tda-dates,.tda-road{padding:12px 16px;border:1px solid var(--edge);background:var(--paper);border-radius:12px;overflow-wrap:anywhere}
.tda-dates summary,.tda-road summary{font-weight:600;cursor:pointer}
.tda-dates summary span,.tda-road summary span{margin-left:10px;font-size:12px;font-weight:400;color:var(--muted)}
.tda-dates>div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:10px;margin:12px 0}
.tda-dates>div input{display:block;color:inherit;background:var(--soft);border:1px solid var(--edge);padding:8px;font:inherit;width:100%;border-radius:8px}
.tda-road{margin:0 0 12px}.tda-road button{font:inherit;width:100%;border:0;border-top:1px solid var(--edge);background:none;color:inherit;text-align:left;cursor:pointer;padding:8px}
.tda-road small{display:block}.tda-road button>div{position:relative;background:var(--edge);height:9px;border-radius:4px}
.tda-road i{position:absolute;height:100%;min-width:2px;border-radius:4px}
`
