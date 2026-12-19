import {createElement as h,useState} from 'react'
import {buildId} from './build.ts'
import type {ManualTask,Objective} from './task-types.ts'
import type {DispatchPolicy,OrchestrationSnapshot} from './orchestration-domain.ts'
import {projectBalance,yuan} from './quota.ts'
import {fairQueue} from './fair-queue.ts'

type Props={data:OrchestrationSnapshot;tasks:readonly ManualTask[];goals:readonly Objective[];goal:string;
  disabled:boolean;send:(cmd:Record<string,unknown>)=>Promise<void>;locate:(task:ManualTask,id?:string)=>void}
function Settings({policy,send,disabled}:{policy:DispatchPolicy;send:Props['send'];disabled:boolean}){
  const [value,set]=useState(policy)
  const toggle=(key:'budgetRequired'|'paused'|'source'|'direct'|'native',label:string)=>h('label',null,
    h('input',{type:'checkbox',checked:value[key],onChange:()=>set({...value,[key]:!value[key]})}),label)
  return h('details',{className:'tda-govern','aria-label':'工作区策略'},
    h('summary',null,'工作区能力与并发设置 · v'+policy.revision),
    h('p',null,'作用于本工作区的后续调用。保存会清除待确认的并行建议，现有执行和历史结果保留。'),
    h('fieldset',{disabled},
      h('label',null,'并发上限',h('select',{value:value.slots,onChange:(e:{target:{value:string}})=>set({...value,slots:Number(e.target.value)})},
        ...[1,2,3,4].map(n=>h('option',{key:n,value:n},n+' 项')))),
      toggle('paused','暂停所有新派发'),toggle('budgetRequired','只允许设置了预算的项目派发'),
      toggle('native','允许原生子 Agent'),toggle('direct','允许直接文字调用'),toggle('source','允许编辑项目文件'),
      h('p',null,'子会话受宿主名额限制。预算按预留控制，服务商实际费用可能更高。关闭文件编辑后保留历史恢复操作。'),
      h('button',{className:'tda-action',disabled:JSON.stringify(value)===JSON.stringify(policy),
        onClick:()=>void send({action:'configure-dispatch',build:buildId,policy:value,confirmed:true})},'保存工作区策略')))
}
const states={running:'运行中',ready:'已返回',failed:'失败',adopted:'已采纳',cancelled:'已取消'}
export function DispatchBoard({data,tasks,goals,goal,send,disabled,locate}:Props){
  const policy=data.policy
  if(!policy)return null
  const queue=fairQueue(data,tasks,goals)
  const current=queue.next.filter(t=>!goal||goal===t.goalId)
  const now=Date.now()
  const runs=data.plans.flatMap(p=>(p.runs??[]).map(r=>({p,r}))).filter(({p})=>!goal||p.goalId===goal)
    .sort((a,b)=>Number(b.r.state==='running')-Number(a.r.state==='running')||b.r.started-a.r.started).slice(0,20)
  const from=Math.min(...runs.map(({r})=>r.started))
  const end=Math.max(...runs.map(({r})=>r.ended??now),from+1)
  const money=(data.budgets??[]).filter(b=>!goal||b.goalId===goal)
  const title=(id:string)=>goals.find(g=>g.goalId===id)?.objective??id
  return h('section',{className:'tda-fleet','aria-label':'协作调度'},
    h('div',{className:'tda-home-line'},h('strong',null,policy.paused?'已暂停新派发':'工作区并发 · '+queue.busy+' / '+policy.slots),
      h('small',null,'父会话余量 '+(data.parents??[]).reduce((n,p)=>n+Math.max(0,p.limit-p.running),0))),
    h(Settings,{key:policy.revision,policy,send,disabled}),
    runs.length?h('details',null,h('summary',null,'Agent 运行泳道 · 最近 '+runs.length+' 次'),
      h('p',null,'按实际开始和结束时间对齐，点击一行查看该次运行。'),
      ...runs.map(({p,r})=>{
        const task=tasks.find(t=>t.id===r.taskId&&t.goalId===p.goalId)
        const offset=100*(r.started-from)/(end-from)
        const seconds=Math.max(0,(r.ended??now)-r.started)/1000
        return h('button',{className:'tda-lane',key:r.id,disabled:!task,onClick:()=>task&&locate(task,r.id)},
          h('strong',null,title(p.goalId)+' · '+(task?.subject??r.taskId)),
          h('span',null,(r.childId?'子会话':'直接')+' · '+r.model+' · '+states[r.state]+' · '+seconds.toFixed(1)+' 秒'),
          h('div',null,h('i',{style:{left:offset+'%',width:Math.max(0,100*seconds*1000/(end-from))+'%',
            background:({running:'#347dcc',adopted:'#238473',ready:'#9361bd',failed:'#c44b32',cancelled:'#7b8390'})[r.state]}})),
          h('small',null,new Date(r.started).toLocaleString()+' · '+(r.usage?r.usage.total+' tokens':'用量未上报')+' · '+r.id.slice(0,8)))
      })):null,
    current.length?h('details',null,h('summary',null,'跨项目候选 · 当前范围 '+current.length+' 项'),
      h('p',null,'优先目标与计划日期靠前，各项目轮流推荐，项目内优先解除更多直接依赖。按最低输出额度试算，最终以确认时的模型、预算及父会话名额为准。'),
      ...current.map(t=>h('button',{key:t.id,className:'tda-lane',onClick:()=>locate(t)},
        title(t.goalId)+' · '+(t.subject??t.id),h('small',null,'影响 '+t.impact+' 项 · 核对准备单')))):null,
    money.length?h('details',null,h('summary',null,'项目费用对照 · '+money.length+' 个预算'),
      ...money.map(b=>{const f=projectBalance(data.plans,b);return h('p',{key:b.goalId},title(b.goalId)+' · 已结 '+yuan(f.spent)+' · 预留 '+yuan(f.held)+' · 可用 '+yuan(f.remaining))})):null)
}
export const fleetStyle=`
.tda-fleet{background:var(--paper);border:1px solid var(--edge);padding:14px;border-radius:12px;overflow-wrap:anywhere;margin:12px 0}
.tda-fleet summary{cursor:pointer;padding:9px 0;font-weight:550}
.tda-fleet details{border-top:1px solid var(--edge)}.tda-fleet>.tda-home-line{margin-bottom:10px}
.tda-fleet fieldset{border:0;min-width:0;padding:0 0 12px}.tda-fleet label{display:flex;align-items:center;gap:8px;margin:9px 0}
.tda-fleet .tda-lane{display:block;width:100%;padding:10px;color:inherit;font:inherit;border:0;text-align:left;background:var(--soft);border-radius:8px;cursor:pointer;margin:5px 0}
.tda-lane span,.tda-lane small{display:block;font-size:12px;color:var(--muted)}
.tda-lane div{position:relative;background:var(--edge);height:8px;border-radius:5px;margin:7px 0}
.tda-lane i{position:absolute;height:100%;min-width:3px;border-radius:5px}
`
