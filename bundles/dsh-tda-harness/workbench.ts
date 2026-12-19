import {Portfolio} from './schedule.ts'
import { createElement as h, useState, useLayoutEffect, useRef, type ReactNode } from 'react'
import { Simulation } from './simulation.ts'
import { categories, worklist, nextAction, hasAcceptanceEvidence, projectLabel, type DeskMemory, type Category } from './overview-domain.ts'
import type { ManualTask, Objective } from './task-types.ts'

const tones:Record<Category,string> = { 待决策:'#c57728', 待核对:'#8765c1', 进行中:'#417cce', 可开始:'#259b90', 受阻:'#d35f50', 已通过:'#268456', 其他:'#8391a0' }
type Props = {
  memory:DeskMemory;recent:ReactNode
  goals:readonly Objective[]; tasks:readonly ManualTask[]; decisions:string[]; demo:boolean; chat:ReactNode; action:ReactNode
  inspect:(task:ManualTask)=>void; open:(id:string)=>void; collaboration:(id:string)=>string
  locate:(task:ManualTask,kind:Category)=>void; sample:()=>void
}
export function Workbench({memory,recent,goals,tasks,decisions,collaboration,demo,chat,action,open,inspect,locate,sample}:Props) {
  const [filter,pick] = useState<Category | ''>(memory.filter)
  const [goal,focus] = useState(goals.some(g=>g.goalId===memory.goal)?memory.goal:'')
  const [query,search] = useState(memory.query)
  const [limit,more] = useState(memory.limit)
  const root=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const main=root.current?.closest('main')
    if(!main)return
    main.scrollTop=memory.scroll
    const save=()=>{memory.scroll=main.scrollTop}
    main.addEventListener('scroll',save)
    return ()=>{main.removeEventListener('scroll',save)}
  },[memory])
  useLayoutEffect(()=>{Object.assign(memory,{filter,goal,query,limit})},[memory,filter,goal,query,limit])
  const rows=worklist(goals,tasks,collaboration,new Set(decisions))
  const projects=goals.map(g=>{
    const items=rows.filter(r=>r.task.goalId===g.goalId)
    const passed=items.filter(r=>r.kind==='已通过').length
    const percent=items.length?Math.round(100*passed/items.length):0
    const ready=g.phase==='active' && !!g.manifest && items.length>0 && items.every(r=>hasAcceptanceEvidence(r.task))
    return {g,items,passed,percent,ready}
  }).sort((a,b)=>Number(!!b.g.schedule?.pinned)-Number(!!a.g.schedule?.pinned))
  const scoped=rows.filter(r=>(!goal || r.task.goalId===goal) &&
    [r.goal?.objective,r.goal?.schedule?.group,r.goal?.schedule?.milestone,r.task.subject,r.task.ownerId,r.task.goalId,r.task.id,r.task.blockedReason].join(' ').toLowerCase().includes(query.toLowerCase().trim()))
  const visible=scoped.filter(r=>!filter || r.kind===filter)
  const count=(k:Category)=>scoped.filter(r=>r.kind===k).length
  const delivery=!filter&&!query.trim()?projects.find(p=>p.ready&&(!goal||p.g.goalId===goal)):undefined
  const candidate=nextAction(visible)
  const priority=delivery && candidate?.row.kind!=='待决策' && candidate?.row.kind!=='待核对'?undefined:candidate
  const label=(g:Objective)=>projectLabel(g,goals)
  const focusedGoal=goals.find(g=>g.goalId===goal)
  const rowGoal=(r:typeof rows[number])=>r.goal?label(r.goal):r.task.goalId
  const visit=({task,kind}:typeof rows[number])=>kind==='受阻'||kind==='待决策'?locate(task,kind):inspect(task)
  const reset=()=>{pick('');search('');focus('');more(8)}
  const stage=(name:Category,label:string)=>h('button',{type:'button','aria-pressed':filter===name,
    onClick:()=>{pick(filter===name?'':name);more(8)}},h('strong',null,count(name)),h('span',null,label))
  const display=filter||'全部任务'
  return h('div',{ref:root,className:'tda-home tda-desk'},
    h('div',{className:'tda-home-line'},h('h2',null,demo?'示例概览':'工作概览'),
      h('div',{className:'tda-controls'},chat,action)),
    h('section',{className:'tda-priorities','aria-label':'工作重点'},
      h('div',{className:'tda-pulse'},stage('待决策','等决定'),stage('待核对','等核对'),stage('可开始','可着手'),stage('受阻','有阻碍')),
      priority?h('div',{className:'tda-priority'},
        h('div',null,h('small',null,'建议先看 · '+rowGoal(priority.row)),
          h('strong',null,priority.row.task.subject??priority.row.task.id),h('span',null,priority.reason)),
        h('button',{type:'button',onClick:()=>visit(priority.row)},priority.action+' →')):
        delivery?h('div',{className:'tda-priority'},
          h('div',null,h('small',null,'待确认交付'),h('strong',null,label(delivery.g)),
            h('span',null,delivery.items.length+' 项任务均有验收证据，核对清单后由你确认交付。')),
          h('button',{type:'button',onClick:()=>open(delivery.g.goalId)},'核对交付清单 →')):
        h('p',null,!visible.length?'当前范围没有任务。':visible.every(r=>r.kind==='已通过')?'当前范围的任务都已通过验收。':'当前范围没有需要立即处理的任务。'),
      goal||filter||query?h('div',{className:'tda-scope-line'},h('span',null,[focusedGoal&&label(focusedGoal),filter,query&&'“'+query+'”'].filter(Boolean).join(' · ')),
        h('button',{type:'button',onClick:reset},'清除条件')):null),
    !goal&&!filter&&!query?recent:null,
    !goal&&!filter&&!query?h(Portfolio,{goals,open}):null,
    h('div',{className:'tda-desk-grid'},
      h('section',{className:'tda-portfolio'},
        h('div',{className:'tda-home-line'},h('h3',null,'项目进度'),h('small',null,projects.length+' 个目标')),
        ...projects.map(({g,items,passed,percent,ready})=>h('button',{key:g.goalId,onClick:()=>open(g.goalId),className:'tda-objective'},
          h('svg',{width:52,height:52,viewBox:'0 0 52 52','aria-hidden':true},
            h('circle',{cx:26,cy:26,r:22,fill:'none',stroke:'var(--edge)',strokeWidth:4}),
            h('circle',{cx:26,cy:26,r:22,fill:'none',stroke:'#289885',strokeWidth:4,strokeLinecap:percent?'round':'butt',pathLength:100,strokeDasharray:percent+' 100',transform:'rotate(-90 26 26)'}),
            h('text',{x:26,y:30,textAnchor:'middle',fontSize:11,fontWeight:600,fill:'currentColor'},percent+'%')),
          h('div',null,h('strong',null,label(g)),
            h('small',null,(g.outcome==='success'?'已交付 · ':ready?'核对交付 · ':'')+passed+' / '+items.length+' 项通过'),
            h('div',{className:'tda-segments','aria-hidden':true},...categories.map(k=>{
              const n=items.filter(i=>i.kind===k).length
              return n?h('i',{key:k,title:k+' '+n,style:{background:tones[k],flex:n}}):null
            }))))),
        h(Simulation,{rows,scope:goal,key:goal}),
        !demo?h('button',{className:'tda-preview',onClick:sample},'体验多任务示例 →'):null),
      h('section',{className:'tda-queue'},
        h('div',{className:'tda-desk-search'},
          h('input',{'aria-label':'搜索工作概览',placeholder:'搜索任务、目标或负责人',value:query,onChange:(e:{target:{value:string}})=>{search(e.target.value);more(8)}}),
          h('select',{'aria-label':'概览目标',value:goal,onChange:(e:{target:{value:string}})=>{focus(e.target.value);pick('');search('');more(8)}},
            h('option',{value:''},'全部目标'),...goals.map(g=>h('option',{key:g.goalId,value:g.goalId},label(g))))),
        h('div',{className:'tda-stages','aria-label':'任务阶段'},
          h('button',{'aria-pressed':!filter,onClick:()=>{pick('');more(8)}},'全部 '+scoped.length),
          ...categories.filter(k=>k!=='其他'||count(k)||filter===k).map(k=>h('button',{key:k,'aria-pressed':filter===k,
            onClick:()=>{pick(filter===k?'':k);more(8)}},h('i',{style:{background:tones[k]}}),k+' '+count(k)))),
        h('div',{className:'tda-home-line'},h('h3',null,display),h('small',null,'按阶段和直接影响排序')),
        ...visible.slice(0,limit).map(row=>{
          const {task,kind,waiting,work,impact}=row
          return h('button',{key:task.id,className:'tda-next',onClick:()=>visit(row)},
          h('span',{style:{borderColor:tones[kind]}},work||kind),
          h('div',null,h('strong',null,task.subject??task.id),
            h('small',null,[rowGoal(row),task.ownerId,impact?'影响 '+impact+' 项后续':''].filter(Boolean).join(' · ')),
            kind==='受阻'?h('small',null,task.blockedReason || '等待 '+waiting.map(id=>tasks.find(t=>t.id===id)?.subject??id).join('、')):null),
          h('b',{'aria-hidden':true},kind==='受阻'?'依赖':kind==='待决策'?'决策':kind==='待核对'?(work?'结果':'验收'):'详情'))}),
        visible.length>limit?h('button',{className:'tda-preview',onClick:()=>more(limit+12)},'更多任务 · '+(visible.length-limit)):null,
        !visible.length?h('div',{className:'tda-empty'},'此范围内没有匹配的任务。',h('button',{className:'tda-preview',onClick:reset},'重置筛选')):null)))
}
