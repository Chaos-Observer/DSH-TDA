import type { TdaRuntime } from './runtime.ts'
import { asGoalId } from '@tda/kernel'
import { DesktopInputError } from './desktop-input.ts'
import type { Retrospective } from '../../../bundles/dsh-tda-harness/brief-domain.ts'

export function acceptance(runtime:TdaRuntime,body:Record<string,unknown>):NonNullable<Retrospective['coverage']> {
  const goalId=asGoalId(String(body.goalId))
  const goal=runtime.goalTree.service.get(goalId)
  if(!goal)throw new DesktopInputError('请重新选择目标。')
  const tasks=runtime.taskPool.service.list({goalId}).filter(t=>t.deletedAt===undefined && t.proposal?.status!=='rejected')
  const criteria=goal.completionCriteria
  const links=body.coverage
  // Old clients only knew about task evidence. A single criterion covers the complete manifest.
  const rows=links===undefined&&criteria.length<=1
    ? criteria.map(criterion=>({criterion,tasks:tasks.map(({id,revision})=>({id,revision}))})):links
  if(!Array.isArray(rows)||rows.length!==criteria.length)throw new DesktopInputError('每条验收标准都需要关联任务证据。')
  return criteria.map((criterion,index)=>{
    const row=rows[index]
    if(row?.criterion!==criterion||!Array.isArray(row.tasks)||!row.tasks.length||row.tasks.length>tasks.length)
      throw new DesktopInputError('请按当前标准逐条核对任务。')
    const seen=new Set<string>()
    const refs=row.tasks.map((item:{id?:unknown;revision?:unknown}|null)=>{
      const task=tasks.find(t=>t.id===item?.id)
      if(!task||seen.has(task.id)||task.revision!==item?.revision||task.phase!=='complete'||task.outcome!=='success'||
        !task.evidence?.some(x=>x.trim()))throw new DesktopInputError('关联任务缺少有效证据，或版本已经变化。')
      seen.add(task.id)
      return {id:task.id,revision:task.revision}
    })
    return {criterion,tasks:refs}
  })
}
