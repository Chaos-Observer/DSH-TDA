import { it, expect } from 'vitest'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { asSessionId, asTaskId } from '@tda/kernel'
import { assembleRuntime } from '../src/runtime.ts'
import { desktopAction } from '../src/desktop-actions.ts'
import { outline, planLayers, publish, removeStep, emptyDraft, validatePlan } from '../../../bundles/dsh-tda-harness/plan.ts'

it('保留步骤的先后选择，拒绝环和悬空引用', () => {
  const tasks = outline('构建安装包；准备样本，然后验证升级')
  expect(tasks.map(t => t.name)).toEqual(['构建安装包','准备样本','验证升级'])
  expect(() => removeStep(tasks, 1)).toThrow()
  expect(validatePlan([{ name: '循环', after: [0] }])).toBeTruthy()
  expect(removeStep([tasks[0]!, { name: '并行', after: [] }, tasks[2]!],0)[1]?.after).toEqual([0])
})

it('计划中断后恢复，保留多项前置，失败后不允许认领', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tda-plan-'))
  const runtime = await assembleRuntime({ dir, displayEnabled: true })
  try {
    let draft = { ...emptyDraft('example'), title: '发布', steps: [
      { name: '打包', after: [] }, { name: '样本', after: [] }, { name: '升级', after: [0,1] },
    ] }
    const save = (body: Record<string, unknown>) => desktopAction(runtime,body)
    await expect(publish(draft, body => {
      if (body.subject === '样本') throw new Error('中断')
      return save(body)
    }, next => { draft = next })).rejects.toThrow('中断')
    expect(draft.created).toHaveLength(1)
    const result = await publish(draft,save,next => { draft = next })
    const pool = runtime.taskPool.service
    expect(runtime.goalTree.service.tree()).toHaveLength(1)
    expect(pool.list()).toHaveLength(3)
    const [a,b,c] = result.created.map(asTaskId)
    const child = pool.get(c!)!
    expect(child.blockedBy).toEqual([a,b])
    for (const id of [a!,b!]) {
      const claimed = await pool.claim('human',id,{ expectedRevision: pool.get(id)!.revision },asSessionId('local'))
      await pool.complete('human',id,{ expectedRevision: claimed.revision },{ outcome: id === a ? 'success' : 'failed' })
    }
    expect(pool.ready().map(t => t.id)).not.toContain(c)
    await expect(pool.claim('human',c!,{ expectedRevision: child.revision },asSessionId('local'))).rejects.toMatchObject({ code: 'TASK_DEP_UNMET' })
    await runtime.graph?.service.reconcile()
    await runtime.verifyInvariants()
  } finally { await runtime.dispose() }
})

it('五步预览随依赖变化重排，合并点等待最长的前置路径', () => {
  const steps = outline('构建；样本；安装；升级；归档')
  steps[1]!.after = []
  steps[2]!.after = [0]
  steps[3]!.after = [0,1]
  steps[4]!.after = [2,3]
  expect(planLayers(steps)).toEqual([[0,1], [2,3], [4]])
  steps[3]!.after = [1,2]
  expect(planLayers(steps)).toEqual([[0,1], [2], [3], [4]])
  steps[0]!.after = [4]
  expect(planLayers(steps)).toEqual([])
})
