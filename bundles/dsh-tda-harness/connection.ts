import {DesktopAlerts} from './desktop-notifications.ts'
import { createElement as h, useState } from 'react'
import { buildId } from './build.ts'
import type { OrchestrationSnapshot } from './orchestration-domain.ts'

export function Connection({ scope, host, error, writable, data, recovery, refresh }: {
  scope:string;host: string; error: string; writable: boolean; data: OrchestrationSnapshot | null; recovery: boolean; refresh: () => void
}) {
  const [query,search]=useState('')
  const diag=data?.diagnostics
  const p=data?.policy
  const row = (name: string, value: string) => h('div', { className: 'tda-info-row' }, h('span', null, name), h('strong', null, value))
  return h('section', { className: 'tda-health', 'aria-label': '连接诊断' },
    scope&&host===buildId&&!error?h(DesktopAlerts,{key:scope,scope}):null,
    row('界面版本', buildId), row('服务版本', error ? '连接失败' : host || '未提供版本'),
    diag?h('details',{className:'tda-plugins'},
      h('summary',null,'插件与资源 · '+diag.plugins.filter(v=>v.status!=='未装载').length+' / '+diag.plugins.length+' 已装载'),
      row('宿主进程常驻内存',diag.rss+' MiB'),row('进程 CPU · 单核口径',diag.cpu===undefined?'采样中':diag.cpu+'%'),
      row('宿主运行时间',Math.floor(diag.uptime/60)+' 分钟'),
      p?h('p',null,'执行策略 v'+p.revision+' · '+(p.paused?'暂停派发':'最多 '+p.slots+' 项并发')+' · '+(p.source?'文件编辑可用':'仅允许恢复文件')+'。请前往协作 → 编排调整。'):null,
      h('p',null,'装载状态按运行时模块统计。模型连接与文件权限在操作时另行检查。'),
      h('input',{'aria-label':'筛选插件',value:query,placeholder:'按模块名称或状态筛选',onChange:(e:{target:{value:string}})=>search(e.target.value)}),
      ...diag.plugins.filter(item=>(item.name+' '+item.status).includes(query.trim().toLowerCase())).map(item=>h('details',{key:item.name},
        h('summary',null,item.name+' · '+item.status),
        h('p',null,'版本 '+item.version+' · 依赖 '+(item.dependencies.join('、')||'未声明 TDA 依赖'))))):null,
    row('任务库', recovery ? '待核实上次操作' : writable ? '可读写' : '只读'),
    row('模型目录', data?.models?.length ? data.models.length + ' 个模型' : '未发现可用模型'),
    row('子 Agent', data?.parents?.length ? data.parents.length + ' 个父会话' : '暂无可用父会话'),
    row('编排记录', data?.healthy ? data.durable ? '持久保存' : '临时' : '不可用'),
    row('运行中', String(data?.plans.reduce((n, p) => n + (p.runs?.filter(r => r.state === 'running').length ?? 0), 0) ?? 0)),
    error ? h('p', null, '无法连接工作区，请检查 TDA 插件是否启用。') :
      host !== buildId ? h('p', null, '版本未匹配。请在 DSH 插件管理中重新启用 TDA，或退出并重开 DSH。') :
      !data?.models?.length ? h('p', null, '请在 DSH 设置中确认模型配置。') :
      !data.parents?.length ? h('p', null, '打开 DSH 对话后刷新。子 Agent 需要可用的父会话与委派名额。') : null,
    h('button', { type: 'button', className: 'tda-preview', onClick: refresh }, '重新检测'))
}
export const healthStyle = `
.tda-plugins{margin:8px 0}.tda-plugins summary{padding:7px;cursor:pointer;overflow-wrap:anywhere}
.tda-plugins details{border-top:1px solid var(--edge)}.tda-plugins input{padding:8px;border:1px solid var(--edge);background:var(--soft);border-radius:8px;color:inherit;width:100%}
.tda-health{padding:12px 18px;border-top:1px solid var(--edge);background:var(--paper);overflow:auto;max-height:45%;flex-shrink:0}
.tda-health p{font-size:13px;line-height:1.6}
.tda-footer .tda-check-connection{font:inherit;color:inherit;border:0;background:none;cursor:pointer;text-decoration:underline;white-space:nowrap}
.tda-app .tda-tabs{grid-template-columns:repeat(9,minmax(0,1fr))}
@container(max-width:820px){.tda-app .tda-tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));flex:none}.tda-app .tda-tab{height:34px;white-space:nowrap}.tda-app .tda-tab-count{display:none}}
@container(max-width:385px){.tda-app .tda-tab svg,.tda-app .tda-footer>span:last-child{display:none}}
`
