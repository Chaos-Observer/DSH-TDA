import {yuan} from './quota.ts'
import type { NoteEvidence } from './note-evidence.ts'
import { noteEvidenceLines } from './note-evidence.ts'
export type NoteKind = '决定' | '约束' | '待确认' | '经验'
export const noteKinds: NoteKind[] = ['决定','约束','待确认','经验']
export type ProjectNote = NoteEvidence & { id:string; goalId:string; kind:NoteKind; text:string; at:number; resolvedAt?:number; revision?:number; source?:string; supersedes?:string; supersededBy?:string }
export type BriefRow = { id:string; title:string; state:string; reason:string; impact:number; evidence:string[] }
export type Retrospective = {
  frozen: boolean; at: number; revision: number; passed: number; usage: number
  failed: number; cancelled: number; unreported: number; summary: string
  coverage?: {criterion:string;tasks:{id:string;revision:number}[]}[]
  criteria: string[]; risks: string[]
  baseline?: string
  rows: { id:string; before?:string; after?:string; evidence:string[]; state:string }[]
  runs: { id:string; taskId:string; model:string; state:string; total?:number }[]
}
export function reviewLines(r: Retrospective) {
  return [
    (r.frozen?'已冻结':'实时预览')+' · 目标版本 '+r.revision+' · '+new Date(r.at).toISOString(),
    r.summary,
    '已通过 '+r.passed+' · 已报告 '+r.usage+' tokens · 未上报 '+r.unreported+' 次 · 失败 '+r.failed+' 次 · 取消 '+r.cancelled+' 次',
    ...r.criteria.map(c=>'验收标准 · '+c),
    ...(r.coverage??[]).map(c=>'核验 · '+c.criterion+' → '+c.tasks.map(t=>t.id+' v'+t.revision).join('、')),
    ...r.rows.map(t=>t.state+' · '+[t.before,t.after!==t.before?t.after:undefined].filter(Boolean).join(' → ')+' · '+t.id+' · '+(t.evidence.join(' / ')||'暂无证据')),
    ...r.runs.map(x=>x.taskId+' · '+x.model+' · '+x.state+' · '+(x.total===undefined?'用量未上报':x.total+' tokens')+' · '+x.id),
    ...r.risks.map(v=>'遗留 · '+v),
  ]
}
export type HealthReading = {
  state:string; waiting:number; paused:number; delayed:number; days:number
  at:number; attention:string[]
}
export type HealthLog = {days:number;revision:number;history:HealthReading[]}
export type ProjectFunds = {
  limitFen:number;perRunFen:number;remaining:number;spent:number;held:number;running:number;unsettled:number
}
export function fundLines(f:ProjectFunds){
  return ['项目可用 '+yuan(f.remaining)+' / '+yuan(f.limitFen),
    '已登记 '+yuan(f.spent)+' · 运行预留 '+yuan(f.running)+' · 待核账 '+f.unsettled+' 笔 '+yuan(f.held),
    '单次预留 '+yuan(f.perRunFen)+' · 费用按人工登记统计']
}
export type ProjectBrief = {
  funds?:ProjectFunds
  goalId:string; title:string; at:number; criteria:string[]; tasks:BriefRow[]; risks:string[]
  notes:ProjectNote[]; noteHistory?:ProjectNote[]; changes:string[]; suggested:string[]; runs:string[]; delivered:boolean; health?:HealthLog & Omit<HealthReading,'at'> & {summary:string}; batch?:{planId?:string;revision?:number;taskIds:string[];limit:number;reason:string}; retrospective?:Retrospective
}
export function handoff(b:ProjectBrief) {
  const section=(name:string, values:string[]) => ['', '## '+name, ...values.map(v=>'- '+v), ...(values.length?[]:['暂无记录'])]
  return ['# '+b.title, '', b.goalId+' · '+new Date(b.at).toISOString()+' · '+(b.delivered?'已交付':'项目交接'),
    ...(b.retrospective?section('交付复盘',reviewLines(b.retrospective)):[]),
    ...(b.health?section('项目健康',[b.health.state+' · '+b.health.summary+' · 未更新时限 '+b.health.days+' 天',
      ...b.health.history.slice(0,5).map(v=>new Date(v.at).toISOString()+' · '+v.state+' · 等待 '+v.waiting+' · 暂停 '+v.paused+' · 超时 '+v.delayed)]):[]),
    ...(b.funds?section('项目费用',fundLines(b.funds)):[]),
    ...section('验收标准',b.criteria),
    ...section('建议下一步',b.suggested.map(id=>b.tasks.find(t=>t.id===id)).flatMap(t=>t?[t.title+' · '+t.state+' · '+t.reason]:[])),
    ...section('需关注',b.risks),
    ...section('当前项目记录',b.notes.map(n=>new Date(n.at).toISOString()+' · '+n.kind+' · 第 '+(n.revision??1)+' 版'+(n.resolvedAt?'（已解决）':'')+' · '+n.text+' · 来源 '+(n.source??'旧版未记录')+' · '+n.id+noteEvidenceLines(n).map(v=>' · '+v).join(''))),
    ...section('已替代记录',(b.noteHistory??[]).map(n=>new Date(n.at).toISOString()+' · '+n.kind+' · 第 '+(n.revision??1)+' 版 · '+n.text+' · 来源 '+(n.source??'旧版未记录')+' · '+n.id+' → '+(n.supersededBy??'新版本')+noteEvidenceLines(n).map(v=>' · '+v).join(''))),
    ...section('任务与证据',b.tasks.map(t=>t.title+' ('+t.id+') · '+t.state+' · '+t.reason+(t.evidence.length?' · '+t.evidence.join(' / '):''))),
    ...section('最近变更',b.changes), ...section('最近协作',b.runs),''].join('\n')
}
