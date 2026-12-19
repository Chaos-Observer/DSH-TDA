import { createElement as h, useState } from 'react'
import type { Submit } from './workflow.ts'
import { buildId } from './build.ts'
import type { PlanSource } from './overview.ts'

export function Conversation({ submit, pending, open }: { submit: Submit; pending: boolean; open: (s: PlanSource) => void }) {
  const [sessions, setSessions] = useState<{id:string;title:string}[]>()
  const [messages, setMessages] = useState<{role:string;text:string;truncated:boolean}[]>()
  const [sessionId, select] = useState('')
  const [text, edit] = useState('')
  const [notice, warn] = useState('')
  const request = async (action: string, id = sessionId) => {
    warn('')
    try {
      const result = await submit({ action, build: buildId, sessionId: id, ...(action === 'capture-conversation' ? { text } : {}) })
      if (result.sessions) setSessions(result.sessions)
      if (result.messages) setMessages(result.messages)
      if (result.source) open({ ...result.source, text: text.trim() })
    } catch (err) { warn(err instanceof Error ? err.message : '请重新加载对话。') }
  }
  return h('div', { className: 'tda-discussion' },
    h('h3', null, '从 DSH 对话梳理需求'),
    h('p', null, '直接在聊天中说“先和我澄清需求，再把讨论结论保存为 TDA 计划草稿”。草稿会出现在这里。'),
    h('details', null, h('summary', null, '对话中还能做什么？'),
      h('p', null, '“一次问我一个问题，确认目标、范围、验收和限制。”'),
      h('p', null, '“查这个会话的 TDA 项目进度，列出阻塞项和待核对结果。”'),
      h('p', null, '“把第二项待办改为验证离线安装，提交变更。” 在决策页核对后生效。')),
    h('button', { className: 'tda-preview', disabled: pending, onClick: () => void request('list-conversations') }, sessions ? '刷新会话' : '从已有对话选取'),
    sessions ? sessions.length ? h('label', null, '选择在线会话',
      h('select', { value: sessionId, disabled: pending, onChange: (e: {target:{value:string}}) => {
        const id = e.target.value
        select(id); setMessages(undefined); edit('')
        if (id) void request('read-conversation', id)
      } }, h('option', { value: '' }, '请选择对话'), ...sessions.map(s => h('option', { key:s.id,value:s.id }, s.title)))) :
      h('p', null, '请在 DSH 打开要整理的对话，再刷新会话。') : null,
    sessionId ? h('button', { className:'tda-preview',disabled:pending,onClick:()=>void request('read-conversation') }, '更新消息') : null,
    messages ? h('div', null,
      h('p', null, messages.length ? '最近 20 条文字消息，每条最多显示 2400 字。点击加入草稿，再编辑取舍。' : '当前会话暂无文字消息。'),
      h('div', {className:'tda-turns'}, ...messages.map((m,i) => h('button', {key:i,disabled: pending || text.length + m.text.length + (text ? 1 : 0) > 2400,
        onClick: () => edit(text ? text + '\n' + m.text : m.text) }, h('b', null, (m.role === 'user' ? '我' : '助手') + (m.truncated ? ' · 已截取' : '') + ' ＋'), m.text))),
      h('textarea', { 'aria-label':'对话需求草稿',rows:4,value:text,disabled:pending,maxLength:2400,placeholder:'保留最终需求，每行一步。',onChange:(e:{target:{value:string}})=>edit(e.target.value) }),
      h('small',null,text.length + ' / 2400 · 仅保存上方草稿，不调用模型'),
      h('button', { className:'tda-action',disabled:pending || !text.trim(),onClick:()=>void request('capture-conversation') }, '保存到收件箱并编辑')) : null,
    notice ? h('p', { role:'alert' }, notice) : null)
}
export const conversationStyle = `
.tda-discussion{padding:16px;margin:12px;border:1px solid var(--edge);background:var(--paper);border-radius:12px;overflow-wrap:anywhere}
.tda-discussion details{margin:10px 0}.tda-discussion summary{cursor:pointer;font-weight:600}.tda-discussion h3{margin:0;font-size:16px}.tda-discussion p,.tda-discussion small{display:block;line-height:1.6;color:var(--muted);margin:8px 0}
.tda-discussion label{display:block;margin:10px 0}.tda-discussion select,.tda-discussion textarea,.tda-turns button{display:block;border:1px solid var(--edge);background:var(--soft);color:inherit;font:inherit;width:100%;padding:10px;text-align:left;border-radius:8px;margin:6px 0}
.tda-turns{overflow:auto;max-height:34vh}.tda-turns button{cursor:pointer;white-space:pre-wrap;overflow-wrap:anywhere}.tda-turns b{display:block;margin-bottom:4px;color:#239780}
`
