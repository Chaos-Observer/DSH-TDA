import { createElement as h, useState } from 'react'
import { buildId } from './build.ts'
import type { FileReview } from './file-review.ts'
import type { Artifact } from './artifact-domain.ts'
import type { Submit } from './workflow.ts'

export function FilePanel({ item, submit, pending, onChange }: { onChange: () => void; item: Artifact; submit: Submit; pending: boolean }) {
  const [file, setFile] = useState<FileReview>()
  const [message, show] = useState('')
  const [copied, copy] = useState(false)
  const act = async (action: 'preview-file' | 'publish-file' | 'withdraw-file') => {
    if (pending) return
    show(''); copy(false)
    try {
      const res = await submit({ action, build: buildId, taskId: item.task.id, goalId: item.goal.goalId,
        revision: item.task.revision, artifactId: item.id,
        ...(action === 'preview-file' ? {} : { confirmed: true, token: file?.token }) })
      onChange()
      if (res.file) setFile(res.file)
      else if (file && res.receipt) {
        if (res.receipt.archived) setFile({ ...file, state: 'withdrawn', archived: res.receipt.archived })
        else {
          setFile(undefined)
          const checked = await submit({ action: 'preview-file', build: buildId, taskId: item.task.id,
            goalId: item.goal.goalId, revision: item.task.revision, artifactId: item.id })
          setFile(checked.file)
        }
      }
    } catch (err) {
      onChange()
      setFile(undefined)
      show(err instanceof Error ? err.message : '请重新预览文件状态。')
    }
  }
  return h('div', { className: 'tda-file' },
    h('div', { className: 'tda-controls' },
      h('button', { disabled: pending, onClick: () => void act('preview-file') }, file ? '重新预览' : '预览工作区文件'),
      file ? h('button', { disabled: pending, onClick: () => { setFile(undefined); copy(false) } }, '收起预览') : null),
    message ? h('p', { role: 'alert' }, message) : null,
    file ? h('section', { 'aria-label': '文件交付' },
      h('strong', { role: 'status' }, ({
        new: '新增 Markdown 文件', saved: '已写入并核对内容', conflict: '同名文件已变化或缺少写入记录，已保留原文件',
        withdrawn: '已撤回，副本保存在以下位置',
      })[file.state]),
      h('code', null, file.archived ?? file.path),
      file.state === 'new' ? h('div', {className:'tda-file-diff','aria-label':'逐行差异'},
        h('strong',null,'逐行差异'),
        ...(file.diff??[]).map((line,i)=>h('div',{key:i,className:'tda-diff-'+line.kind},
          h('span',{'aria-hidden':true},line.kind==='add'?'+':line.kind==='remove'?'-':' '),line.text)),
        file.truncated ? h('p',null,'仅显示前 400 行，展开下方内容可核对全文。') : null,
        h('details',null,h('summary',null,'查看完整内容'),h('pre',{'aria-label':'写入预览'},file.content))) : null,
      file.state === 'saved' ? h('p', null, '撤回会将此文件改名保留。内容发生变化时会停止撤回。') : null,
      h('div', { className: 'tda-controls' },
        file.state === 'new' ? h('button', { className: 'tda-action', disabled: pending, onClick: () => void act('publish-file') }, '确认写入工作区') : null,
        file.state === 'saved' ? h('button', { disabled: pending, onClick: () => void act('withdraw-file') }, '撤回并保留副本') : null,
        h('button', { onClick: async () => {
          try { await navigator.clipboard.writeText(file.archived ?? file.path); copy(true) }
          catch { show('请选中上方路径手动复制。') }
        } }, copied ? '已复制路径' : '复制路径'))) : null)
}
