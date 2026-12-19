import { createElement as h, useState, useRef,useEffect, type ReactNode } from 'react'
import type { ManualTask, Objective } from './task-types.ts'
export type { ManualTask, Objective } from './task-types.ts'
export const endpoint = 'http://127.0.0.1:7392/desktop'
export type Submit = (body: Record<string, unknown>) => Promise<{ roots?:import('./source-domain.ts').SourceRoot[];change?:import('./source-domain.ts').SourceView; batch?:import('./source-domain.ts').SourceBatchView;brief?: import('./brief-domain.ts').ProjectBrief; plan?: import('./overview.ts').PlanSource['plan']; sessions?: {id:string;title:string}[]; messages?: {role:string;text:string;truncated:boolean}[]; file?: import('./file-review.ts').FileReview; receipt?: import('./file-review.ts').FileReceipt; taskId?: string; goalId: string; planId?: string; text?: string; source?: Omit<import('./overview.ts').PlanSource,'plan'|'text'> }>
type Change = { target: { value: string } }

export function useSubmit(key: string, refresh: () => void, scope = '') {
  const [pending, wait] = useState(false)
  const [message, report] = useState('')
  const inFlight = useRef(false)
  const last = useRef<{ raw: string; id: string } | null>(null)
  const submit: Submit = async body => {
    const raw = JSON.stringify(body)
    if (!key || inFlight.current) throw new Error('操作暂不可用')
    inFlight.current = true
    if (last.current?.raw !== raw) last.current = { raw, id: Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('') }
    wait(true)
    report('')
    try {
      const res = await fetch(endpoint, { method: 'POST', signal: AbortSignal.timeout(['source-preview','source-batch-preview','source-batch-apply','source-batch-recover','source-batch-restore'].includes(String(body.action))?60000:8000),
        headers: { 'Content-Type': 'application/json', 'X-TDA-Desktop': key },
        body: JSON.stringify({ ...(scope ? { scope } : {}), requestId: last.current.id, ...body }) })
      const result = await res.json()
      last.current = null
      if (!res.ok) {
        report(result.error ?? '无法完成操作，请刷新。')
        throw new Error(result.error ?? '无法完成操作，请刷新。')
      }
      return result
    } catch (reason) {
      if (last.current) report('尚未收到确认，请先检查最新状态。重试相同操作会复用本次请求。')
      throw reason
    } finally {
      inFlight.current = false
      wait(false)
      refresh()
    }
  }
  return { submit, pending, message, report }
}

type EntryProps = {
  scope:string
  goals: readonly Objective[]
  tasks: readonly ManualTask[]
  initialGoal: string
  submit: Submit
  pending: boolean
  cancel: () => void
  complete: (id: string) => void
}

export function Composer({ scope,goals, tasks, initialGoal, submit, pending, cancel, complete }: EntryProps): ReactNode {
  const active = goals.filter(g => g.phase === 'active')
  const slot='tda.compose.1.'+scope+'.'+initialGoal
  const [prior]=useState<Record<string,string>>(()=>{
    try{
      const data=JSON.parse(localStorage.getItem(slot)??'null')
      if(data&&Object.values(data).every(v=>typeof v==='string')&&(!data.goalId||active.some(g=>g.goalId===data.goalId)))return data
    }catch{}
    return {}
  })
  const [goalId, selectGoal] = useState(prior.goalId??initialGoal)
  const [objective, name] = useState(prior.objective??'')
  const [criteria, specify] = useState(prior.criteria??'')
  const [subject, title] = useState(prior.subject??'')
  const [predecessor, depend] = useState(prior.predecessor??'')
  const [saved, created] = useState(prior.saved??'')
  const [storing,stored]=useState(true)
  const completed=useRef(false)
  const forget=()=>{completed.current=true;try{localStorage.removeItem(slot)}catch{}}
  useEffect(()=>{
    if(!scope||completed.current)return
    try{
      if(subject||objective||criteria||saved)localStorage.setItem(slot,JSON.stringify({goalId,objective,criteria,subject,predecessor,saved}))
      else localStorage.removeItem(slot)
      stored(true)
    }catch{stored(false)}
  },[slot,goalId,objective,criteria,subject,predecessor,saved])
  const save = async () => {
    let id = goalId
    if (!id) {
      const goal = await submit({ action: 'goal', objective: objective.trim(), criteria: criteria.trim() })
      id = goal.goalId
      selectGoal(id)
      created(id)
    }
    const task = await submit({ action: 'create', goalId: id, subject: subject.trim(), predecessor })
    forget();complete(task.taskId!)
  }
  const input = (label: string, value: string, edit: (v: string) => void, hint: string, maxLength = 120) =>
    h('label', null, label, h('input', { value, placeholder: hint, maxLength, onChange: (e: Change) => edit(e.target.value) }))
  return h('form', { className: 'tda-compose', onSubmit: (e: { preventDefault(): void }) => {
    e.preventDefault()
    if (!pending && subject.trim() && (goalId || objective.trim())) void save().catch(() => {})
  } },
    h('fieldset', { disabled: pending },
      h('legend', null, goals.length ? '新建任务' : '建立第一个目标'),
      h('p', null, '先写下希望交付的结果，再确定下一步。创建后由你手动推进。'),
      !storing?h('p',{role:'alert'},'本机暂时无法保留输入。'):subject||objective?h('small',null,'已保留本机输入，取消将丢弃草稿。'):null,
      active.length || saved ? h('label', null, '所属目标', h('select', { value: goalId, onChange: (e: Change) => { selectGoal(e.target.value); depend('') } },
        h('option', { value: '' }, '＋ 新建目标'),
        saved && !active.some(g => g.goalId === saved) ? h('option', { value: saved }, objective) : null,
        ...active.map(g => h('option', { key: g.goalId, value: g.goalId }, g.objective)))) : null,
      !goalId ? h('div', { className: 'tda-fields' },
        input('目标', objective, name, '例如，完成桌面端发布'),
        input('验收标准（选填）', criteria, specify, '例如，安装和升级测试全部通过', 240)) : null,
      saved && goalId === saved ? h('p', null, '目标已保存，可继续添加任务。') : null,
      input('任务名称', subject, title, '例如，验证安装包'),
      tasks.length ? h('label', null, '前置任务（选填）', h('select', { value: predecessor, onChange: (e: Change) => depend(e.target.value) },
        h('option', { value: '' }, '无需等待'),
        ...tasks.filter(t => t.goalId === goalId && t.phase !== 'complete' && !t.proposalPending).map(t =>
          h('option', { key: t.id, value: t.id }, (t.subject ?? t.id) + ' · ' + (goals.find(g => g.goalId === t.goalId)?.objective ?? t.goalId))))) : null,
      h('div', { className: 'tda-controls' },
        h('button', { type: 'submit', className: 'tda-action', disabled: !subject.trim() || (!goalId && !objective.trim()) }, pending ? '保存中…' : goalId ? '创建任务' : '创建目标和任务'),
        h('button', { type: 'button', onClick: ()=>{forget();cancel()} }, '取消'))))
}

export function Controls({ scope,downstream,task, waiting, submit, pending, legacy }: {
  scope?:string;downstream?:number;task: ManualTask; waiting: boolean; submit: Submit; pending: boolean; legacy?: boolean
}): ReactNode {
  const slot=scope?'tda.record.1.'+scope+'.'+task.goalId+'.'+task.id+'.'+task.revision:''
  const [draft]=useState(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(slot)??'null')
      if(slot&&saved&&['progress','block','finish','rework'].includes(saved.form)&&typeof saved.note==='string')return saved
    }catch{}
    return {form:'',note:''}
  })
  const [form,setForm]=useState<string>(draft.form)
  const [note,write]=useState<string>(draft.note)
  const forget=()=>{if(slot)try{localStorage.removeItem(slot)}catch{}}
  useEffect(()=>{
    if(!slot)return
    if(!form||!note){forget();return}
    try{localStorage.setItem(slot,JSON.stringify({form,note}))}catch{}
  },[form,note,slot])
  if (!legacy && task.proposalPending && task.revision !== undefined && task.phase === 'active') {
    const decide = (approve: boolean) => void submit({ action: 'decide-task', taskId: task.id, revision: task.revision,
      approve, note: note.trim() }).catch(() => {})
    return h('div', { className: 'tda-fields' },
      h('p', null, '批准后加入执行队列，仍需手动开始。'),
      h('div', { className: 'tda-controls' }, form === 'reject'
        ? h('label', null, '退回原因', h('input', { autoFocus: true, maxLength: 240, value: note, onChange: (e: Change) => write(e.target.value) }))
        : h('button', { className: 'tda-action', disabled: pending, onClick: () => decide(true) }, '批准任务'),
        h('button', { disabled: pending || (form === 'reject' && !note.trim()), onClick: () => form === 'reject' ? decide(false) : setForm('reject') },
          form === 'reject' ? '确认退回' : '退回提议'),
        form ? h('button', { onClick: () => setForm('') }, '取消') : null))
  }
  if (!task.manual || task.phase === 'complete') return null
  const send = (action: string) => {
    void submit({ action, taskId: task.id, revision: task.revision, note: note.trim() }).then(() => {
      forget();setForm(''); write('')
    }).catch(() => {})
  }
  const btn = (label: string, click: () => void, primary = false, disabled = false) =>
    h('button', { type: 'button', className: primary ? 'tda-action' : '', disabled: pending || disabled, onClick: click }, label)
  const rework=form==='rework'
  const finish = form === 'finish'
  const progress = form === 'progress'
  if (form) return h('div', { className: 'tda-fields' },
    rework?h('p',null,'仅退回当前任务。保留现有记录，'+(downstream??0)+' 项直接后续仍需等待。不会自动调用模型。'):null,
    h('label', null, rework?'退回原因与复验要求':finish ? '验收记录' : progress ? '工作记录' : '阻塞原因',
      h('textarea', { autoFocus: true, rows: progress ? 6 : 3, maxLength: finish ? 160 : progress ? 4000 : 240, value: note, placeholder: rework?'说明要改哪里，怎样复验':finish ? '填写验证结果或证据位置' : progress ? '写下进度、结论或交接说明' : '还需要什么才能继续？', onChange: (e: Change) => write(e.target.value) })),
    h('div', { className: 'tda-controls' },
      btn(rework?'确认定向返工':finish ? '确认验收并完成' : progress ? '保存记录' : '标记阻塞', () => send(form), true, !note.trim()),
      btn('取消', () => { setForm(''); write('') })))
  if (task.phase !== 'active') return h('div', { className: 'tda-controls' }, btn(task.phase === 'blocked' ? '解除阻塞' : '恢复任务', () => send('resume'), true))
  return h('div', null,
    waiting ? h('p', null, '前置任务通过验收后才能开始。') : null,
    h('div', { className: 'tda-controls' },
      task.stage === 'planning' ? btn('本人开始跟进', () => send('start'), true, waiting) : null,
      task.stage === 'executing' ? btn('提交验收', () => send('review'), true, waiting) : null,
      task.stage === 'verifying' ? btn('记录验收', () => setForm('finish'), true, waiting) : null,
      task.stage === 'verifying' ? btn('退回执行', () => setForm('rework')) : null,
      !legacy && task.stage === 'executing' ? btn('记录进度', () => { write(task.progress ?? ''); setForm('progress') }) : null,
      btn('暂停', () => send('pause')), btn('遇到阻塞', () => setForm('block'))))
}
