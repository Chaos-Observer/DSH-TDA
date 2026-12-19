import { createElement as h, useState } from 'react'
import { buildId } from './build.ts'
import type { Submit } from './workflow.ts'
import type { ChangeView } from './project-domain.ts'

export function ChangeReview({ entry, submit, disabled, inspect }: {
  entry: ChangeView; submit: Submit; disabled: boolean; inspect: () => void
}) {
  const [error, warn] = useState('')
  const decide = async (approve: boolean) => {
    warn('')
    try {
      await submit({ action: 'decide-change', changeId: entry.id, taskId: entry.taskId,
        build: buildId, revision: entry.revision, approve })
    } catch (err) { warn(err instanceof Error ? err.message : '请刷新变更状态。') }
  }
  return h('article', { className: 'tda-change' },
    h('small', null, entry.objective + ' · ' + new Date(entry.createdAt).toLocaleString()),
    h('h3', null,entry.operation?({goal:'修订目标与验收标准',pause:'暂停任务',resume:'恢复任务',dependencies:'调整前置关系'})[entry.operation]:'修改待办任务'),
    h('div', { className: 'tda-change-pair' },
      h('div', null, h('small', null, '当前内容'), h('p', null, entry.operation==='goal'?entry.objective:entry.before),...(entry.oldCriteria??entry.prior??[]).map((text,i)=>h('p',{key:i},text))),
      h('div', null, h('small', null, '拟改为'), h('p', null, entry.subject),...(entry.criteria??entry.dependencies??[]).map((text,i)=>h('p',{key:i},text)),entry.operation==='dependencies'&&!entry.dependencies?.length?'移除全部前置':null)),
    h('p', null, '修改原因 · ' + entry.reason),
    h('p', null, entry.affected.length ? '涉及任务 · ' + entry.affected.join('、') : '没有直接依赖此任务的后续步骤'),
    h('small', null, entry.operation?'修改后请重新核对受影响的编排准备单。':'保留原依赖。修改后，该步骤需要重新准备才能再次协作。'),
    h('small', null, '来源会话 · ' + entry.sessionId),
    error || entry.blocked ? h('p', { role: 'alert' }, error || entry.blocked) : null,
    h('div', { className: 'tda-controls' },
      h('button', { className: 'tda-action', disabled: disabled || !!entry.blocked, onClick: () => void decide(true) }, '应用变更'),
      h('button', { disabled, onClick: () => void decide(false) }, '保留原任务'),
      h('button', { onClick: inspect }, '查看依赖')))
}

export const changeStyle = `
.tda-change{max-width:820px;padding:18px;border:1px solid var(--edge);border-radius:14px;background:var(--paper);overflow-wrap:anywhere}
.tda-change small{display:block;line-height:1.7;color:var(--muted)}
.tda-change h3{margin:8px 0 12px}.tda-change p{line-height:1.6;margin:8px 0}
.tda-change-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:10px}
.tda-change-pair>div{padding:12px;border-radius:8px;background:var(--soft)}
.tda-change-pair>div:last-child{border-left:3px solid #239780;background:color-mix(in srgb,#239780 10%,var(--paper))}
.tda-change [role=alert]{color:#be5734}
`
