export type TaskChange = {
  operation?:'pause'|'resume'|'dependencies'|'goal';goalRevision?:number;criteria?:string[];oldCriteria?:string[];dependencies?:string[];prior?:string[]
  id: string; sessionId: string; goalId: string; objective: string; taskId: string
  revision: number; subject: string; before: string; reason: string; createdAt: number
  state: 'pending' | 'accepted' | 'declined'
}
export type ChangeView = TaskChange & { blocked: string; affected: string[] }
export type ProjectNotify = 'important' | 'all' | 'off'
export type ProjectLink = { goalId: string; sessionId: string; draftId: string; manual?: boolean; notify?:ProjectNotify }

export type ProjectNotice = {
  id: string; goalId: string; objective: string; title: string; at: number
  kind: '变更待决策' | '提议待决策' | '协作失败' | '结果待核对' | '任务待验收' | '问题待确认' | '长期未更新' | '委托需处理' | '项目已交付'
  taskId?: string; runId?: string
}

export type Schedule={revision:number;group:string;milestone:string;start:string;due:string;pinned:boolean}
export function validSchedule(row:Schedule){
  const date=(day:string)=>day===''||typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day
  return !!row&&Number.isSafeInteger(row.revision)&&row.revision>=0&&typeof row.pinned==='boolean'&&
    [row.group,row.milestone].every(v=>typeof v==='string'&&v.length<=80&&!/[\x00-\x1f]/.test(v))&&
    date(row.start)&&date(row.due)&&(!row.start||!row.due||row.start<=row.due)
}
