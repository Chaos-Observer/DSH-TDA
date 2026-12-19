import {useExecution} from './execution-options.ts'
import {adapters} from './capabilities.ts'
import {ProjectOutput,Receipt} from './project-output.ts'
import {formats} from './deliverables.ts'
import {buildId} from './build.ts'
import { createElement as h, useState, useEffect, useRef } from 'react'
import { quota, outputChoices, maxOutput, projectBalance, yuan } from './quota.ts'
import type { NativeParent, ModelRoute, PreparedPlanView, ProjectBudget } from './orchestration-domain.ts'

export function TextWork({ policy,plan, ledger, plans, runFocus, models, parents, disabled, send, batch }: {
  policy:import('./orchestration-domain.ts').DispatchPolicy|undefined
  ledger:ProjectBudget|undefined;plans:PreparedPlanView[]
  runFocus: string; batch: boolean; plan: PreparedPlanView; parents: NativeParent[]; models: readonly ModelRoute[]; disabled: boolean; send: (body: Record<string, unknown>) => Promise<void>
}) {
  const target = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!runFocus || !target.current) return
    target.current.focus({ preventScroll: true })
    target.current.scrollIntoView({ block: 'center' })
  }, [runFocus])
  const [outputLimit, limit] = useState(plan.review?.outputLimit??maxOutput)
  const budget = quota(plan)
  const [choice, choose] = useState(plan.review?JSON.stringify({provider:plan.review.provider,model:plan.review.model}):'')
  const [parentId, pick] = useState(plan.review?.parentId??'')
  const [marked, mark] = useState<string[]>([])
  const parent = parents.find(p => p.id === parentId)
  const occupied=plans.flatMap(p=>p.runs??[]).filter(r=>r.state==='running').length
  const stop=policy&&(policy.paused?'已暂停新派发':policy.budgetRequired&&!ledger?'请先设置项目预算':!(parentId?policy.native:policy.direct)?'执行通道已关闭':occupied>=policy.slots?'并发名额已满':'')
  const available = !stop&&(!parentId || !!parent && parent.running < parent.limit)
  const slots=policy?.slots??2
  const room=(size:number)=>available&&occupied+size<=slots&&(!parent||parent.limit-parent.running>=size)
  const [size,resize]=useState(plan.review?.items.length??2)
  useEffect(()=>{if(size>slots){resize(2);mark([])}},[size,slots])
  const pair=room(size)
  const route = models.find(m => JSON.stringify(m) === choice)
  const money=ledger?projectBalance(plans,ledger).remaining:Infinity
  const hold=ledger?.perRunFen??0
  const ref = { budgetRevision:ledger?.revision??0,planId: plan.id, revision: plan.revision }
  const runs = plan.runs ?? []
  const auto=plan.delegation
  const options=useExecution(plan,models)
  const sinks=plan.steps.filter(s=>!plan.steps.some(t=>t.blockedBy.includes(s.taskId)))
  const [bindings,bind]=useState<Record<number,string>>({})
  const owners=(plan.criteria??[]).map((_,i)=>bindings[i]??sinks[i%sinks.length]?.taskId??'')
  const count=plan.steps.filter(s=>s.format!=='receipt').length
  const control=(mode:string)=>send({...ref,build:buildId,action:'delegate-plan',mode,version:auto?.revision})
  const steps=plan.steps.length
  if(auto)return h('section',{className:'tda-text-work','aria-label':'自主执行记录'},
    h('div',{className:'tda-health-summary'},
      h('strong',null,({active:'自主执行中',paused:'委托已暂停',blocked:'需要处理',done:'已自动交付',stopped:'委托已终止'})[auto.state]+' · '+auto.approved.length+' / '+steps+' 项已复核'),
      h('progress',{style:{display:'block',width:'100%',height:8,accentColor:'#0f766e',margin:'8px 0'},max:steps,value:auto.approved.length,'aria-label':'复核进度'}),
      h('p',{role:'status'},policy?.paused&&auto.state==='active'?'工作区已暂停新派发':auto.message),
      h('small',null,count?auto.provider+' / '+auto.model+' · '+runs.length+' / '+count*4+' 次调用 · 剩余输出额度 '+budget.available:'本机处理 · 未调用模型'),
      auto.reviewer?h('small',null,'复核 · '+auto.reviewer.provider+' / '+auto.reviewer.model):null,
      auto.deadline&&auto.state==='active'?h('small',null,'截止 '+new Date(auto.deadline).toLocaleString()):null,
      auto.connection?h('p',{style:{overflowWrap:'anywhere'}},auto.connection.root+(auto.connection.archive||auto.connection.bindings.some(b=>b.kind==='exchange')?'/TDA-'+auto.connection.id:'')):null,
      auto.replan?.length?h('details',null,h('summary',null,'重新规划 · '+auto.replan.length+' 次'),
        ...auto.replan.map((entry,i)=>h('p',{key:i},new Date(entry.at).toLocaleTimeString()+' · '+entry.reason+' · '+plan.steps.filter(s=>entry.affected.includes(s.taskId)).map(s=>s.subject).join('、')))):null,
      auto.state==='done'||auto.state==='stopped'?null:h('div',{className:'tda-controls'},
        auto.state==='active'?h('button',{disabled,onClick:()=>void control('pause')},'暂停后续步骤'):
        auto.state==='blocked'&&auto.message.startsWith('等待外部回执')?null:h('button',{disabled:disabled||policy?.paused,onClick:()=>void control('resume')},auto.deadline&&auto.deadline<=Date.now()?'按当前预算延长 24 小时':'按当前预算继续'),
        h('button',{disabled,onClick:()=>void control('stop')},'终止委托'))),
    ...plan.steps.map(step=>{
      const list=runs.filter(r=>r.taskId===step.taskId),last=list.at(-1)
      const item=auto.approved.find(i=>i.taskId===step.taskId)
      const receipt=step.format==='receipt'
      const adapter=auto.connection?.bindings.find(b=>b.taskId===step.taskId)
      const ready=step.blockedBy.every(id=>auto.approved.some(i=>i.taskId===id))
      const label=item?receipt?adapter?'已自动核验':'已登记':'已复核':receipt&&ready&&auto.state!=='stopped'?adapter?'等待核验':'等待回执':last?.state==='running'?last.phase==='check'?'复核中':'起草中':
        auto.state==='stopped'?'已停止':last?'已有记录':'等待调度'
      return h('details',{key:step.taskId,open:receipt&&ready&&!item&&auto.state!=='stopped'||list.some(r=>r.id===runFocus)||!!item&&item===auto.approved.at(-1)&&auto.state==='done'},
        h('summary',null,label+' · '+step.subject),
        h('small',null,formats[step.format??'document']+' · '+((plan.criteria??[]).filter((_,i)=>auto.owners?.[i]===step.taskId).join('、')||step.subject)),
        adapter?h('p',null,adapters[adapter.kind]+' · '+(adapter.path||'result-'+(plan.steps.indexOf(step)+1)+'.json')):
        receipt&&ready&&!item&&auto.state!=='stopped'?h(Receipt,{disabled,downstream:plan.steps.some(t=>t.blockedBy.includes(step.taskId)),
          submit:value=>void send({...ref,...value,action:'delegate-plan',mode:'receipt',version:auto.revision,confirmed:true,taskId:step.taskId,build:buildId})}):null,
        item?h(ProjectOutput,{id:step.taskId,kind:step.format??'document',text:item.receipt?
          item.receipt.source+' · '+item.receipt.note:list.find(r=>r.id===item.runId)!.output!}):null,
        ...(item?.receipt?[]:item?.quotes??[]).map((q,i)=>h('p',{key:i},'依据 '+(i+1)+' · '+q)),
        ...list.map(r=>h('details',{key:r.id},h('summary',null,(r.phase==='check'?'复核':'起草')+' · '+new Date(r.started).toLocaleTimeString()+' · '+(r.usage?r.usage.total+' tokens':'用量未上报')),h('pre',null,r.output??r.reason??label))))
    }))
  if (count&&!models.length && !runs.length && !plan.review) return null
  const measured = runs.filter(r => r.usage)
  const runningCount = runs.filter(r => r.state === 'running').length
  const candidates = (plan.inputs ?? []).filter(i => !runs.some(r => r.taskId === i.taskId && ['running','ready'].includes(r.state)))
  const chosen = candidates.filter(i => marked.includes(i.hash))
  const review=plan.review
  const changes=review && (size!==review.items.length || review.model!==route?.model || review.provider!==route?.provider ||
    review.outputLimit!==outputLimit || (review.parentId??'')!==parentId)
  const calculate=(manual:boolean)=>send({...ref,...route,action:'review-batch',build:buildId,
    previous:review?.id,outputLimit,count:size,...(parentId?{parentId}:{}),...(manual?{items:chosen.map(i=>i.hash)}:{})})
  const subject = (id: string) => plan.steps.find(s => s.taskId === id)?.subject ?? id
  return h('section', { className: 'tda-text-work' },
    stop?h('p',{role:'status'},stop):null,
    runs.length ? h('div', { className: 'tda-run-stats' },
      h('strong', null, runningCount + ' 项运行中'),
      h('span', null, runs.filter(r => r.state === 'ready' && plan.inputs?.some(i => i.hash === r.inputHash)).length + ' 项待核对'),
      h('span', null, measured.length ? measured.reduce((sum, r) => sum + r.usage!.total, 0).toLocaleString() + ' tokens' : '暂无用量'),
      measured.length !== runs.length ? h('small', null, '仅统计已上报的 ' + measured.length + ' / ' + runs.length + ' 次调用') : null) : null,
    h('div', { className: 'tda-quota' },
      ledger?h('p',null,'项目可用 '+yuan(money)+' · 每项预留 '+yuan(hold)+(money<hold?' · 请先核账或调整预算':'')):null,
      h('strong', null, '剩余输出额度 ' + budget.available + ' / ' + budget.limit),
      h('meter', { 'aria-label': '可用输出额度', min: 0, max: budget.limit, value: budget.available }),
      h('small', null, '已上报输出 ' + budget.used + ' · 运行预留 ' + budget.reserved + ' · 未上报暂扣 ' + budget.unknown),
      plan.inputs?.length && models.length ? h('label', null, '单项输出上限',
        h('select', { value: outputLimit, onChange: (e: { target: { value: string } }) => limit(Number(e.target.value)) },
          ...outputChoices.map(n => h('option', { key: n, value: n }, n + ' tokens')))) : null,
      h('small', null, '仅限本准备单的输出。输入与缓存另计。'),
      plan.inputs?.length && budget.available < outputLimit ? h('p', { role: 'alert' },
        budget.available >= 256 ? '剩余额度不足，请降低单项上限。' : '可用额度不足。等待运行结束或从已有任务创建新准备单。') : null),
    plan.status === 'prepared' && !!models.length && (parents.length || parentId) ? h('label', null, '执行方式',
      h('select', { value: parentId, onChange: (e: { target: { value: string } }) => pick(e.target.value) },
        h('option', { value: '' }, '直接生成文字'),
        parentId && !parent ? h('option', { disabled: true, value: parentId }, '父会话已离线') : null,
        ...parents.map(p => h('option', { key: p.id, value: p.id, disabled: p.running >= p.limit },
          '子 Agent · ' + p.id + ' · ' + p.running + '/' + p.limit))),
      parentId ? h('small', null, '在父会话下创建独立子会话，沿用 DSH 系统提示和工作目录。禁用工具，不触发父会话回复。') : null) : null,
    plan.status === 'prepared' && !!models.length ? h('label', null, '文字协作模型', h('select', {
      value: route ? choice : '', onChange: (e: { target: { value: string } }) => choose(e.target.value),
    }, h('option', { value: '' }, '选择 DSH 模型'), ...models.map(m =>
      h('option', { key: JSON.stringify(m), value: JSON.stringify(m) }, m.provider + ' / ' + m.model)))) : null,
    plan.status==='prepared'&&!plan.stale&&!runs.length&&!plan.review?h('details',{className:'tda-health-summary'},
      h('summary',null,'自主执行与交付 · 通用项目'),
      h('p',null,'委托全部 '+steps+' 项。每项成果单独复核，按依赖推进。全部通过后自动交付。'),
      ...plan.steps.map((s,i)=>h('div',{key:s.taskId,style:{display:'flex',gap:6,alignItems:'baseline',margin:'5px 0'}},
        h('small',{style:{borderRadius:5,padding:'2px 6px',background:'#229c891c',whiteSpace:'nowrap'}},(i+1)+' · '+formats[s.format??'document']),s.subject)),
      h('strong',null,'每条标准由哪项成果证明？'),
      ...(plan.criteria??[]).map((c,i)=>h('label',{key:c},c,h('select',{'aria-label':'标准 '+(i+1)+' 对应成果',value:owners[i],
        onChange:(e:{target:{value:string}})=>bind({...bindings,[i]:e.target.value})},
        ...plan.steps.map((s,j)=>h('option',{key:s.taskId,value:s.taskId},(j+1)+' · '+s.subject))))),
      options.panel,
      count?h('p',null,'发送目标、标准、任务描述、前置成果（含回执）、原稿和复核意见。每项最多 4 次调用，每次最多 '+outputLimit+' 输出 tokens。输入另计，可能产生费用。'):h('p',null,'在本机核验或接收回执，不调用模型。'),
      h('small',null,'关闭面板后继续，需保持 DSH 运行。暂停只阻止后续步骤。'),
      plan.delegationIssue?h('p',{role:'status'},plan.delegationIssue):!count?null:!route?h('p',null,'先选择文字协作模型'):h('p',null,route.provider+' / '+route.model+' · '+(parentId?'子 Agent':'直接生成')+' · 最多 '+count*4+' 次调用'),
      budget.available<count*2*outputLimit?h('p',null,'请调低单项输出上限以留出复核额度'):null,
      h('button',{className:'tda-action',disabled:disabled||options.bad||!!plan.delegationIssue||!!count&&(!available||!route)||budget.available<count*2*outputLimit||money<hold*count*2,
        onClick:()=>void send({...ref,...route,action:'delegate-plan',mode:'start',owners,...options.control,build:buildId,fingerprint:plan.fingerprint,
          confirmed:true,outputLimit,...(parentId?{parentId}:{})})},'委托整个计划并自动交付')):null,
    batch&&slots>2&&candidates.length>=2?h('label',null,'本批并行项数',h('select',{value:size,onChange:(e:{target:{value:string}})=>{resize(Number(e.target.value));mark([])}},
      ...Array.from({length:slots-1},(_,i)=>h('option',{key:i,value:i+2},(i+2)+' 项')))):null,
    batch && route && candidates.length >= 2 ? h('details', { key: JSON.stringify([choice, parentId, candidates.map(c => c.hash)]) },
      h('summary', null, size===2?'批量协作 · 选择两项并行执行':'批量协作 · 选择 '+size+' 项并行执行'),
      ...candidates.map(i => h('label', { key: i.hash }, h('input', { type: 'checkbox', checked: chosen.includes(i),
        disabled: disabled || (!chosen.includes(i) && chosen.length >= size),
        onChange: () => mark(chosen.includes(i) ? chosen.filter(c => c !== i).map(c => c.hash) : [...chosen.map(c => c.hash), i.hash]) }), subject(i.taskId))),
      ...chosen.map(i => h('pre', { key: i.taskId }, i.system + '\n' + i.prompt)),
      h('p', null, '向 ' + route.provider + ' / ' + route.model + ' 分别提交 '+size+' 次请求，每项最多输出 ' + outputLimit + ' tokens，可能产生费用。'),
      budget.available < outputLimit * size ? h('p', { role: 'alert' }, '并行需要 ' + outputLimit * size + ' 个输出额度，当前不足。') : null,
      h('button',{disabled:disabled||!pair||chosen.length!==size||money<size*hold||budget.available<outputLimit*size,
        onClick:()=>void calculate(true)},size===2?'核对所选两项':'核对所选 '+size+' 项')) : null,
    batch && plan.status==='prepared' && (review||candidates.length>=2)?h('section',{'aria-label':'并行建议',className:'tda-health-summary'},
      h('strong',null,review?'已保存的并行建议':'并行建议'),
      h('small',null,'自动选择优先考虑影响后续任务较多的任务。保存建议不占名额。'),
      h('button',{disabled:disabled||!route||money<size*hold||budget.available<outputLimit*size||!pair,
        onClick:()=>void calculate(false)},review?'重新计算建议':'计算并行建议'),
      !review && budget.available<outputLimit*size?h('p',null,'请降低单项输出上限后计算。'):null,
      review?h('div',null,
        h('small',null,new Date(review.at).toLocaleString()+' · '+review.provider+' / '+review.model+
          ' · '+(review.parentId??'直接生成')+' · 每项 '+review.outputLimit+' tokens'),
        ...review.items.map(item=>{
          const input=plan.inputs?.find(i=>i.taskId===item.taskId && i.hash===item.hash)
          return h('div',{key:item.taskId},h('strong',null,subject(item.taskId)+' · 影响 '+item.impact+' 项'),
            input?h('pre',null,input.system+'\\n'+input.prompt):h('p',null,'此项输入失效'))
        }),
        ...(plan.conflicts??[]).map(issue=>h('p',{role:'alert',key:issue},issue)),
        changes?h('p',{role:'alert'},'执行设置已改变，请重新计算。'):null,
        h('p',null,'确认后提交 '+review.items.length+' 次模型请求，可能产生费用。'+(ledger?'合计预留 '+yuan(hold*review.items.length):'')),
        h('button',{className:'tda-action',disabled:disabled||money<size*hold||!!changes||!!plan.conflicts?.length||!route||!pair,
          onClick:()=>void send({...ref,...route,build:buildId,outputLimit,...(parentId?{parentId}:{}),
            action:'start-batch',reviewId:review.id,confirmed:true,items:review.items.map(({taskId,hash})=>({taskId,hash}))})},
          review.items.length===2?(review.parentId?'确认并行启动两个子 Agent':'确认并行生成两项'):'确认并行启动 '+review.items.length+' 项'+(review.parentId?'子 Agent':'文字协作'))):null):null,
    ...plan.steps.map(step => {
      const input = plan.inputs?.find(v => v.taskId === step.taskId)
      const history = runs.filter(r => r.taskId === step.taskId).reverse()
      const last=history[0]
      const retry=last&&input&&['failed','cancelled'].includes(last.state)&&last.inputHash===input.hash?last:undefined
      const running = history.some(r => r.state === 'running')
      const cmd = { ...ref, taskId: step.taskId, inputHash: input?.hash }
      return h('section', { key: step.taskId },
        h('strong', null, step.subject), h('small', null, step.role === 'lead' ? '汇总审查' : '分析起草'),
        ...history.map(run => h('div', { key: run.id,
          ...(run.id === runFocus ? { ref: target, tabIndex: -1, className: 'tda-run-focus' } : {}) },
          run.id === runFocus ? h('strong', null, step.subject + ' · ' + run.id.slice(0, 8)) : null,
          h('p', null, run.provider + ' / ' + run.model + ' · ' + new Date(run.started).toLocaleString()),
          h('b', { role: 'status' }, ({ running: '生成中', ready: input?.hash === run.inputHash ? '待核对' : '历史版本', cancelled: '已停止', adopted: '已采纳', failed: '生成失败' })[run.state]),
          run.retryOf?h('small',null,'单项重试 · 原运行 '+run.retryOf.slice(0,8)):null,
          run.batchId ? h('small', null, '批次 · ' + run.batchId.slice(0, 8)) : null,
          run.childId ? h('small', null, '子会话 · ' + run.childId) : null,
          h('small', null, run.ended || run.state === 'running' ? '耗时 ' + (Math.max(0, (run.ended ?? Date.now()) - run.started) / 1000).toFixed(1) + ' 秒' : '耗时未知',
            run.usage ? ' · 输入 ' + run.usage.input + ' · 缓存 ' + run.usage.cached + ' · 输出 ' + run.usage.output : ''),
          run.reason ? h('p', null, run.reason) : null,
          run.state === 'running' ? h('button', { disabled, className: 'tda-preview', onClick: () => void send({ ...ref, runId: run.id, action: 'cancel-text' }) }, '停止生成') : null,
          run.output ? h('details', { open: run.state === 'ready' || run.id === runFocus }, h('summary', null, '查看结果'), h('pre', null, run.output),
            run.state === 'ready' && input?.hash === run.inputHash ? h('button', { disabled: disabled || running, className: 'tda-action',
              onClick: () => void send({ ...cmd, action: 'adopt-text', runId: run.id }) }, '采纳并提交验收')
              : run.state === 'ready' ? h('p', null, '任务已变化，保留原结果供查阅。') : null) : null)),
        retry&&!route?h('small',null,'选择模型和执行方式后，可单独重试此任务。'):null,
        !running && input && route ? h('details', { key: JSON.stringify([input.hash, choice, parentId]) }, h('summary', null, retry?'核对单项重试 · '+step.subject:'核对发送内容'),
          h('pre', null, input.system + '\n' + input.prompt),
          h('p', null, '将以上内容发送给 ' + route.provider + ' / ' + route.model + '，可能产生费用。每次最多输出 ' + outputLimit + ' tokens。'),
          h('button', { disabled: disabled || money<hold || !available || budget.available < outputLimit, className: 'tda-action', onClick: () => void send({ ...cmd, ...route, outputLimit,...(retry?{retryOf:retry.id}:{}),
            ...(parentId ? { action: 'start-native', parentId } : { action: 'start-text' }), confirmed: true }) },
            !available ? stop||'父会话不可用' : retry?'确认单独重试':parentId ? '确认启动子 Agent' : '确认调用并生成')) : !input && !history.length ? h('p', null, '需满足前置、版本及工作状态条件。') : null)
    }))
}
