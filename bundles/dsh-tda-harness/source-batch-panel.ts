import {createElement as h,useState} from 'react'
import type {SourceBatchInput,SourceBatchView} from './source-domain.ts'
import {sourceHunk} from './source-domain.ts'
import {buildId} from './build.ts'
import type {ManualTask,Submit} from './workflow.ts'

const blank=():SourceBatchInput=>({path:'',from:'',to:'',expected:'',dependsOn:[]})
export function SourceBatchPanel({task,root,submit,pending}:{
 task:ManualTask;root:{root:string;sessionId:string};submit:Submit;pending:boolean
}) {
 const [files,setFiles]=useState<SourceBatchInput[]>([blank(),blank()])
 const [batch,setBatch]=useState<SourceBatchView>()
 const [error,warn]=useState('')
 const [testPath,setTest]=useState('')
 const [scan,setScan]=useState<SourceBatchView['discovery']>()
 const [trusted,trust]=useState(false)
 const [reviewed,review]=useState(false)
 const clear=()=>{setScan(undefined);trust(false);review(false);setBatch(undefined);warn('')}
 const edit=(index:number,field:keyof SourceBatchInput,value:string|string[])=>{
  const old=files[index]!.path
  setFiles(files.map((file,i)=>{
   if(i===index)return {...file,[field]:value}
   if(field!=='path'||typeof value!=='string'||!old)return file
   return {...file,dependsOn:file.dependsOn.map(dep=>dep===old?value:dep).filter(Boolean)}
  }));clear()
 }
 const act=async(action:string,projectScan=false)=>{
  if(pending)return
  warn('')
  try{
   const result=await submit({action,build:buildId,goalId:task.goalId,taskId:task.id,revision:task.revision,...root,
    ...(action==='source-batch-preview'?{files,testPath,trustedTest:trusted,...(projectScan?{projectScan:true}:scan?{projectStamp:scan.stamp}:{})}:{}),
    ...(action==='source-batch-retain'&&reviewed?{token:batch?.token,confirmed:true,reviewedToken:batch?.token}:{}),
    ...(['source-batch-apply','source-batch-recover','source-batch-restore'].includes(action)?{token:batch?.token,confirmed:true}:{})})
   review(false)
   if(result.batch?.discovery){setScan(result.batch.discovery);trust(false);setBatch(undefined)}
   else if(result.batch){setBatch(result.batch);setScan(undefined);trust(false)}
  }catch(e){
   setBatch(undefined);warn((e instanceof Error?e.message:'批次操作失败')+' 请查看最近批次核对实际文件状态。')
  }
 }
 const exportReview=()=>{
  if(!batch||batch.state!=='preview')return
  const files=batch.files.map(({path,before,after})=>({path,before,after}))
  const blob=new Blob([JSON.stringify({version:1,goalId:task.goalId,taskId:task.id,revision:task.revision,files},null,2)],{type:'application/json'})
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.download='tda-review-'+batch.token.slice(0,12)+'.json';link.href=url;link.click()
  setTimeout(()=>URL.revokeObjectURL(url),2000)
 }
 const button=(label:string,action:string,disabled=false)=>h('button',{
  type:'button',disabled:pending||disabled,className:action==='source-batch-apply'?'tda-action':'tda-preview',
  onClick:()=>void act(action)
 },label)
 return h('section',{'aria-label':'批量文件修改'},
  h('p',null,'每批 2 至 4 个已有文件。依赖仅控制修改顺序。核对差异并通过检查后才能应用。'),
  button('查看最近批次','source-batch-history'),
  ...files.map((file,index)=>h('fieldset',{key:index,disabled:pending,className:'tda-batch-editor',style:{minWidth:0,margin:'12px 0',border:'1px solid currentColor',borderRadius:8,padding:10}},
   h('legend',null,'文件 '+(index+1)),
   ...([['path','相对路径',200],['from','唯一匹配原文',4000],['to','替换内容',4000],['expected','验收文本',4000]] as const).map(([field,label,maxLength])=>
    h('label',{key:field},label,h(field==='path'?'input':'textarea',{
     value:file[field],maxLength,'aria-label':'文件 '+(index+1)+' '+label,
     onChange:(e:{target:{value:string}})=>edit(index,field,e.target.value)
    }))),
   h('label',null,'先完成的文件',h('select',{size:Math.max(1,files.length-1),multiple:true,value:file.dependsOn,'aria-label':'文件 '+(index+1)+' 依赖',
    onChange:(e:{target:{selectedOptions:ArrayLike<{value:string}>}})=>edit(index,'dependsOn',Array.from(e.target.selectedOptions).map(o=>o.value))},
    ...files.filter((other,i)=>i!==index&&other.path).map(other=>h('option',{key:other.path,value:other.path},other.path)))),
   files.length>2?h('button',{type:'button',className:'tda-preview',onClick:()=>{
    setFiles(files.filter((_,i)=>i!==index).map(f=>({...f,dependsOn:f.dependsOn.filter(dep=>dep!==file.path)})));clear()
   }},'移除此文件'):null
  )),
  files.length<4?h('button',{type:'button',className:'tda-preview',disabled:pending,onClick:()=>{setFiles([...files,blank()]);clear()}},'添加文件'):null,
  !testPath?h('button',{className:'tda-preview',type:'button',disabled:pending||files.some(f=>!f.path||!f.from||!f.expected),onClick:()=>void act('source-batch-preview',true)},'扫描项目 Node 测试与依赖'):null,
  scan?h('div',null,h('strong',null,scan.tests.length+' 个测试文件 · '+scan.paths.length+' 个副本'),
    h('p',null,'扫描 .test 和 .spec 的 js、cjs、mjs 文件及相对路径静态依赖。跳过隐藏目录、依赖包、构建与覆盖率目录。'),
    h('pre',null,scan.paths.join('\n')),
    h('button',{className:'tda-preview',onClick:clear},'取消项目测试')):null,
  !scan?h('label',null,'联合测试文件（选填）',h('input',{value:testPath,disabled:pending,maxLength:200,placeholder:'test/release.test.cjs',
   onChange:(e:{target:{value:string}})=>{setTest(e.target.value);clear()}})):null,
  (testPath||scan)?h('label',null,h('input',{type:'checkbox',style:{width:'auto'},checked:trusted,disabled:pending,onChange:(e:{target:{checked:boolean}})=>{trust(e.target.checked);setBatch(undefined)}}),scan?'我已核对并信任上述全部副本，允许运行这些测试。测试仍可联网。':'我信任所选文件，允许运行 Node 测试。临时目录仅含本批副本和测试，测试仍可联网。'):null,
  button(scan?'运行项目测试并检查批次':testPath?'检查批量副本并运行联合测试':'检查批量副本','source-batch-preview',!!(testPath||scan)&&!trusted||task.phase!=='active'||files.some(f=>!f.path.trim()||!f.from.trim()||!f.expected.trim()||f.from===f.to)),
  error?h('p',{role:'alert'},error):null,
  batch?h('div',{'aria-label':'批次检查结果'},
   h('strong',{role:'status'},({preview:'批量副本待核对',applied:'批量修改已应用','rolled-back':'批量修改已恢复',retained:'已保留现场并结束批次',partial:'部分文件需人工核对',interrupted:'批次中断，等待恢复'})[batch.state]),
   h('small',null,'批次 '+batch.token.slice(0,12)+' · '+new Date(batch.at).toLocaleString()),
   batch.suite?h('p',{style:{whiteSpace:'pre-wrap'}},(batch.suite.check.passed?'联合测试通过 · ':'联合测试未通过 · ')+batch.suite.path+' · '+batch.suite.check.detail):h('p',null,'本批仅做逐文件检查，未运行联合测试。'),
   batch.message?h('p',null,batch.message):null,
   ...batch.files.map((file,i)=>h('div',{key:file.path,className:'tda-batch-file'},
    h('strong',null,(i+1)+'. '+file.path),
    h('small',null,'状态 '+({preview:'待应用',applied:'已应用',changed:'需核对',restored:'已恢复',cancelled:'未改动',interrupted:'已中断'})[file.state]+' · 先完成 '+(file.dependsOn.join('、')||'无')),
    ...file.checks.map(c=>h('p',{key:c.name},(c.passed?'✓ ':'× ')+c.name+' · '+c.detail)),
    file.issue?h('p',{role:'alert'},file.issue):null,
    h('pre',{'aria-label':'批次差异 '+file.path},...sourceHunk(file.before,file.after).map((line,n)=>h('div',{
     key:n,className:'tda-diff-'+line.kind
    },line.line+' '+({add:'+',remove:'−',same:' '})[line.kind]+' '+line.text)))
   )),
   batch.state==='preview'?h('details',null,h('summary',null,'在独立 Git 工作树核对'),
    h('p',null,'导出包含全部所选文件的原文和新版，请仅在本地保管。工作树以已提交的 HEAD 为基础，不覆盖当前目录。'),
    h('code',null,'node scripts/tda-review-worktree.mjs <项目根目录> <导出的文件>'),
    h('button',{type:'button',className:'tda-preview',onClick:exportReview},'导出工作树审查包')):null,
   batch.state==='preview'?button('确认应用全部文件','source-batch-apply',batch.suite?.check.passed===false||batch.files.some(f=>f.checks.some(c=>!c.passed))||task.phase!=='active'):null,
   batch.state==='applied'?button('恢复整批应用前内容','source-batch-restore'):null,
   ['partial','interrupted'].includes(batch.state)?h('div',null,
    h('p',null,'恢复会检查每个文件并尝试还原应用前内容。外部修改会保留，并显示具体原因。恢复完成前该项目停止其他文件操作。'),
    button('核对并恢复中断批次','source-batch-recover'),
    batch.state==='partial'?h('div',null,
     h('label',null,h('input',{type:'checkbox',style:{width:'auto'},checked:reviewed,disabled:pending,onChange:(e:{target:{checked:boolean}})=>review(e.target.checked)}),'我已核对冲突文件，保留当前内容并自行处理。'),
     button('保留现场并结束批次','source-batch-retain',!reviewed)):null):null):null)
}
