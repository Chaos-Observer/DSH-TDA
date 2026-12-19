import { expect, it } from 'vitest'
import { hasAcceptanceEvidence, initialDesk, nextAction, projectLabel, worklist } from '../../../bundles/dsh-tda-harness/overview-domain.ts'
import type { ManualTask, Objective } from '../../../bundles/dsh-tda-harness/task-types.ts'

const goal: Objective = {
  goalId:'guide', objective:'使用指南', phase:'active', stage:'planning',
  zone:'normal', taskCount:3, completedCount:0, focus:false,
}
function task(id:string, fields:Partial<ManualTask>={}):ManualTask {
  return {id,goalId:goal.goalId,phase:'active',stage:'planning',proposalPending:false,evidence:[],updatedAt:1,...fields}
}

it('概览优先处理待决策与待核对，采纳后转到人工验收',()=>{
  const tasks=[task('decide'),task('review',{stage:'verifying'}),task('ready')]
  const rows=worklist([goal],tasks,id=>id==='review'?'待核对':'',new Set(['decide']))
  expect(nextAction(rows)?.action).toBe('核对决策')
  expect(nextAction(rows.filter(r=>r.task.id!=='decide'))?.action).toBe('查看协作结果')
  expect(nextAction(worklist([goal],tasks,()=>'',new Set()))?.action).toBe('去验收')
})

it('推荐能直接解除依赖的前置任务，筛选后不跳出当前范围',()=>{
  const rows=worklist([goal],[
    task('early'),task('later',{blockedBy:['early']}),task('other',{updatedAt:99}),
    task('ignored',{blockedBy:['early'],proposalStatus:'rejected'}),
  ],()=>'',new Set())
  expect(nextAction(rows)?.row.task.id).toBe('early')
  expect(nextAction(rows)?.reason).toContain('影响 1 项')
  expect(nextAction(rows.filter(r=>r.kind==='受阻'))?.action).toBe('查看依赖')
  expect(nextAction([])).toBeUndefined()
})

it('完成状态、成功结果及非空证据缺一不可，成功任务不再推荐执行',()=>{
  const done=task('done',{phase:'complete',outcome:'success',evidence:['已复核']})
  expect(hasAcceptanceEvidence(done)).toBe(true)
  expect(hasAcceptanceEvidence({...done,phase:'active'})).toBe(false)
  expect(hasAcceptanceEvidence({...done,outcome:'failed'})).toBe(false)
  expect(hasAcceptanceEvidence({...done,evidence:['  ']})).toBe(false)
  expect(nextAction(worklist([goal],[done],()=>'',new Set()))).toBeUndefined()
})

it('同名目标显示对应编号，工作区之间不共享概览条件',()=>{
  const twin={...goal,goalId:'guide-v2'}
  expect(projectLabel(goal,[goal])).toBe(goal.objective)
  expect(projectLabel(goal,[goal,twin])).toBe('使用指南 · guide')
  expect(projectLabel(twin,[goal,twin])).toBe('使用指南 · guide-v2')
  const first=initialDesk()
  first.query='录制'
  expect(initialDesk().query).toBe('')
})
