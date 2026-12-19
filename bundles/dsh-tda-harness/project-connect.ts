import { createElement as h, useState } from 'react'
import type { ProjectLink } from './project-domain.ts'
import type { Objective, Submit } from './workflow.ts'
import { buildId } from './build.ts'

export function ProjectConnect({ goal, links, submit, pending }: {
  goal: Objective; links: ProjectLink[]; submit: Submit; pending: boolean
}) {
  const [sessions, load] = useState<{ id:string; title:string }[]>()
  const [id, choose] = useState('')
  const [message, report] = useState('')
  const run = async (action:string, sessionId = id, binding?:string, notify?:string) => {
    report('')
    try {
      const r = await submit({ action, sessionId, goalId:goal.goalId, revision:goal.revision, build:buildId, binding, ...(notify?{notify}: {}) })
      if (r.sessions) load(r.sessions)
      else { choose(''); report(action === 'connect-project' ? '已关联，可在该对话查询项目进度。' : action === 'set-project-notify' ? '消息偏好已保存。' : '已解除此会话的手动关联。') }
    } catch (err) { report(err instanceof Error ? err.message : '请刷新后重试。') }
  }
  const choices = sessions?.filter(s => !links.some(l => l.sessionId === s.id))
  return h('details', { className:'tda-connect' },
    h('summary',null, '关联 DSH 对话 · ' + links.length),
    h('p',null,'关联后，该对话可查询此目标的任务、项目简报、工作记录和验收证据，并提交变更申请。解除关联会退回该会话待处理的变更。重要事项包含决策、失败与验收。全部事项还包含待确认问题。提醒显示在任务全景，关联对话可查询。'),
    ...links.map(l => h('div',{key:l.draftId}, h('code',null,(l.manual ? '已关联 · ' : '来源 · ') + l.sessionId),
      h('label',{className:'tda-link-preference'},'提醒',h('select',{value:l.notify??'important','aria-label':'关联消息偏好',disabled:pending,onChange:(e:{target:{value:string}})=>void run('set-project-notify',l.sessionId,l.draftId,e.target.value)},h('option',{value:'important'},'重要事项'),h('option',{value:'all'},'全部事项'),h('option',{value:'off'},'关闭提醒'))),
      l.manual ? h('button',{className:'tda-preview',disabled:pending,onClick:()=>void run('disconnect-project',l.sessionId,l.draftId)},'解除关联') : null)),
    h('div', {className:'tda-controls'},
      h('button',{disabled:pending,onClick:()=>void run('list-conversations')},sessions ? '刷新会话' : '选择在线对话'),
      choices?.length ? h('select',{'aria-label':'关联到会话',value:id,onChange:(e:{target:{value:string}})=>choose(e.target.value)},
        h('option',{value:''},'请选择对话'),...choices.map(s=>h('option',{key:s.id,value:s.id},s.title))) : null,
      choices?.length ? h('button',{className:'tda-action',disabled:pending || !choices.some(s=>s.id===id),onClick:()=>void run('connect-project')},'关联此对话') : null),
    choices && !choices.length ? h('small',null,'暂无其他在线会话。可先在 DSH 中打开对话。') : null,
    h('small',{role:'status'},message))
}
