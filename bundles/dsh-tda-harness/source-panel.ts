import {createElement as h,useState} from 'react'
import {SourceBatchPanel} from './source-batch-panel.ts'
import {buildId} from './build.ts'
import type {ManualTask,Submit} from './workflow.ts'
import {sourceHunk,type SourceRoot,type SourceView} from './source-domain.ts'

export function SourcePanel({task,submit,pending}:{task:ManualTask;submit:Submit;pending:boolean}) {
  const [roots,list]=useState<SourceRoot[]>()
  const [session,choose]=useState('')
  const [path,file]=useState('')
  const [from,original]=useState('')
  const [to,edit]=useState('')
  const [testPath,selectTest]=useState('')
  const [trusted,trust]=useState(false)
  const [expected,expectText]=useState('')
  const [view,show]=useState<SourceView>()
  const [batchMode,toggleBatch]=useState(false)
  const [error,warn]=useState('')
  const root=roots?.find(r=>r.sessionId===session)
  const run=async(action:string)=>{
    if(pending)return
    warn('')
    try {
      let extra:Record<string,unknown>={...root,path}
      if(action==='source-preview') extra={...extra,from,to,expected,testPath,trustedTest:trusted}
      if(action==='source-apply'||action==='source-restore'||action==='source-recover') extra={...extra,token:view?.token,confirmed:true}
      const result=await submit({action,build:buildId,goalId:task.goalId,taskId:task.id,revision:task.revision,...extra})
      if(result.roots){list(result.roots);choose(result.roots.length===1?result.roots[0]!.sessionId:'')}
      show(result.change)
    }catch(e){show(undefined);warn(e instanceof Error?e.message:'请重新核对文件')}
  }
  const input=(name:string,value:string,set:(s:string)=>void,short=false)=>h('label',null,name,
    h(short?'input':'textarea',{value,disabled:pending,maxLength:short?200:4000,'aria-label':name,
      onChange:(e:{target:{value:string}})=>{set(e.target.value);trust(false);show(undefined);warn('')}}))
  const button=(name:string,action:string,disabled=false)=>h('button',{type:'button',disabled:pending||disabled,
    className:action==='source-apply'?'tda-action':'tda-preview',onClick:()=>void run(action)},name)
  return h('details',{className:'tda-source','aria-label':'项目文件修改'},
    h('summary',null,'项目文件修改'),
    h('p',null,'只修改选中的已有文件。预览会将原文和副本保存在本机 TDA 任务库。'),
    button(roots?'刷新项目目录':'选择项目目录','source-roots'),
    roots?.length?h('div',{className:'tda-source-mode'},h('button',{type:'button',className:'tda-preview',disabled:pending,onClick:()=>{toggleBatch(!batchMode);show(undefined)}},batchMode?'切换单文件':'切换批量修改')):null,
    roots && !roots.length?h('p',null,'请先在看板关联已打开项目目录的 DSH 对话。'):null,
    roots?.length?h('div',null,
      h('label',null,'关联项目目录',h('select',{value:session,disabled:pending,onChange:(e:{target:{value:string}})=>{choose(e.target.value);trust(false);show(undefined)}},
        h('option',{value:''},'选择项目'),...roots.map(r=>h('option',{key:r.sessionId,value:r.sessionId},r.root+' · '+r.sessionId)))),
      root?h('code',null,root.root):null,
      !batchMode?input('允许修改的相对路径',path,file,true):null,
      batchMode&&root?h(SourceBatchPanel,{key:JSON.stringify([task.goalId,task.id,root.root,root.sessionId]),task,root,submit,pending}):null,
      !batchMode?button('查看最近修改','source-history',!root||!path):null,
      !batchMode&&task.phase==='active'?h('div',null,input('唯一匹配的原文',from,original),input('替换内容',to,edit),
        input('验收时应包含的文本',expected,expectText),
        input('Node 测试文件（选填）',testPath,selectTest,true),
        testPath?h('label',null,h('input',{type:'checkbox',style:{width:'auto'},checked:trusted,disabled:pending,
          onChange:(e:{target:{checked:boolean}})=>{trust(e.target.checked);show(undefined)}}),'我信任这两个文件并允许运行测试。副本只含这两个文件，测试仍可联网。'):
          h('small',null,'例如 test/release.test.cjs。留空只做基础检查。'),
        button(testPath?'检查副本并运行测试':'检查隔离副本','source-preview',!!testPath&&!trusted||!root||!path||!from.trim()||!expected.trim()||from===to)):null):null,
    error?h('p',{role:'alert'},error):null,
    view?h('div',null,
      h('strong',{role:'status'},({preview:'副本待核对',applied:'已应用修改',restored:'已恢复原文',interrupted:'上次文件操作中断',cancelled:'已保留应用前内容，请重新预览',changed:'外部修改，已禁止恢复'})[view.state]),
      h('p',null,view.path+' · '+new Date(view.at).toLocaleString()),
      ...view.checks.map(c=>h('p',{key:c.name,style:{whiteSpace:'pre-wrap'}},(c.passed?'✓ ':'× ')+c.name+' · '+c.detail)),
      view.suite?h('small',null,'测试对应的副本 '+view.suite.candidate.slice(0,12)+' · 测试文件版本 '+view.suite.stamp.slice(0,12)):h('small',null,'仅运行列出的检查。项目测试套件未运行。'),
      h('pre',{'aria-label':'文件修改差异'},...sourceHunk(view.before,view.after).map((l,i)=>
        h('div',{className:'tda-diff-'+l.kind,key:i},l.line+' '+({add:'+',remove:'−',same:' '})[l.kind]+' '+l.text))),
      view.state==='interrupted'?h('div',null,
        h('p',null,'如果文件已写入，将补齐记录。未写入时保留操作前内容。发现外部修改时停止。'),
        button('核对并恢复中断操作','source-recover')):null,
      view.state==='preview'?button('确认应用此文件','source-apply',view.checks.some(c=>!c.passed)):null,
      view.state==='applied'?button('恢复应用前内容','source-restore'):null):null)
}
export const sourceStyle=`
.tda-source{margin:12px 0;padding:10px;border:1px solid var(--edge);border-radius:9px;background:var(--soft);overflow-wrap:anywhere}
.tda-source summary{cursor:pointer;font-weight:650}
.tda-source label,.tda-source small,.tda-source code{display:block;margin:8px 0}
.tda-source textarea,.tda-source input,.tda-source select{box-sizing:border-box;width:100%;padding:7px;background:var(--paper);border:1px solid var(--edge);border-radius:6px;color:inherit;font:inherit}
.tda-source textarea{min-height:64px;resize:vertical}
.tda-batch-editor{border:1px solid var(--edge);border-radius:8px;margin:10px 0;padding:10px}.tda-source select[multiple]{min-height:70px}.tda-source-mode{display:flex;gap:8px}.tda-source-batch{margin-top:10px}.tda-batch-file{border-top:1px solid var(--edge);padding:8px 0}
.tda-source pre{font:12px/1.6 monospace;white-space:pre-wrap;max-height:270px;overflow:auto;user-select:text}
.tda-source .tda-diff-add{background:#2baf7826}.tda-source .tda-diff-remove{background:#d34c4326}
`
