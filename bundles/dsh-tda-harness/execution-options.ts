import {createElement as h,useState} from 'react'
import {adapters,suggest,validBinding,type Binding,type Adapter} from './capabilities.ts'
import type {PreparedPlanView,ModelRoute} from './orchestration-domain.ts'

export function useExecution(plan:PreparedPlanView,models:readonly ModelRoute[]){
  const [selected,select]=useState(''),[reviewer,setReviewer]=useState(''),[hours,setHours]=useState(24)
  const [archive,write]=useState(false),[bindings,set]=useState<Binding[]>([])
  const root=plan.roots?.find(r=>JSON.stringify(r)===selected)
  const route=models.find(m=>JSON.stringify(m)===reviewer)
  const control={hours,...(route?{reviewer:route}:{}),...(root&&(bindings.length||archive)?{connection:{...root,archive,bindings}}:{})}
  const bad=!!(reviewer&&!route||selected&&!root||bindings.some(b=>!validBinding(b)))
  const inputStyle={width:'100%',display:'block',padding:7,borderRadius:6,margin:'4px 0',border:'1px solid #8797a76b',background:'transparent',color:'inherit',boxSizing:'border-box'} as const
  type Change={target:{value:string}}
  const panel=h('div',{style:{borderBlock:'1px solid #8797a748',paddingBlock:10,marginBlock:10}},
    h('strong',null,'执行与核验'),
    h('label',null,'委托时限',h('select',{value:hours,onChange:(e:Change)=>setHours(Number(e.target.value))},
      ...[1,8,24,72,168].map(n=>h('option',{key:n,value:n},n<24?n+' 小时':n/24+' 天')))),
    plan.steps.some(t=>t.format!=='receipt')?h('label',null,'复核模型',h('select',{value:reviewer,onChange:(e:Change)=>setReviewer(e.target.value)},
      h('option',{value:''},'同一模型，独立调用'),...models.map(m=>h('option',{key:JSON.stringify(m),value:JSON.stringify(m)},m.provider+' / '+m.model)))):null,
    plan.roots?.length||selected?h('label',null,'关联项目目录',h('select',{value:selected,onChange:(e:Change)=>{select(e.target.value);set([]);write(false)}},
      h('option',{value:''},'不访问项目文件'),...(plan.roots??[]).map(r=>h('option',{key:JSON.stringify(r),value:JSON.stringify(r)},r.root+' · '+r.sessionId))))
      :h('small',null,'可在项目看板关联有工作目录的在线会话，启用文件核验与自动归档。'),
    root?h('div',null,h('p',{style:{overflowWrap:'anywhere'}},root.root),
      h('label',null,h('input',{type:'checkbox',checked:archive,onChange:()=>write(!archive)}),' 自动写入新目录并核对交付清单'),
      ...plan.steps.filter(t=>t.format==='receipt').map(step=>{
        const taskId=step.taskId
        const base=bindings.filter(b=>b.taskId!==taskId)
        const b=bindings.find(b=>b.taskId===taskId)
        const adapter=suggest(step.subject)
        const pick=(kind:string)=>set(kind?[...base,{taskId,kind:kind as Adapter,path:'',argument:''}]:base)
        return h('section',{key:taskId,style:{paddingBlock:8}},
          h('strong',null,step.subject),
          h('label',null,'核验方式',h('select',{value:b?.kind??'',onChange:(e:Change)=>pick(e.target.value)},
            h('option',{value:''},'手工登记'),...Object.entries(adapters).map(([v,name])=>h('option',{key:v,value:v},name+(v===adapter?' · 推荐':''))))),
          !b?null:b.kind==='exchange'?h('small',null,'在新目录写入请求，含任务名称和编号。等关联应用返回匹配的成功回执。请只使用可信目录。'):
          h('div',null,
            h('label',null,'相对路径',h('input',{style:inputStyle,value:b.path,maxLength:200,placeholder:b.kind==='data'?'data.csv 或 data.json':'项目内的文件',
              onChange:(e:Change)=>set([...base,{...b,path:e.target.value}])})),
            h('label',null,({data:'统计数值列',test:'测试文件路径',contains:'必须包含的原文'})[b.kind],
              h('input',{style:inputStyle,value:b.argument,maxLength:200,onChange:(e:Change)=>set([...base,{...b,argument:e.target.value}])})),
            b.kind==='test'?h('p',null,'启动后将在临时副本运行所选 Node 测试。测试仍能联网，仅选择可信源码和测试。'):null))
      }),
      bindings.length?h('small',null,'后续模型只接收核验摘要，不发送源文件。'):null):null,
    bad?h('p',{role:'alert'},'请补齐核验条件，检查项目目录和模型是否仍在线。'):null)
  return {control,bad,panel}
}
