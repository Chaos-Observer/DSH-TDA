import {buildId} from '../../../bundles/dsh-tda-harness/build.ts';
import {openDesktopOrchestration} from '../src/desktop-orchestration.ts';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { asTaskId, asSessionId } from '@tda/kernel';
import { createScriptedProvider } from 'tda-subagent-dispatch';
import { assembleRuntime } from '../src/runtime.ts';
import { desktopAction, startDesktopActions } from '../src/desktop-actions.ts';
import { emptyDraft, publish, type Draft } from '../../../bundles/dsh-tda-harness/plan.ts';
import type { OrchestrationSnapshot } from '../../../bundles/dsh-tda-harness/orchestration-domain.ts';

import type { DesktopModel } from '../src/desktop-model.ts';

async function fixture(model?: DesktopModel) {
  const dir = await mkdtemp(join(tmpdir(), 'tda-orchestration-'));
  const provider = createScriptedProvider();
  const runtime = await assembleRuntime({ dir, subagents: provider, displayEnabled: true });
  const api = await startDesktopActions(runtime, 0, dir, () => model);
  const url = 'http://127.0.0.1:' + api.port + '/desktop';
  const origin = 'dsh-app://app';
  const state = () => fetch(url, { headers: { origin } }).then(r => r.json()) as Promise<{
    key: string; scope: string; actionsReady: boolean; orchestration: OrchestrationSnapshot;
    snapshot: { overview: { goals: { goalId: string; revision: number; manifest: string; phase: string }[] } };
  }>;
  const initial = await state();
  let n = 0;
  const post = (body: Record<string, unknown>) => fetch(url, { method: 'POST',
    headers: { origin, 'content-type': 'application/json', 'x-tda-desktop': initial.key },
    body: JSON.stringify({ scope: initial.scope, requestId: 'request-' + ++n, ...body }) });
  const send = async (body: Record<string, unknown>) => {
    const response = await post(body);
    const result = await response.json() as { goalId: string; taskId?: string; planId?: string; error?: string };
    if (!response.ok) throw Error(result.error);
    return result;
  };
  return { dir, runtime, provider, api, state, post, send,
    close: async () => { await api.close(); await runtime.dispose(); } };
}

async function tasks(f: Awaited<ReturnType<typeof fixture>>) {
  const goal = await desktopAction(f.runtime, { action: 'goal', objective: '验证桌面协作', criteria: '测试通过' });
  const a = await f.send( { action: 'create', goalId: goal.goalId, subject: '检查安装' });
  const b = await f.send( { action: 'create', goalId: goal.goalId, subject: '检查升级' });
  const c = await f.send( { action: 'create', goalId: goal.goalId, subject: '汇总', predecessors: [a.taskId, b.taskId] });
  return { goalId: goal.goalId, steps: [{ taskId: a.taskId!, role: 'sidekick' }, { taskId: b.taskId!, role: 'sidekick' }, { taskId: c.taskId!, role: 'lead' }] };
}

it('协作计划保存后进入准备，重启恢复，整个过程不会派发或认领', async () => {
  const f = await fixture();
  try {
    let draft: Draft = { ...emptyDraft('publish-agent'), title: '协作发布', execution: 'agents', steps: [
      { name: '核对安装', after: [], role: 'sidekick' }, { name: '核对升级', after: [], role: 'sidekick' },
      { name: '汇总', after: [0, 1], role: 'lead' },
    ] };
    await publish(draft, f.send, d => { draft = d; });
    const data = (await f.state()).orchestration;
    expect(data.plans).toHaveLength(1);
    expect(data.plans[0]).toMatchObject({ status: 'prepared', stale: false, independent: 2, completed: 0 });
    expect(data.plans[0]!.steps[2]).toMatchObject({ role: 'lead', blockedBy: draft.created.slice(0, 2) });
    expect(data.plans[0]!.reasons.join(' ')).toContain('模拟');
    expect(f.provider.starts).toHaveLength(0);
    expect(f.runtime.dispatch.service.list()).toHaveLength(0);
    expect(f.runtime.taskPool.service.list().every(t => !t.ownerId)).toBe(true);
    await f.api.close();
    await f.runtime.dispose();
    const restoredRuntime = await assembleRuntime({ dir: f.dir, subagents: createScriptedProvider(), displayEnabled: true });
    const restarted = await startDesktopActions(restoredRuntime, 0, f.dir);
    try {
      const restored = await fetch('http://127.0.0.1:' + restarted.port + '/desktop',
        { headers: { origin: 'dsh-app://app' } }).then(r => r.json()) as { orchestration: OrchestrationSnapshot };
      expect(restored.orchestration.plans).toEqual(data.plans);
    } finally { await restarted.close(); await restoredRuntime.dispose(); }
  } finally { await f.close(); }
});

it('准备请求在任务创建后中断，继续补齐准备单，不重复目标或任务', async () => {
  const f = await fixture();
  try {
    let draft: Draft = { ...emptyDraft('interrupted-agent'), title: '恢复', execution: 'agents',
      steps: [{ name: '核对', after: [], role: 'lead' }] };
    await expect(publish(draft, body => {
      if (body.action === 'prepare-orchestration') throw Error('disconnected');
      return f.send(body);
    }, d => { draft = d; })).rejects.toThrow('disconnected');
    expect(draft.created).toHaveLength(1);
    await publish(draft, f.send, d => { draft = d; });
    expect(f.runtime.goalTree.service.tree()).toHaveLength(1);
    expect(f.runtime.taskPool.service.list()).toHaveLength(1);
    expect((await f.state()).orchestration.plans).toHaveLength(1);
  } finally { await f.close(); }
});

it('并发请求及新请求编号重试同一准备单均只保存一次，不同内容与范围被拒绝', async () => {
  const f = await fixture();
  try {
    const input = { action: 'prepare-orchestration', planId: 'concurrent', ...await tasks(f) };
    const responses = await Promise.all([f.post(input), f.post(input), f.post(input)]);
    expect(responses.map(r => r.status)).toEqual([200, 200, 200]);
    expect((await f.state()).orchestration.plans).toHaveLength(1);
    expect((await f.post({ ...input, steps: [{ ...input.steps[0], role: 'lead' }] })).status).toBe(409);
    expect((await f.post({ ...input, scope: 'different' })).status).toBe(409);
    expect((await f.post({ ...input, scope: undefined })).status).toBe(409);
    expect((await f.state()).actionsReady).toBe(true);
    expect(f.provider.starts).toHaveLength(0);
  } finally { await f.close(); }
});

it('准备单拒绝跨目标、重复任务、无效角色及已认领任务', async () => {
  const f = await fixture();
  try {
    const input = { action: 'prepare-orchestration', planId: 'invalid', ...await tasks(f) };
    const other = await desktopAction(f.runtime, { action: 'goal', objective: '另一个目标' });
    for (const data of [
      { goalId: other.goalId }, { steps: [input.steps[0], input.steps[0]] },
      { steps: [{ taskId: input.steps[0]!.taskId, role: 'admin' }] }, { steps: [] },
      { steps: [{ taskId: 'missing', role: 'lead' }] },
    ]) expect((await f.post({ ...input, ...data })).status).toBe(409);
    const task = f.runtime.taskPool.service.get(asTaskId(input.steps[0]!.taskId))!;
    await f.runtime.taskPool.service.claim('human', task.id, { expectedRevision: task.revision }, asSessionId('human'));
    expect((await f.post(input)).status).toBe(409);
    expect((await f.state()).orchestration.plans).toHaveLength(0);
    expect((await f.state()).actionsReady).toBe(true);
  } finally { await f.close(); }
});

it('任务变化使准备单过期，撤回带版本校验并保留原目标任务', async () => {
  const f = await fixture();
  try {
    const input = { action: 'prepare-orchestration', planId: 'withdraw', ...await tasks(f) };
    await f.send(input);
    const task = f.runtime.taskPool.service.get(asTaskId(input.steps[0]!.taskId))!;
    await f.runtime.taskPool.service.edit('human', task.id, { expectedRevision: task.revision }, { subject: '修改后的要求' });
    const view = (await f.state()).orchestration.plans[0]!;
    expect(view.stale).toBe(true);
    expect(view.steps[0]!.subject).toBe('检查安装');
    const cancel = { action: 'cancel-orchestration', planId: input.planId, revision: 0 };
    expect((await f.post({ ...cancel, revision: 9 })).status).toBe(409);
    await f.send(cancel);
    const next = (await f.state()).orchestration.plans[0]!;
    expect(next).toMatchObject({ status: 'cancelled', revision: 1 });
    expect((await f.post(cancel)).status).toBe(409);
    expect(f.runtime.taskPool.service.list()).toHaveLength(3);
    expect(f.runtime.dispatch.service.list()).toHaveLength(0);
  } finally { await f.close(); }
});

it('编排记录损坏时禁止写入，保留原文件和可读任务快照', async () => {
  const f = await fixture();
  try {
    await f.api.close();
    const file = join(f.dir, 'desktop-orchestration.json');
    await writeFile(file, 'invalid', 'utf8');
    const api = await startDesktopActions(f.runtime, 0, f.dir);
    const url = 'http://127.0.0.1:' + api.port + '/desktop';
    try {
      const state = await fetch(url, { headers: { origin: 'dsh-app://app' } }).then(r => r.json()) as { key: string; scope: string };
      expect(state).toMatchObject({ actionsReady: false, orchestration: { healthy: false } });
      const response = await fetch(url, { method: 'POST',
        headers: { origin: 'dsh-app://app', 'content-type': 'application/json', 'x-tda-desktop': state.key },
        body: JSON.stringify({ action: 'goal', objective: '不可写入', requestId: 'stop', scope: state.scope }) });
      expect(response.status).toBe(503);
      expect(await readFile(file, 'utf8')).toBe('invalid');
      expect(f.runtime.goalTree.service.tree()).toHaveLength(0);
    } finally { await api.close(); }
  } finally { await f.close(); }
});

const mockModel: DesktopModel = {
  listProviders: () => [{ id: 'local' }],
  listModels: async () => [{ id: 'isolated' }],
  async *stream(options) {
    if (options.tools.length || options.maxTokens !== 1536) throw Error();
    yield { type: 'block-end', block: { type: 'text', text: '测试结果' } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  },
};

it('文字协作逐步授权，依赖验收后携带前置结果，最后交付且禁止追加', async () => {
  const f = await fixture(mockModel);
  try {
    const { goalId, steps } = await tasks(f);
    const planId = 'real-actions';
    await f.send({ action: 'prepare-orchestration', goalId, planId, steps });
    const plan = async () => (await f.state()).orchestration.plans[0]!;
    const goal = async () => (await f.state()).snapshot.overview.goals[0]!;
    expect((await plan()).inputs).toHaveLength(2);
    const old = await goal();
    expect((await f.post({ ...old, action: 'deliver' })).status).toBe(409);
    for (const { taskId, role } of steps) {
      const input = (await plan()).inputs!.find(i => i.taskId === taskId)!;
      if (role === 'lead') expect(input.prompt).toContain('测试结果');
      const ref = { planId, taskId, revision: 0, inputHash: input.hash };
      const body = { ...ref, action: 'start-text', provider: 'local', model: 'isolated' };
      expect((await f.post(body)).status).toBe(409);
      expect((await f.post({ ...body, confirmed: true, inputHash: 'stale' })).status).toBe(409);
      await f.send({ ...body, confirmed: true });
      await expect.poll(async () => (await plan()).runs?.at(-1)?.state).toBe('ready');
      const runId = (await plan()).runs!.at(-1)!.id;
      await f.send({ ...ref, runId, action: 'adopt-text' });
      const task = f.runtime.taskPool.service.get(asTaskId(taskId))!;
      expect(task).toMatchObject({ stage: 'verifying', progress: '测试结果' });
      expect((await f.post({ ...ref, runId, action: 'adopt-text' })).status).toBe(409);
      await f.send({ action: 'finish', taskId, revision: task.revision, note: '验收通过' });
    }
    expect((await f.post({ ...await goal(), manifest: old.manifest, action: 'deliver' })).status).toBe(409);
    await f.send({ ...await goal(), action: 'deliver' });
    expect((await goal()).phase).toBe('complete');
    expect((await f.post({ action: 'create', goalId, subject: '无效' })).status).toBe(409);
    expect((await f.state()).actionsReady).toBe(true);
    await f.runtime.verifyInvariants();
  } finally { await f.close(); }
});

it('取消运行后丢弃迟到结果，同一任务不可重复运行', async () => {
  const f = await fixture({ ...mockModel, async *stream({ signal }) {
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    yield { type: 'finish', reason: { kind: 'stop' } };
  } });
  try {
    const { goalId, steps } = await tasks(f);
    const planId = 'cancel-test';
    await f.send({ action: 'prepare-orchestration', goalId, planId, steps });
    const plan = async () => (await f.state()).orchestration.plans[0]!;
    const inputs = (await plan()).inputs!;
    const ref = { planId, revision: 0 };
    for (const input of inputs) {
      const body = { ...ref, taskId: input.taskId, action: 'start-text', inputHash: input.hash, provider: 'local', model: 'isolated', confirmed: true };
      await f.send(body);
      expect((await f.post(body)).status).toBe(409);
    }
    expect((await f.post({ ...ref, action: 'cancel-orchestration' })).status).toBe(409);
    for (const run of (await plan()).runs!) await f.send({ ...ref, action: 'cancel-text', runId: run.id });
    expect((await plan()).runs!.map(r => r.state)).toEqual(['cancelled', 'cancelled']);
    expect((await plan()).inputs).toHaveLength(2);
  } finally { await f.close(); }
});

it('提议审批、进度更新及收件箱关联均保留记录', async () => {
  const f = await fixture();
  try {
    const { goalId } = await tasks(f);
    const draft = await f.runtime.intake.service.enqueue({ sessionId: 's', messageId: 'm', segment: 0 }, '任务需求');
    await f.send({ action: 'link-inbox', draftId: draft.id, goalId });
    expect(f.runtime.intake.service.inbox()).toHaveLength(0);
    expect(f.runtime.intake.service.draft(draft.id)?.desktopGoalId).toBe(goalId);
    const pool = f.runtime.taskPool.service;
    for (const approve of [true, false]) {
      const task = await pool.propose('agent', { goalId: pool.list()[0]!.goalId as import('@tda/kernel').GoalId, subject: '核对提议' });
      const body = { action: 'decide-task', taskId: task.id, revision: task.revision, approve, note: '不合范围' };
      await f.send(body);
      expect((await f.post(body)).status).toBe(409);
      const ref = () => ({ taskId: task.id, revision: pool.get(task.id)!.revision });
      expect((await f.post({ ...ref(), action: 'start' })).status).toBe(approve ? 200 : 409);
      if (approve) {
        await f.send({ ...ref(), action: 'progress', note: '核对完成' });
        expect(pool.get(task.id)!.progress).toBe('核对完成');
      }
    }
    await f.runtime.verifyInvariants();
  } finally { await f.close(); }
});

it('持久候选只选同一准备单内就绪的任务，重启后任一输入失效整组停止',async()=>{
  const f=await fixture(mockModel);
  try {
    const {goalId,steps}=await tasks(f);
    const planId='review';
    await f.send({action:'prepare-orchestration',planId,goalId,steps});
    const ref={planId,revision:0,build:buildId,provider:'local',model:'isolated',outputLimit:512};
    await f.send({...ref,action:'review-batch'});
    const proposal=(await f.state()).orchestration.plans[0]!.review!;
    expect(proposal.items.map(i=>i.taskId)).toEqual(steps.slice(0,2).map(t=>t.taskId));
    expect(proposal.items.map(i=>i.impact)).toEqual([1,1]);
    await f.api.close();
    const reopened=await openDesktopOrchestration(f.runtime,f.dir,()=>mockModel);
    try{
      await expect.poll(()=>reopened.snapshot().models?.length).toBe(1);
      const plan=()=>reopened.snapshot().plans[0]!;
      expect(plan().review).toEqual(proposal);
      expect(plan().conflicts).toEqual([]);
      expect(plan().runs??[]).toEqual([]);
      await desktopAction(f.runtime,{action:'start',taskId:steps[1]!.taskId,revision:0});
      expect(plan().conflicts?.some(c=>c.includes('检查升级'))).toBe(true);
      await expect(reopened.text({...ref,action:'start-batch',reviewId:proposal.id,items:proposal.items,confirmed:true})).rejects.toThrow();
      expect(plan().runs??[]).toEqual([]);
    } finally {await reopened.close();}
  } finally {await f.runtime.dispose();}
});
