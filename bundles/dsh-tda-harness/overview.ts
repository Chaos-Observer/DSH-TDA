import {smartPlan} from './capabilities.ts'
import {formats,type Format} from './deliverables.ts'
import { Workbench } from './workbench.ts'
import { deskStyle } from './desk-style.ts'
import { createElement as h, useRef, useState, type ReactNode } from 'react'
import type { DisplayTaskItem as Task } from '../../plugins/tda-display/src/domain.ts'
import { emptyDraft, outline, planLayers, publish, removeStep, validatePlan, type Draft } from './plan.ts'
import { PlanFlow, flowStyle } from './plan-flow.ts'
import { AgentPreview, agentStyle } from './agent-preview.ts'
import type { Objective, Submit } from './workflow.ts'

type Change = { target: { value: string } }
const fresh = () => emptyDraft(Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join(''))
type DiscussionPlan=Pick<Draft,'title'|'criteria'|'steps'|'facts'|'questions'|'assumptions'>
export type PlanSource = { id: string; text: string; sessionId: string; revision?:number;before?:DiscussionPlan;plan?: DiscussionPlan | undefined }
function read(key: string, seed?: PlanSource, execution: 'manual' | 'agents' = 'manual') {
  try {
    const data = JSON.parse(localStorage.getItem(key) || 'null')
    if (data && typeof data.text === 'string' && Array.isArray(data.steps) &&
        data.steps.every((t: Draft['steps'][number]) => t && typeof t.name === 'string' && Array.isArray(t.after)) &&
        Array.isArray(data.created) && data.created.every((id: unknown) => typeof id === 'string') &&
        typeof data.title === 'string' && typeof data.planId === 'string' && typeof data.criteria === 'string' &&
        typeof data.goalId === 'string' && (data.execution === undefined || data.execution === 'manual' || data.execution === 'agents')) return data as Draft
  } catch { /* storage may be unavailable */ }
  return { ...fresh(), text: seed?.text ?? '', execution, ...seed?.plan }
}

export function PlanEditor({ scope, submit, done, writable, close, source, previewKey, initialExecution }: {
  initialExecution: 'manual' | 'agents'; source?: PlanSource | undefined; previewKey: string; scope: string; submit: Submit; done: (goalId: string, first: string, agents: boolean) => void; writable: boolean; close: () => void
}): ReactNode {
  const storage = 'tda.plan.1.' + scope + (source ? '.inbox.' + source.id + (source.revision?'.v'+source.revision:'') : '')
  const [d, update] = useState<Draft>(() => read(storage, source, initialExecution))
  const inputs = useRef<Array<HTMLInputElement | null>>([])
  const locate = (i: number) => {
    const input = inputs.current[i]
    if (!input) return
    input.closest('article')?.scrollIntoView({ block: 'nearest' })
    if (!input.disabled) input.focus({ preventScroll: true })
  }
  const [trial, setTrial] = useState(false)
  const busy = useRef(false)
  const [working, wait] = useState(false)
  const [problem, warn] = useState('')
  const [saved, persist] = useState(true)
  const save = (value: Draft) => {
    update(value)
    if (trial) return
    try {
      if (!value.text.trim() && !value.steps.length && !value.goalId) localStorage.removeItem(storage)
      else localStorage.setItem(storage, JSON.stringify(value))
      persist(true)
    }
    catch { persist(false) }
  }
  const patch = (changes: Partial<Draft>) => { warn(''); save({ ...d, ...changes }) }
  const edit = (i: number, changes: Partial<Draft['steps'][number]>) =>
    patch({ steps: d.steps.map((step, j) => i === j ? { ...step, ...changes } : step) })
  const confirm = async () => {
    if (busy.current || !writable || trial) return
    busy.current = true
    wait(true)
    try {
      const result = await publish(d, submit, save, source)
      if (source) await submit({ action: 'link-inbox', goalId: result.goalId, draftId: source.id, requestId: result.planId + '-link' })
      try { localStorage.removeItem(storage) } catch { /* no persistent draft */ }
      done(result.goalId, result.created[0]!, result.execution === 'agents')
    } catch (e) {
      warn(e instanceof Error && e.message ? e.message : '已保留进度，请检查最新状态后继续。')
    } finally { busy.current = false; wait(false) }
  }
  const planned = !!d.steps.length
  const criteria=d.criteria.trim()?d.criteria.trim().split(/\r?\n/).map(x=>x.trim()):[]
  const error = planned ? validatePlan(d.steps)||(criteria.length>12||criteria.some(x=>!x||x.length>240)||new Set(criteria).size!==criteria.length?'标准不能重复或留空，每行 1 至 240 字，最多 12 条。':'') : ''
  const old=source?.before
  const gap=d.questions?.length??0
  const templates:{title:string;criteria:string;steps:string[];kinds?:Format[];sequence?:boolean}[]=[
    {title:'活动筹备',criteria:'流程表包含时间与环节\n清单列明责任和完成条件',steps:['拟定活动流程表','编制会前行动清单'],kinds:['table','checklist']},
    {title:'产品设计',criteria:'描述用户场景和交互流程\n包含正常和异常路径的验收清单',steps:['设计核心体验方案','整理验收场景'],kinds:['document','checklist']},
    {title:'数据整理',criteria:'列出数据指标定义\n提供可复用的字段定义对象',steps:['编制指标字典表','设计数据结构示例'],kinds:['table','json']},
    {title:'现场执行',criteria:'复盘包含实际反馈与改进措施',steps:['制定准备清单','记录现场执行结果','根据现场反馈复盘'],kinds:['checklist','receipt','document'],sequence:true},
    {title:'发布与回归',criteria:'新装验证通过\n升级验证通过',steps:['核对新装','核对升级','汇总发布风险'],kinds:['receipt','receipt','document']},
    {title:'方案调研',criteria:'结论有来源\n风险与限制已说明',steps:['搜集可选方案','整理约束与风险','对比方案并给出建议'],kinds:['receipt','table','document']},
    {title:'功能开发',criteria:'功能符合需求\n回归测试通过',steps:['实现功能','编写测试','集成验证并审查差异'],kinds:['receipt','receipt','receipt']}
  ]
  const layers = planLayers(d.steps)
  return h('section', { className: planned ? 'tda-plan tda-planned' : 'tda-plan' },
    h('div', { className: 'tda-home-line' }, h('h2', null, trial ? '试排并行计划' : planned ? '核对执行计划' : '想交付什么？'),
      h('button', { type: 'button', className: 'tda-preview', onClick: close, disabled: working }, '返回概览')),
    h('p', null, trial ? '试着调整前置依赖，再预览分工。试排不写入任务库，退出后不保留。' : d.goalId ? '目标已建立 · 已保存 ' + d.created.length + ' / ' + d.steps.length + ' 步。继续时仅补建剩余步骤。'
      : planned ? '取消前置勾选可让步骤独立开始。确认前选择跟进方式，任务与编排准备会分别保存。'
      : '写下需求，用换行、分号或“然后”分隔步骤。可先编辑，再确认建立。'),
    source ? h('p', null, '来源会话 · ' + source.sessionId + ' · 需求 ' + source.id + '。建好计划后自动移出收件箱，原文保留。') : null,
    old?h('details',{className:'tda-order',open:true},h('summary',null,'第 '+((source?.revision??0)+1)+' 版 · 对照上版'),
      h('p',null,'上版目标 · '+old.title),h('p',null,'上版验收 · '+old.criteria),
      ...old.steps.map((step,i)=>h('p',{key:i},(JSON.stringify(step)===JSON.stringify(d.steps[i])?'保留':'已调整')+' · '+step.name))):null,
    ...(['facts','assumptions','questions'] as const).map(key=>d[key]?.length?h('section',{key,className:'tda-order'},
      h('strong',null,({facts:'已确认需求',assumptions:'暂定假设',questions:'待确认 · 请回到对话补充答案后修订草稿'})[key]),
      ...d[key]!.map((v,i)=>h('p',{key:i},v))):null),
    !source&&!planned&&!d.text?h('div',{className:'tda-options'},'从模板开始',...templates.map(t=>h('button',{key:t.title,type:'button',className:'tda-preview',onClick:()=>patch({title:t.title,criteria:t.criteria,execution:'agents',text:t.steps.join('\n'),steps:t.steps.map((name,i)=>({name,format:t.kinds?.[i]??'document',after:t.sequence&&i?[i-1]:i===2?[0,1]:[]}))})},t.title))):null,
    !writable && !trial ? h('p', { role: 'status' }, '暂时无法提交，可继续编辑本机草稿。连接恢复后再确认。') : null,
    h('fieldset', { disabled: working },
      !planned ? h('textarea', { rows: 5, value: d.text, 'aria-label': '需求描述', maxLength: 2400,
        placeholder: '例如，构建安装包；准备测试样本；验证安装与升级', onChange: (e: Change) => patch({ text: e.target.value }) })
        : h('div', { className: 'tda-plan-grid' },
          h('div', null,
          h('label', null, '目标名称', h('input', { value: d.title, maxLength: 120, disabled: !!d.goalId, onChange: (e: Change) => patch({ title: e.target.value }) })),
          h('label', null, '验收标准（选填）', h('textarea', { rows:3, value: d.criteria, maxLength: 2891, disabled: !!d.goalId, placeholder: '每行一条，最多 12 条，每条不超过 240 字', onChange: (e: Change) => patch({ criteria: e.target.value }) })),
          h('fieldset', { className: 'tda-execution', disabled: !!d.goalId },
            h('legend', null, '跟进方式'),
            ...(['manual', 'agents'] as const).map(mode => h('label', { key: mode },
              h('input', { type: 'radio', name: 'tda-execution', value: mode, checked: (d.execution ?? 'manual') === mode,
                onChange: () => patch({ execution: mode }) }),
              h('span', null, mode === 'manual' ? '本人跟进' : 'Agent 协作准备',
                h('small', null, mode === 'manual' ? '建立任务后，由你手动推进和验收。' : '保存角色分工与任务版本。当前仅准备，不派发。'))))),
          d.execution === 'agents' ? h('p', { className: 'tda-mode-note' }, '编排准备单会在任务建立后保存。执行器、预算及写入范围未确认前无法启动。') : null),
          layers.length ? h('section', { className: 'tda-order', 'aria-label': '执行顺序预览' },
            h('strong', null, '执行顺序预览'),
            h('p', { 'aria-live': 'polite' }, '共 ' + d.steps.length + ' 步 · ' + layers[0]!.length + ' 步无前置依赖 · ' + (d.execution === 'agents' ? '协作准备' : '本人跟进')),
            h(PlanFlow, { layers, steps: d.steps, locate }),
            h('small', null, trial ? '点击节点定位步骤。每步只等待已勾选的前置任务通过。' : '点击节点定位步骤。确认后写入 TDA 共享任务库，不会启动 Agent。'),
            h(AgentPreview, { scope, previewKey, trial, steps: d.steps, key: JSON.stringify([scope, previewKey, d.steps]) })) : null,
          h('div', null,
          ...d.steps.map((step, i) => {
            const locked = i < d.created.length
            const linked = d.steps.some(t => t.after.includes(i))
            return h('article', { key: i },
              h('div', { className: 'tda-home-line' }, h('b', null, String(i + 1).padStart(2, '0')),
                h('input', { ref: (el: HTMLInputElement | null) => { inputs.current[i] = el }, value: step.name, 'aria-label': '步骤 ' + (i+1), maxLength: 120, disabled: locked, onChange: (e: Change) => edit(i, { name: e.target.value }) }),
                locked ? '已保存' : h('button', { className: 'tda-preview', disabled: linked || d.steps.length === 1, title: linked ? '请先取消后续步骤的关联' : '删除步骤', onClick: () => patch({ steps: removeStep(d.steps, i) }) }, '移除')),
              d.execution === 'agents' ? h('label', { className: 'tda-role-choice' }, '协作角色',
                h('select', { value: step.role ?? (step.after.length > 1 ? 'lead' : 'sidekick'), disabled: !!d.goalId,
                  onChange: (e: Change) => edit(i, { role: e.target.value as 'sidekick' | 'lead' }) },
                  h('option', { value: 'sidekick' }, 'Sidekick · 只读收集证据'),
                  h('option', { value: 'lead' }, 'Lead · 汇总审查'))) : null,
              d.execution==='agents'?h('label',{className:'tda-role-choice'},'交付物',
                h('select',{'aria-label':'第 '+(i+1)+' 步交付物',value:step.format??'document',disabled:!!d.goalId,
                  onChange:(e:Change)=>edit(i,{format:e.target.value as Format})},
                  ...Object.entries(formats).map(([v,name])=>h('option',{key:v,value:v},name)))):null,
              i > 0 ? h('div', { className: 'tda-options' }, '等待',
                ...d.steps.slice(0, i).map((parent,j) => h('label', { key: j, title: parent.name },
                  h('input', { type: 'checkbox', 'aria-label': '第 ' + (i + 1) + ' 步等待第 ' + (j + 1) + ' 步 ' + parent.name, disabled: locked, checked: step.after.includes(j),
                    onChange: () => edit(i, { after: step.after.includes(j) ? step.after.filter(n => n !== j) : [...step.after, j].sort((a,b) => a-b) }) }),
                  '第 ' + (j+1) + ' 步')), step.after.length ? null : '可独立开始') : null)
          }),
          h('button', { className: 'tda-preview', disabled: d.steps.length >= 20, onClick: () => patch({ steps: [...d.steps, { name: '', after: [] }] }) }, '＋ 添加步骤'))),
      (problem || error) ? h('p', { role: 'alert' }, problem || error) : null,
      h('div', { className: 'tda-controls' },
        trial ? h('button', { type: 'button', className: 'tda-action', onClick: () => {
          setTrial(false); update(fresh()); warn('')
        } }, '退出试排，填写需求') : planned ? h('button', { className: 'tda-action', disabled: !!gap || !!error || !d.title.trim() || !writable, onClick: confirm },
          working ? '保存中…' : d.goalId ? '继续保存剩余内容' : d.execution === 'agents'
            ? '建立 ' + d.steps.length + ' 项任务与编排准备单' : '确认建立 ' + d.steps.length + ' 项任务')
        : h('button', { className: 'tda-action', disabled: !d.text.trim(), onClick: () => {
          const steps = outline(d.text)
          if (!steps.length || steps.length > 20) { warn('请输入 1 至 20 项有效步骤。'); return }
          patch({ title: d.text.replace(/\s+/g,' ').trim().slice(0,120), steps })
        } }, '整理为计划'),
        !planned&&d.text.trim()?h('button',{className:'tda-preview',type:'button',onClick:()=>{
          const result=smartPlan(d.text)
          if(!result.steps.length||result.steps.length>20){warn('请整理为 1 至 20 项需求');return}
          patch(result)
        }},'按目标拆分并匹配交付方式'):null,
        !source && !planned && !d.text && !d.goalId ? h('button', { type: 'button', onClick: () => {
          setTrial(true)
          warn('')
          update({ ...fresh(), title: '核对新版安装体验', criteria: '安装与升级均有可复核的记录',
            steps: [{ name: '核对全新安装记录', after: [] }, { name: '核对升级记录', after: [] },
              { name: '汇总两项结果', after: [0, 1] }] })
        } }, '试排并行示例') : null,
        planned && !trial && !d.goalId ? h('button', { onClick: () => patch({ steps: [] }) }, '返回原文') : null,
        h('small', null, trial ? '仅供试排 · 不保存' : !saved ? '本地保存失败，请勿关闭。' : d.text.trim() ? '草稿已保存在本机' : '本地整理 · 不调用模型'))))
}

export function Overview({ memory,recent,tasks, goals, inspect, open, plan, demo, sample, scope, collaboration, discussion, drafts, decisions, locate }: {
  memory:import('./overview-domain.ts').DeskMemory;recent:ReactNode
  decisions: string[]; locate: (task:Task,kind:import('./overview-domain.ts').Category)=>void
  discussion?: () => void; drafts?: number
  collaboration: (taskId: string) => string
  tasks: readonly Task[]; goals: readonly Objective[]; inspect: (task: Task) => void
  open: (id: string) => void; plan: () => void; demo: boolean; sample: () => void; scope: string
}) {
  const chat = discussion && !demo ? h('button', { className: !goals.length&&!tasks.length?'tda-action':'tda-preview', onClick: discussion },
    drafts ? '核对对话草稿 · ' + drafts : '从对话梳理需求') : null
  let draft = false
  try { draft = !!scope && !!localStorage.getItem('tda.plan.1.' + scope) } catch {}
  if (!goals.length && !tasks.length && !demo) return h('div', { className: 'tda-home tda-first' },
    h('section', null,
      h('svg', { viewBox: '0 0 300 104', width: '100%', 'aria-hidden': true },
        h('path', { d: 'M42 52H68C92 52 87 22 110 22H176C208 22 195 52 234 52H262M68 52C92 52 87 82 110 82H176C208 82 195 52 234 52', stroke: '#70ac9f', strokeWidth: 2, fill: 'none' }),
        ...[[42,52],[144,22],[144,82],[260,52]].map(([x,y],i) => h('g',{ key:i, transform:'translate('+x+' '+y+')' },
          h('rect',{ x:-34,y:-17,width:68,height:34,rx:10,fill:i===0?'#17695b':'var(--paper)',stroke:'#70ac9f'}),
          h('text',{textAnchor:'middle',y:5,fill:i===0?'white':'currentColor',fontSize:12},['目标','调研','验证','交付'][i])))),
      h('h2', null, draft ? '继续整理你的计划' : '今天想交付什么？'),
      h('p', null, draft?'接着核对任务分工和验收标准。':'在对话里说清目标，先核对草稿，再开始执行。'),
      draft?null:chat,
      scope ? h('button', { className: draft?'tda-action':'tda-preview', onClick: plan }, draft ? '继续草稿' : '＋ 新建计划') : null,
      draft?chat:null,
      h('button', { className: 'tda-preview', onClick: sample }, '体验多任务示例 →')),
    h('p', null, '在 DSH 中聊清需求后，说“把讨论结论保存为 TDA 计划草稿”。'))
  return h(Workbench, { memory,recent,goals, tasks, demo, sample, collaboration, inspect, open, chat, decisions, locate,
    action: !demo && scope ? h('button', { type: 'button', className: 'tda-action', onClick: plan }, draft ? '继续草稿' : '＋ 新建计划') : null })
}

export const homeStyle = flowStyle + agentStyle + deskStyle + `
.tda-app .tda-tabs{grid-template-columns:repeat(8,minmax(0,1fr))}
.tda-app .tda-first{max-width:640px;margin:clamp(8px,6cqw,60px) auto;text-align:center}
.tda-first section{padding:clamp(18px,4cqw,42px);background:var(--paper);border-radius:18px;border:1px solid var(--edge);margin-bottom:15px}
.tda-first svg{max-width:330px;margin-bottom:20px}.tda-first section p{margin:10px 0 20px}.tda-first .tda-preview{margin:6px}
.tda-home .tda-metrics>div:nth-child(2) strong{color:#4681cc}.tda-home .tda-metrics>div:nth-child(3) strong{color:#9271ca}.tda-home .tda-metrics>div:nth-child(4) strong{color:#299378}.tda-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:18px 0;background:var(--paper);border:1px solid var(--edge);padding:14px 0;border-radius:13px;text-align:center}
.tda-metrics div+div{border-left:1px solid var(--edge)}.tda-metrics strong{font:600 22px/1.3 system-ui;display:block;font-variant-numeric:tabular-nums}
.tda-stripe{display:flex;gap:3px;margin:10px 0 6px}.tda-stripe i{height:6px;border-radius:3px;flex:1}
.tda-delivery{background:var(--paper);border:1px solid var(--edge);padding:12px 16px;border-radius:12px;overflow-wrap:anywhere}
.tda-delivery summary{cursor:pointer;font-weight:600}.tda-delivery summary span{color:var(--muted);margin-left:12px;font-size:12px;font-weight:400}
.tda-check-row{display:flex;align-items:baseline;gap:10px;width:100%;padding:10px 0;text-align:left;border:0;border-top:1px solid var(--edge);background:none;color:inherit;cursor:pointer}
.tda-check-row small{display:block;color:var(--muted);margin-top:4px}.tda-check-row:hover{background:var(--soft)}
.tda-fields textarea,.tda-delivery textarea{resize:vertical;width:100%;font:inherit;padding:10px;border:1px solid var(--edge);border-radius:8px;background:var(--paper);color:inherit}
.tda-record{white-space:pre-wrap;font:inherit;line-height:1.65}
.tda-app .tda-task-card.is-selected,.tda-app .tda-task-card:hover{background:color-mix(in srgb,#349c8c 12%,var(--paper))}
@container(max-width:710px){.tda-app .tda-tabs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));flex:none}.tda-app .tda-tab{height:34px;white-space:nowrap}.tda-app .tda-tab svg{display:inline}}
@container(max-width:330px){.tda-app .tda-tab svg{display:none}.tda-app .tda-header{padding:8px}.tda-brand-icon{display:none}}
.tda-plan .tda-execution{margin:18px 0 0;padding:0;border:0}
.tda-execution legend{font-size:13px;font-weight:600;margin-bottom:8px}
.tda-plan .tda-execution label{display:flex;align-items:flex-start;gap:8px;background:var(--paper);border:1px solid var(--edge);border-radius:10px;padding:12px;margin:6px 0;cursor:pointer}
.tda-execution label:has(input:checked){border-color:#278171;background:color-mix(in srgb,#30ae90 5%,var(--paper))}
.tda-execution input{margin-top:4px;accent-color:#278171}
.tda-execution small{display:block;color:var(--muted);font-size:12px;font-weight:400;margin-top:3px}
.tda-plan .tda-role-choice{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--muted)}
.tda-role-choice select{font:inherit;padding:7px;border:1px solid var(--edge);border-radius:7px;color:inherit;background:var(--paper);min-width:0;max-width:100%}
.tda-home,.tda-plan{max-width:1120px;margin:auto;padding:clamp(14px,3cqw,34px)}
.tda-plan{max-width:740px}.tda-plan fieldset{margin:0;border:0;padding:0;min-width:0}
.tda-plan h2,.tda-home h2{font-size:21px;line-height:1.4;margin:0}
.tda-plan p,.tda-home p,.tda-home small{color:var(--muted);font-size:13px;margin:6px 0;line-height:1.65}
.tda-home-grid{display:grid;grid-template-columns:1.3fr 1fr;gap:18px;margin:22px 0;align-items:start}
.tda-home-grid section,.tda-plan article{min-width:0;padding:18px;border:1px solid var(--edge);border-radius:14px;background:var(--paper)}
.tda-home h3{margin:0 0 15px;font-size:15px}
.tda-home-line,.tda-options{display:flex;align-items:center;gap:10px;justify-content:space-between;flex-wrap:wrap}
.tda-home-line button{flex:none}
.tda-home-item{border:0;background:none;border-top:1px solid var(--edge);color:inherit;width:100%;text-align:left;display:block;cursor:pointer;padding:16px 4px;overflow-wrap:anywhere}
.tda-home-item:hover{background:var(--soft)}.tda-home-item strong{display:block;margin:6px 0;font-size:15px}
.tda-home-item progress{width:100%;accent-color:#188572;height:7px;display:block;margin:10px 0}
.tda-order{border:1px solid var(--edge);border-radius:12px;padding:14px;background:var(--soft);margin:18px 0}
.tda-order small{color:var(--muted);font-size:12px;line-height:1.6}
.tda-plan label{display:block;margin:12px 0;font-weight:500}
.tda-plan input:not([type=checkbox]):not([type=radio]),.tda-plan textarea{font:inherit;padding:10px;border-radius:8px;border:1px solid var(--edge);background:var(--paper);color:inherit;display:block;width:100%;margin-top:6px;min-width:0}
.tda-plan textarea{resize:vertical}.tda-plan article{margin:12px 0}.tda-plan article input:not([type=checkbox]):not([type=radio]){flex:1;margin:0}
.tda-options{justify-content:flex-start;color:var(--muted);margin-top:12px;font-size:13px}
.tda-options label{display:flex;align-items:center;gap:4px;margin:0;cursor:pointer}
.tda-options input{accent-color:#188572}.tda-plan [role=alert]{color:#b54632}
@container (max-width:740px){.tda-home-grid{grid-template-columns:1fr}}
`
