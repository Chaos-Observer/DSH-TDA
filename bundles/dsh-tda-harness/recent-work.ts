import { projectLabel } from './overview-domain.ts'
import {createElement as h,useEffect,useState} from 'react'
import type {ManualTask,Objective} from './task-types.ts'

type Visit={goalId:string;taskId:string;at:number}
const slot=(scope:string)=>'tda.recent.tasks.v1.'+scope
function readVisits(scope:string):Visit[]{
  if(!scope)return []
  try{
    const rows:unknown=JSON.parse(localStorage.getItem(slot(scope))??'[]')
    if(!Array.isArray(rows))return []
    return rows.filter((r):r is Visit=>!!r&&typeof r.goalId==='string'&&typeof r.taskId==='string'&&Number.isSafeInteger(r.at)).slice(0,8)
  }catch{return []}
}
export function useRecentTasks(scope:string,task:ManualTask|undefined){
  const [saved,replace]=useState<{scope:string;rows:Visit[]}>({scope:'',rows:[]})
  useEffect(()=>{
    const rows=readVisits(scope)
    if(scope&&task){
      const visit={goalId:task.goalId,taskId:task.id,at:Date.now()}
      const next=[visit,...rows.filter(r=>r.taskId!==task.id||r.goalId!==task.goalId)].slice(0,8)
      try{localStorage.setItem(slot(scope),JSON.stringify(next))}catch{/* Keep navigation available in memory. */}
      replace({scope,rows:next})
    }else if(scope)replace(previous=>previous.scope===scope?previous:{scope,rows})
  },[scope,task?.goalId,task?.id])
  const clear=()=>{
    if(!scope)return
    try{localStorage.removeItem(slot(scope))}catch{/* The browser may disable storage. */}
    replace({scope,rows:[]})
  }
  return {rows:scope&&saved.scope===scope?saved.rows:[],clear}
}
export function RecentWork({recent,tasks,goals,label,open}:{
  recent:ReturnType<typeof useRecentTasks>;tasks:readonly ManualTask[];goals:readonly Objective[]
  label:(task:ManualTask)=>string;open:(task:ManualTask)=>void
}){
  const entries=recent.rows.flatMap(r=>{
    const task=tasks.find(t=>t.id===r.taskId&&t.goalId===r.goalId&&t.phase!=='complete')
    const goal=goals.find(g=>g.goalId===r.goalId&&g.phase==='active')
    return task&&goal?[{task,goal,at:r.at}]:[]
  }).slice(0,3)
  if(!entries.length)return null
  return h('section',{'aria-label':'继续上次工作',className:'tda-recent'},
    h('div',null,h('strong',null,'继续上次工作'),h('button',{type:'button',onClick:recent.clear},'清除最近访问')),
    ...entries.map(({task,goal,at})=>h('button',{key:task.id,type:'button',onClick:()=>open(task)},
      h('span',null,h('small',null,projectLabel(goal,goals)+' · '+new Date(at).toLocaleString()),h('strong',null,task.subject??task.id)),
      h('span',null,label(task)+' →'))))
}
export const recentStyle=`
.tda-recent{margin:12px 12px 4px;border:1px solid var(--edge);border-radius:12px;overflow:hidden;background:var(--paper);font-size:13px}
.tda-recent>div,.tda-recent>button{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:10px 14px}
.tda-recent button{font:inherit;border:0;background:transparent;color:inherit;cursor:pointer}
.tda-recent>button{width:100%;border-top:1px solid var(--edge);text-align:left}
.tda-recent>button:hover{background:var(--soft)}
.tda-recent small,.tda-recent strong{display:block;overflow-wrap:anywhere}
.tda-recent small,.tda-recent>div button{color:var(--muted);font-size:12px}
.tda-recent>button span:last-child{flex:none;color:var(--accent,inherit);max-width:40%}
`
