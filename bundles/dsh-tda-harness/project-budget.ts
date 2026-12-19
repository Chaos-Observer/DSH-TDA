import {createElement as h,useState} from 'react'
import {buildId} from './build.ts'
import {isFen,projectBalance,yuan,estimateFen} from './quota.ts'
import type {OrchestrationSnapshot} from './orchestration-domain.ts'

function parseYuan(text:string) {
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(text))return
  const [whole,fraction='']=text.split('.')
  const fen=Number(whole)*100+Number(fraction.padEnd(2,'0'))
  return isFen(fen)?fen:undefined
}
const runsForGoal=(data:OrchestrationSnapshot,goalId:string)=>data.plans.filter(p=>p.goalId===goalId).flatMap(p=>(p.runs??[]).filter(r=>r.reservedFen!==undefined&&r.usage&&r.settledFen===undefined))
type Props={data:OrchestrationSnapshot;goalId:string;active:boolean;disabled:boolean;send:(body:Record<string,unknown>)=>Promise<void>}
export function BudgetPanel({data,goalId,active,disabled,send}:Props){
  const budget=data.budgets?.find(b=>b.goalId===goalId)
  const [limit,change]=useState(budget?(budget.limitFen/100).toFixed(2):'')
  const [reserve,adjust]=useState(budget?(budget.perRunFen/100).toFixed(2):'')
  const [amounts,edit]=useState<Record<string,string>>({})
  const [prices,setPrices]=useState<Record<string,string[]>>({})
  const routes=new Map(runsForGoal(data,goalId).map(r=>[JSON.stringify([r.provider,r.model]),r]))
  const balance=budget&&projectBalance(data.plans,budget)
  const runs=data.plans.filter(p=>p.goalId===goalId).flatMap(p=>(p.runs??[]).map(r=>({p,r}))).sort((a,b)=>b.r.started-a.r.started)
  const ref={goalId,build:buildId,budgetRevision:budget?.revision??0,confirmed:true}
  const field=(name:string,value:string,set:(v:string)=>void)=>h('label',null,name,h('input',{
    value,disabled,inputMode:'decimal',maxLength:10,placeholder:'0.00',style:{maxWidth:120},
    onChange:(e:{target:{value:string}})=>set(e.target.value)}))
  const limitFen=parseYuan(limit),perRunFen=parseYuan(reserve)
  const busy=runs.some(x=>x.r.state==='running')
  return h('section',{className:'tda-quota','aria-label':'项目费用'},
    h('strong',null,balance&&budget?'项目可用 '+yuan(balance.remaining)+' / '+yuan(budget.limitFen):'项目金额预算未启用'),
    balance&&budget?h('div',null,
      h('meter',{min:0,max:Math.max(1,budget.limitFen),value:Math.max(0,balance.remaining),'aria-label':'项目剩余金额'}),
      h('small',null,'已登记 '+yuan(balance.spent)+' · 运行中 '+yuan(balance.running)+' · 待核账 '+yuan(balance.held)),
      balance.remaining<budget.perRunFen?h('p',{role:'status'},'余额不足一次预留，已暂停新生成。'):null):null,
    h('details',{open:!!balance&&(balance.held>0||balance.remaining<0)},h('summary',null,'预算设置与核账'),
      h('p',null,'从启用时起，所有准备单按次预留。停止或失败后仍需按服务商账单手动登记。实际扣费可能超过预留。'),
      active?h('div',null,field('项目总预算（元）',limit,change),field('单次预留（元）',reserve,adjust),
        h('button',{className:'tda-preview',disabled:disabled||busy||limitFen===undefined||!perRunFen||
          (budget?.limitFen===limitFen&&budget?.perRunFen===perRunFen),
          onClick:()=>void send({...ref,action:'set-project-budget',limitFen,perRunFen})},'确认保存项目预算'),
        h('small',null,busy?'请等待当前运行结束再调整预算。':'总预算可设为 0 暂停派发。保存后需重新计算并行建议。')):null,
      ...Array.from(routes,([key,route])=>h('details',{key},h('summary',null,'按用量估算 · '+route.provider+' / '+route.model),
        h('small',null,'填写每百万 Token 的人民币单价，缓存读写合并估算。单价仅本次查看有效，估算向上取整到分。'),
        ...['输入单价','输出单价','缓存单价'].map((name,index)=>h('div',{key:name},field(name,prices[key]?.[index]??'',value=>{
          const row=[...(prices[key]??['','',''])];row[index]=value;setPrices({...prices,[key]:row})
        }))))),
      ...runs.filter(({r})=>r.reservedFen!==undefined).map(({p,r})=>{
        const [input,output,cached]=prices[JSON.stringify([r.provider,r.model])]?.map(parseYuan)??[]
        const estimate=r.usage&&input!==undefined&&output!==undefined&&cached!==undefined?estimateFen(r.usage,{input,output,cached}):undefined
        const amount=amounts[r.id]??'',settledFen=parseYuan(amount)
        return h('div',{key:r.id,className:'tda-health-summary'},
          h('strong',null,p.steps.find(s=>s.taskId===r.taskId)?.subject??r.taskId),
          h('small',null,new Date(r.started).toLocaleString()+' · '+r.model+' · '+r.id.slice(0,8)),
          r.settledFen!==undefined?h('small',null,'已登记 '+yuan(r.settledFen)):
            r.state==='running'?h('small',null,'运行中 · 预留 '+yuan(r.reservedFen!)):
            h('div',null,h('small',null,'待核账 · 预留 '+yuan(r.reservedFen!)),
              h('small',null,!r.usage?'用量未上报，保留预留金额。':estimate===undefined?'核对用量和单价后可估算。':'按用量估算 '+yuan(estimate)+' · 请以账单为准'),
              field('账单金额（元）',amount,v=>edit({...amounts,[r.id]:v})),
              h('button',{disabled:disabled||settledFen===undefined,onClick:()=>void send({...ref,action:'settle-project-cost',
                planId:p.id,runId:r.id,settledFen})},settledFen===undefined?'填写账单金额':'确认登记 '+yuan(settledFen))))
      })))
}
