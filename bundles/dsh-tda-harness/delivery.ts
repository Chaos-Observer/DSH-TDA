import { hasAcceptanceEvidence as passed } from './overview-domain.ts'
import { createElement as h, useState } from 'react'
import type { ManualTask, Objective, Submit } from './workflow.ts'

export function Delivery({ scope,goal, tasks, writable, pending, submit, inspect }: {
  scope:string;goal: Objective; tasks: readonly ManualTask[]; writable: boolean; pending: boolean; submit: Submit; inspect: (id: string) => void
}) {
  const [checked, check] = useState(false)
  const [copied, copy] = useState('')
  const items = tasks.filter(t => t.goalId === goal.goalId && t.proposalStatus !== 'rejected')
  const count = items.filter(passed).length
  const ready = count > 0 && count === items.length
  const delivered = goal.outcome === 'success'
  const slot='tda.coverage.1.'+scope+'.'+goal.goalId
  const [links,updateLinks]=useState<Record<number,string[]>>(()=>{
    try{
      const data=JSON.parse(localStorage.getItem(slot)??'null')
      if(scope&&goal.manifest&&data?.manifest===goal.manifest&&data.revision===goal.revision&&
         Object.values(data.links).every(v=>Array.isArray(v)&&v.every(item=>typeof item==='string')))return data.links
    }catch{}
    return {}
  })
  const setLinks=(value:Record<number,string[]>)=>{
    updateLinks(value)
    if(scope&&goal.manifest)try{localStorage.setItem(slot,JSON.stringify({manifest:goal.manifest,revision:goal.revision,links:value}))}catch{}
  }
  const coverage=goal.coverage??(goal.criteria??[]).map((criterion,i)=>({criterion,
    tasks:items.filter(t=>passed(t)&&(links[i]??(!delivered&&items.length===1?[t.id]:[])).includes(t.id)).map(t=>({id:t.id,revision:t.revision!}))}))
  const covered=coverage.every(row=>row.tasks.length)
  const report = ['# ' + goal.objective, delivered ? '已交付' : '验收进度 ' + count + '/' + items.length,
    ...coverage.map(row=>'- 验收标准 · '+row.criterion+' → '+(row.tasks.map(t=>t.id+' v'+t.revision).join('、')||'未关联')), '',
    ...items.flatMap(t => ['- [' + (passed(t) ? 'x' : ' ') + '] ' + (t.subject ?? t.id) + ' (' + t.id + ')',
      ...(t.evidence ?? []).map(x => '  - ' + x)])].join('\n')
  return h('details', { className: 'tda-delivery', open: ready || delivered },
    h('summary', null, delivered ? '已交付' : ready ? '待确认交付' : '交付清单', h('span', null, count + ' / ' + items.length + ' 项有验收证据')),
    ...coverage.map(({criterion,tasks:refs},i)=>h('section',{key:i,className:'tda-trace'},
      h('strong',null,'标准 '+(i+1)+' · '+criterion),
      delivered&&!goal.coverage?h('p',null,'历史交付未记录逐条对应关系'):null,
      ...refs.map(ref=>{
        const item=items.find(t=>t.id===ref.id)
        return h('p',{key:ref.id},(item?.subject??ref.id)+' · v'+ref.revision+' · '+
          (item&&item.revision===ref.revision?item.evidence.join(' / '):'现有版本不符，请查看交付复盘'))
      }),
      ready&&!delivered&&items.length>1?h('details', {open:!refs.length}, h('summary',null,refs.length?'调整证据范围':'请选择对应任务证据'),
        ...items.map(t=>h('label',{key:t.id,style:{display:'block',padding:'6px 0'}},h('input',{type:'checkbox',checked:refs.some(r=>r.id===t.id),
          onChange:()=>{check(false);setLinks({...links,[i]:refs.some(r=>r.id===t.id)?refs.filter(r=>r.id!==t.id).map(r=>r.id):[...refs.map(r=>r.id),t.id]})}}),
          t.subject??t.id,' · ',t.evidence.join(' / ')))):null)),
    ...items.map(t => h('button', { className: 'tda-check-row', key: t.id, onClick: () => inspect(t.id) },
      h('span', null, passed(t) ? '✓' : '○'), h('span', null, t.subject ?? t.id, h('small', null,
        t.evidence?.join(' · ') || (t.phase === 'complete' ? '缺少成功记录或证据' : '尚未验收'))))),
    ready && goal.phase === 'active' && writable && goal.manifest ? h('label', null,
      h('input', { type: 'checkbox', checked, disabled:!covered, onChange: () => check(!checked) }), ' 已核对全部结果，交付后目标将关闭') : null,
    h('div', { className: 'tda-controls' },
      ready && goal.phase === 'active' && writable && goal.manifest ? h('button', { className: 'tda-action', disabled: !checked || !covered || pending,
        onClick: () => void submit({ action: 'deliver', coverage, goalId: goal.goalId, revision: goal.revision, manifest: goal.manifest }).catch(() => {}) }, '确认交付') : null,
      h('button', { onClick: async () => { try { await navigator.clipboard.writeText(report); copy('已复制') } catch { copy('manual') } } }, '复制清单'),
      copied === 'manual' ? h('textarea', { 'aria-label': '交付清单文本', readOnly: true, value: report, rows: 6 }) : h('small', { role: 'status' }, copied)))
}
