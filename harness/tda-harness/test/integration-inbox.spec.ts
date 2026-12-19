import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { assembleRuntime } from '../src/runtime.ts';

it('两个会话分别定位同名任务，切换不改认领，重新装配后恢复焦点和待处理需求', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tda-focus-'));
  let runtime = await assembleRuntime({ dir });
  try {
    const target = async (objective: string) => {
      const goal = await runtime.goalTree.service.create('human', {
        objective, completionCriteria: ['复验通过'], budget: { tokens: 1000 },
      });
      const task = await runtime.taskPool.service.create('human', { goalId: goal.id, subject: '复验' });
      return { goalId: goal.id, taskId: task.id };
    };
    const a = await target('适配 DSH');
    const b = await target('完善全景');
    const api = runtime.intake.service;
    const source = { sessionId: 'sess-a', messageId: 'msg', segment: 0 };
    const queued = await api.enqueue(source, '独立调研');
    await api.setFocus('sess-a', a);
    await api.setFocus('sess-b', b);
    await expect(api.setFocus('sess-b', { ...a, taskId: b.taskId })).rejects.toMatchObject({ code: 'TASK_GOAL_MISMATCH' });
    expect(api.focus('sess-b')).toMatchObject(b);
    expect(runtime.taskPool.service.get(a.taskId)?.ownerId).toBeUndefined();
    await runtime.verifyInvariants();
    await runtime.dispose();
    runtime = await assembleRuntime({ dir, displayEnabled: true });
    const restored = runtime.intake.service;
    expect(restored.focus('sess-a')).toMatchObject(a);
    expect(restored.focus('sess-b')).toMatchObject(b);
    expect(restored.focus('unknown')).toBeUndefined();
    expect((await restored.enqueue(source, '独立调研')).id).toBe(queued.id);
    expect(restored.inbox()).toHaveLength(1);
    const display = runtime.display!.service;
    const { url } = await display.startServer({ port: 0 });
    const response = await fetch(url + '/api/snapshot');
    const snapshot = await response.json() as { inbox: unknown[] };
    expect(snapshot.inbox).toEqual([{ id: queued.id, sessionId: 'sess-a', createdAt: queued.createdAt }]);
    expect(JSON.stringify(snapshot)).not.toContain('独立调研');
    await restored.activateNext();
    expect(display.snapshot().inbox).toEqual([]);
    await restored.setFocus('sess-a', { goalId: b.goalId });
    expect(restored.focus('sess-a')?.taskId).toBeUndefined();
    expect(restored.focus('sess-b')).toMatchObject(b);
    await runtime.verifyInvariants();
  } finally {
    await runtime.dispose();
  }
});
