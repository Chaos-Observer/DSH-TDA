import {createElement as h,useState,useRef,useEffect} from 'react'
import type {ManualTask,Objective} from './task-types.ts'
import {categories,initialDesk,type DeskMemory} from './overview-domain.ts'

export const sections=[
  {name:'概览',views:['home']},
  {name:'项目',views:['board','tasks','dependencies']},
  {name:'协作',views:['orchestration','owners']},
  {name:'待处理',views:['inbox','approvals']},
  {name:'成果',views:['artifacts']}
] as const
export type View=typeof sections[number]['views'][number]
export type LocationState={view:View;goal:string;task:string;query:string;filter:string;run:string;map:boolean}
export function remember(scope:string,location:LocationState,desk:DeskMemory){
  if(!scope)return
  try{localStorage.setItem('tda.place.2.'+scope,JSON.stringify({location,desk}))}catch{/* Storage is optional. */}
}
export function resume(scope:string,goals:readonly Objective[],tasks:readonly ManualTask[]){
  const text=(x:unknown)=>typeof x==='string'?x.slice(0,512):''
  try{
    const {location:l,desk:d}=JSON.parse(localStorage.getItem('tda.place.2.'+scope)??'null')
    if(!l||!d||!sections.some(s=>s.views.some(v=>v===l.view)))return
    const exists=(id:string)=>goals.some(g=>g.goalId===id)
    const goal=text(l.goal)
    if(goal&&!exists(goal))return
    const task=tasks.find(t=>t.id===l.task&&(!goal||t.goalId===goal)&&t.proposalStatus!=='rejected')
    const desk=initialDesk()
    if(!d.goal||exists(d.goal)){
      desk.goal=text(d.goal);desk.query=text(d.query)
      if(categories.includes(d.filter))desk.filter=d.filter
      if(Number.isSafeInteger(d.limit)&&d.limit>=8)desk.limit=Math.min(10000,d.limit)
      if(Number.isFinite(d.scroll))desk.scroll=Math.max(0,d.scroll)
    }
    const location:LocationState={view:l.view,goal,task:task?.id??'',query:text(l.query),filter:text(l.filter)||'all',
      run:task?text(l.run):'',map:l.map!==false}
    return {location,desk}
  }catch{return}
}

type Tab={id:View;label:string;count?:number}
type Props={tabs:Tab[];view:View;pending:boolean;goals:readonly Objective[];tasks:readonly ManualTask[];
  navigate:(view:View,goal?:string,task?:string)=>void; close:()=>void}
export function Finder({tabs,goals,tasks,navigate,close}:Props){
  const [query,search]=useState('')
  const ref=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const dialog=ref.current!
    const prior=document.activeElement
    dialog.showModal();dialog.querySelector('input')?.focus()
    return ()=>{dialog.close();if(prior instanceof HTMLElement)prior.focus()}
  },[])
  const q=query.toLowerCase().trim()
  const matches=(...fields:(string|undefined)[])=>fields.join(' ').toLowerCase().includes(q)
  const rows=[
    ...tabs.filter(t=>matches(t.label)).map(t=>({title:t.label,hint:'打开视图',go:()=>navigate(t.id)})),
    ...goals.filter(g=>matches(g.objective,g.goalId)).map(g=>({title:g.objective,hint:'项目 · '+g.goalId,go:()=>navigate('board',g.goalId)})),
    ...tasks.filter(t=>matches(t.id,t.goalId,t.subject,t.ownerId,t.description,t.progress,...(t.evidence??[]))).map(t=>({
      title:t.subject??t.id,hint:(goals.find(g=>g.goalId===t.goalId)?.objective??t.goalId)+' · '+t.id,
      go:()=>navigate('board',t.goalId,t.id)}))
  ]
  const jump=(index:number)=>{const entry=rows[index];if(entry){close();entry.go()}}
  return h('dialog',{className:'tda-finder',ref,'aria-label':'快速定位',onCancel:close,
    onKeyDown:(e:{key:string;stopPropagation:()=>void})=>e.stopPropagation()},
    h('div',{className:'tda-home-line'},h('strong',null,'快速定位'),h('button',{onClick:close},'关闭')),
    h('input',{autoFocus:true,value:query,'aria-label':'全局搜索',placeholder:'查项目、任务、负责人、记录、证据或视图',
      onChange:(e:{target:{value:string}})=>search(e.target.value),
      onKeyDown:(e:{key:string;preventDefault():void;nativeEvent:{isComposing:boolean}})=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();jump(0)}}}),
    h('small',null,rows.length?'匹配 '+rows.length+' 项 · 回车打开第一项':'没有匹配项，请换个关键词'),
    ...rows.slice(0,80).map((r,i)=>h('button',{key:i,onClick:()=>jump(i)},r.title,h('small',null,r.hint))))
}

export function Navigation({view,tabs,pending,navigate,find}:{view:View;tabs:Tab[];pending:boolean;navigate:(v:View)=>void;find:()=>void}){
  const group=sections.find(g=>g.views.some(v=>v===view))!
  const tab=(v:View)=>tabs.find(t=>t.id===v)!
  const button=(label:string,target:View,selected:boolean,count=0)=>h('button',{type:'button',key:label,
    className:'tda-tab'+(selected?' active':''),'aria-pressed':selected,'aria-label':label,disabled:pending,onClick:()=>navigate(target)},
    label,count?h('span',{className:'tda-tab-count'},count):null)
  return h('nav',{className:'tda-tabs tda-sections','aria-label':'任务视图'},
    h('div',null,...sections.map(s=>button(s.name,s.views[0],s===group,s.views.reduce((n,id)=>n+(tab(id).count??0),0))),
      h('button',{className:'tda-tab',title:'快速定位 · Ctrl+K','aria-label':'快速定位',disabled:pending,onClick:find},
        h('svg',{width:16,height:16,viewBox:'0 0 20 20',stroke:'currentColor',strokeWidth:1.8,fill:'none'},
          h('circle',{cx:8,cy:8,r:6}),h('path',{d:'M12 12L18 18'})))),
    group.views.length>1?h('div',{className:'tda-secondary'},...group.views.map(id=>button(tab(id).label,id,view===id,tab(id).count))):null)
}
export const navStyle=`
.tda-app .tda-tabs.tda-sections{display:block;padding:0 10px;overflow:visible;flex:none}
.tda-app .tda-tabs.tda-sections .tda-tab svg{display:block}
.tda-sections>div{display:grid;grid-template-columns:repeat(5,minmax(0,1fr)) 34px}
.tda-app .tda-sections .tda-tab{min-width:0;height:39px;font-weight:550}
.tda-sections .tda-secondary{display:flex;gap:4px;padding:5px 0;border-top:1px solid var(--edge)}
.tda-app .tda-secondary .tda-tab{height:30px;font-size:12px;padding:0 14px;flex:0 1 auto;border-radius:7px}
.tda-app .tda-secondary .tda-tab.active{background:var(--soft);box-shadow:none;border-bottom:0}
.tda-app .tda-secondary .tda-tab:after{display:none}
.tda-finder{border:1px solid var(--edge);background:var(--paper);color:inherit;border-radius:16px;width:min(92vw,580px);max-height:75vh;padding:18px}
.tda-finder::backdrop{background:#0e223c55}
.tda-finder button,.tda-finder input{font:inherit;color:inherit;background:var(--soft);border:0;border-radius:8px;padding:9px;cursor:pointer}
.tda-finder input,.tda-finder>button{display:block;text-align:left;width:100%;margin:7px 0;overflow-wrap:anywhere}
.tda-finder input{border:1px solid var(--edge);cursor:text}.tda-finder small{display:block;color:var(--muted)}
.tda-app :is(button,input,select,textarea,summary):focus-visible{outline:2px solid #269487;outline-offset:-2px}
.tda-trace{border-left:3px solid #298679;background:var(--soft);border-radius:8px;padding:12px;margin:9px 0}
@container(max-width:450px){.tda-app .tda-sections .tda-tab{padding:0 2px;font-size:12px;height:34px}.tda-app .tda-secondary .tda-tab{padding:0 12px}}
@media(prefers-color-scheme:dark){
  .tda-app{color-scheme:dark;--dsh-color-bg-primary:#19242c;--dsh-color-bg-secondary:#111b22;--dsh-color-border:#354650;--dsh-color-text-primary:#e5efef;--dsh-color-text-secondary:#b1c2cb;--accent:#69d4bd}
  .tda-app .tda-action,.tda-app .tda-action:hover{background:#17695b;color:#fff}
  .tda-app .tda-brand-icon,.tda-app .tda-tab.active .tda-tab-count{background:#15463e;color:#b9f4e3}
  .tda-app .tda-check-connection,.tda-app .tda-expand,.tda-app .tda-sim-title b,.tda-app .tda-tab.active{color:#8fddcc}
  .tda-app .tda-expand{background:var(--paper)}
  .tda-app .tda-quiet,.tda-app .tda-next small,.tda-app .tda-preview{color:var(--muted)}
}
@media(forced-colors:active){.tda-app button[aria-pressed=true]{outline:2px solid Highlight}}
@media(prefers-reduced-motion:reduce){.tda-app *{animation:none!important;transition:none!important;scroll-behavior:auto!important}}
`
