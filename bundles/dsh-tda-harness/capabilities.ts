export const adapters={data:'数据统计',contains:'文件核对',exchange:'应用回执',test:'Node 副本测试'} as const
export type Adapter=keyof typeof adapters
export type Root={sessionId:string;root:string}
export type Binding={taskId:string;kind:Adapter;path:string;argument:string;stamp?:string}
export type Connection=Root&{id:string;bindings:Binding[];archive:boolean}
export function suggest(subject:string):Adapter{
  return /回归|单元测试|node:test/i.test(subject)?'test':/统计|数值|总额|合计|均值|数据分析/i.test(subject)?'data':
    /文件|文档包含|核对内容/.test(subject)?'contains':'exchange'
}
export function validBinding(v:Binding){
  return !!v&&typeof v.kind==='string'&&Object.hasOwn(adapters,v.kind)&&typeof v.taskId==='string'&&
    typeof v.path==='string'&&typeof v.argument==='string'&&v.path.length<=200&&v.argument.length<=200&&
    (v.kind==='exchange'?v.path===''&&v.argument==='':!!v.path.trim()&&!!v.argument.trim())
}
export function smartPlan(text:string){
  const words=text.trim().split(/(?:[；;。\n]|(?=然后|最后)|并且|同时|以及|、)/u).map(x=>x.trim()).filter(Boolean)
  const steps=words.map((name,i)=>{
    const after=i&&/总结|汇总|综合|最后|复盘|根据|基于|整合/.test(name)?Array.from({length:i},(_,k)=>k):i&&name.startsWith('然后')?[i-1]:[]
    const format=/实际|运行测试|执行测试|核对文件|统计.*(?:数据|金额)|预订|付款|部署|发送邮件|现场|发布到|读取|抓取|联网|修改文件|回执/.test(name)?'receipt':
      /清单|待办|检查项/.test(name)?'checklist':/JSON|结构化/i.test(name)?'json':
      /表格|排期表|对照表|预算表|流程表|数据表|CSV/i.test(name)?'table':'document'
    return {name:name.replace(/^(然后|最后)/,''),after,format} as import('./plan.ts').Step
  })
  const criteria=steps.filter((_,i)=>!steps.some(s=>s.after.includes(i))).map(s=>s.name+' · '+(
    s.format==='receipt'?'有可追溯的执行证据':s.format==='table'?'列名完整，行列一致':
    s.format==='json'?'字段含义清楚且结构有效':s.format==='checklist'?'包含可执行动作和完成条件':'符合目标且说明依据与限制'))
  return {steps,criteria:criteria.slice(0,12).join('\n'),title:text.replace(/\s+/g,' ').trim().slice(0,120),execution:'agents' as const}
}
