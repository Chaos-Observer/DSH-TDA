import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { assembleRuntime } from '../src/runtime.ts';
import { startDesktopActions } from '../src/desktop-actions.ts';

it('DSH 人工任务从创建到验收，重启后保留证据', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tda-desktop-flow-'));
  let runtime = await assembleRuntime({ dir, displayEnabled: true });
  const api = await startDesktopActions(runtime, 0);
  const url = 'http://127.0.0.1:' + api.port + '/desktop';
  const origin = 'dsh-app://app';
  try {
    expect((await fetch(url)).status).toBe(403);
    const read = async () => (await fetch(url, { headers: { origin } })).json() as Promise<{
      key: string; snapshot: { panorama: Array<{ id: string; revision: number; manual: boolean }> }
    }>;
    const { key } = await read();
    expect((await fetch(url, { method: 'POST', headers: { origin }, body: '{}' })).status).toBe(403);
    let n = 0;
    const send = async (action: string, data: object, status = 200, requestId = String(++n)) => {
      const response = await fetch(url, { method: 'POST', headers: { origin, 'x-tda-desktop': key, 'content-type': 'application/json' },
        body: JSON.stringify({ action, requestId, ...data }) });
      const body = await response.json() as { taskId: string; goalId: string; error?: string };
      expect(response.status, action + ' ' + body.error).toBe(status);
      return body;
    };
    const { goalId } = await send('goal', { objective: '发布', criteria: '通过测试' });
    const first = { goalId, subject: '开发' };
    const { taskId } = await send('create', first, 200, 'same');
    expect((await send('create', first, 200, 'same')).taskId).toEqual(taskId);
    const later = await send('create', { goalId, subject: '发布', predecessor: taskId });
    const rev = async (id: string) => {
      const t = (await read()).snapshot.panorama.find(x => x.id === id)!;
      expect(t.manual).toBe(true);
      return { taskId: id, revision: t.revision };
    };
    await send('start', await rev(later.taskId), 409);
    const ref = await rev(taskId);
    await send('start', ref);
    await send('pause', ref, 409);
    for (const action of ['pause','resume','block','resume','review','rework','review']) {
      await send(action, { ...await rev(taskId), note: '等待' });
    }
    await send('finish', { ...await rev(taskId), note: '' }, 409);
    await send('finish', { ...await rev(taskId), note: '验收记录' });
    await send('start', await rev(later.taskId));
    await runtime.graph?.service.reconcile();
    await runtime.verifyInvariants();
  } finally {
    await api.close();
    await runtime.dispose();
  }
  runtime = await assembleRuntime({ dir, displayEnabled: true });
  try {
    const tasks = runtime.display!.service.snapshot().panorama;
    expect(tasks).toHaveLength(2);
    expect(tasks.find(x => x.subject === '开发')?.evidence).toEqual(['验收记录']);
    await runtime.verifyInvariants();
  } finally { await runtime.dispose(); }
});

it('桌面计划拒绝错误的任务库和跨目标依赖，重试不重复创建，两项前置都通过才解锁', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tda-desktop-plan-'));
  const runtime = await assembleRuntime({ dir, displayEnabled: true });
  const api = await startDesktopActions(runtime, 0, dir);
  const url = 'http://127.0.0.1:' + api.port + '/desktop';
  const origin = 'dsh-app://app';
  try {
    const read = async () => (await fetch(url, { headers: { origin } })).json() as Promise<{
      key: string; scope: string; planVersion: number;
      snapshot: { panorama: Array<{ id: string; revision: number; blockedBy: string[] }> };
    }>;
    const { key, scope, planVersion } = await read();
    expect(planVersion).toBe(1);
    expect(scope).toBeTruthy();
    const send = async (requestId: string, data: object, status = 200) => {
      const response = await fetch(url, { method: 'POST',
        headers: { origin, 'x-tda-desktop': key, 'content-type': 'application/json' },
        body: JSON.stringify({ scope, requestId, ...data }) });
      const result = await response.json() as { taskId: string; goalId: string; error?: string };
      expect(response.status, result.error).toBe(status);
      return result;
    };
    const goal = { action: 'goal', objective: '验证升级' };
    await send('goal', { ...goal, scope: 'different' }, 409);
    expect(runtime.goalTree.service.tree()).toHaveLength(0);
    const { goalId } = await send('goal', goal);
    const other = await send('other', { ...goal, objective: '另一个目标' });
    const create = { action: 'create', goalId, predecessors: [] };
    const a = await send('a', { ...create, subject: '安装包' });
    const b = await send('b', { ...create, subject: '测试样本' });
    const verify = { ...create, subject: '升级', predecessors: [a.taskId, b.taskId] };
    await send('c', { ...verify, scope: undefined }, 409);
    await send('c', { ...verify, goalId: other.goalId }, 409);
    const c = await send('c', verify);
    expect(await send('c', verify)).toEqual(c);
    await send('c', { ...verify, subject: '不同的请求' }, 409);
    const tasks = (await read()).snapshot.panorama;
    expect(tasks).toHaveLength(3);
    expect(tasks.find(t => t.id === c.taskId)?.blockedBy).toEqual(verify.predecessors);
    const act = async (taskId: string, action: string, status = 200) => {
      const { revision } = (await read()).snapshot.panorama.find(t => t.id === taskId)!;
      await send(action + taskId, { action, taskId, revision, note: '已核实' }, status);
    };
    for (const id of verify.predecessors) {
      await act(c.taskId, 'start', 409);
      for (const action of ['start', 'review', 'finish']) await act(id, action);
    }
    await act(c.taskId, 'start');
    await runtime.graph?.service.reconcile();
    await runtime.verifyInvariants();
  } finally {
    await api.close();
    await runtime.dispose();
  }
});

it('相同数据目录重启后保留防重记录，拒绝改写已完成请求', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tda-desktop-journal-'));
  const origin = 'dsh-app://app';
  let runtime = await assembleRuntime({ dir, displayEnabled: true });
  let api = await startDesktopActions(runtime, 0, dir);
  let key = '';
  let scope = '';
  let requestBody = '';
  try {
    const first = await fetch('http://127.0.0.1:' + api.port + '/desktop', { headers: { origin } }).then(response => response.json()) as { key: string; scope: string };
    key = first.key; scope = first.scope;
    requestBody = JSON.stringify({ scope, requestId: 'durable-goal', action: 'goal', objective: '重启恢复防重验证' });
    const created = await fetch('http://127.0.0.1:' + api.port + '/desktop', {
      method: 'POST', headers: { origin, 'x-tda-desktop': key, 'content-type': 'application/json' }, body: requestBody,
    }).then(response => response.json()) as { goalId: string };
    expect(runtime.goalTree.service.tree()).toHaveLength(1);
    await api.close(); await runtime.dispose();

    runtime = await assembleRuntime({ dir, displayEnabled: true });
    api = await startDesktopActions(runtime, 0, dir);
    const refreshed = await fetch('http://127.0.0.1:' + api.port + '/desktop', { headers: { origin } }).then(response => response.json()) as { key: string; scope: string };
    expect(refreshed.scope).toBe(scope);
    const replay = await fetch('http://127.0.0.1:' + api.port + '/desktop', {
      method: 'POST', headers: { origin, 'x-tda-desktop': refreshed.key, 'content-type': 'application/json' }, body: requestBody,
    }).then(response => response.json()) as { goalId: string };
    expect(replay.goalId).toBe(created.goalId);
    expect(runtime.goalTree.service.tree()).toHaveLength(1);

    const changed = JSON.stringify({ scope, requestId: 'durable-goal', action: 'goal', objective: '尝试更改已提交请求' });
    const rejected = await fetch('http://127.0.0.1:' + api.port + '/desktop', {
      method: 'POST', headers: { origin, 'x-tda-desktop': refreshed.key, 'content-type': 'application/json' }, body: changed,
    });
    expect(rejected.status).toBe(409);
    expect(runtime.goalTree.service.tree()).toHaveLength(1);
  } finally { await api.close(); await runtime.dispose(); }
});

it('防重日志不可读取时保持只读，避免未知提交产生重复任务', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tda-desktop-corrupt-'));
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'desktop-requests.json'), '{"version":99,"entries":[]}', 'utf8');
  const runtime = await assembleRuntime({ dir, displayEnabled: true });
  const api = await startDesktopActions(runtime, 0, dir);
  const origin = 'dsh-app://app';
  try {
    const current = await fetch('http://127.0.0.1:' + api.port + '/desktop', { headers: { origin } }).then(response => response.json()) as { key: string; scope: string };
    const response = await fetch('http://127.0.0.1:' + api.port + '/desktop', {
      method: 'POST', headers: { origin, 'x-tda-desktop': current.key, 'content-type': 'application/json' },
      body: JSON.stringify({ scope: current.scope, requestId: 'cannot-safely-submit', action: 'goal', objective: '不可重复' }),
    });
    expect(response.status).toBe(503);
    expect(runtime.goalTree.service.tree()).toHaveLength(0);
  } finally { await api.close(); await runtime.dispose(); }
});

it('崩溃后发现未决写入时暂停新操作并保持可读', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tda-desktop-pending-'));
  const { mkdir, writeFile } = await import('node:fs/promises');
  const { createHash } = await import('node:crypto');
  await mkdir(dir, { recursive: true });
  const runtime = await assembleRuntime({ dir, displayEnabled: true });
  const apiBefore = await startDesktopActions(runtime, 0, dir);
  const origin = 'dsh-app://app';
  try {
    const before = await fetch('http://127.0.0.1:' + apiBefore.port + '/desktop', { headers: { origin } }).then(response => response.json()) as { scope: string };
    await apiBefore.close();
    const requestBody = JSON.stringify({ scope: before.scope, requestId: 'crashed-mid-write', action: 'goal', objective: '检查未确认写入' });
    const bodyHash = createHash('sha256').update(requestBody).digest('hex');
    await writeFile(join(dir, 'desktop-requests.json'), JSON.stringify({ version: 1, entries: [{ id: 'crashed-mid-write', bodyHash, state: 'pending' }] }), 'utf8');
    const recovered = await startDesktopActions(runtime, 0, dir);
    try {
      const state = await fetch('http://127.0.0.1:' + recovered.port + '/desktop', { headers: { origin } }).then(response => response.json()) as { key: string; actionsReady: boolean; pendingRecovery: boolean; snapshot: { overview: { goals: unknown[] } } };
      expect(state.actionsReady).toBe(false);
      expect(state.pendingRecovery).toBe(true);
      expect(state.snapshot.overview.goals).toHaveLength(0);
      const response = await fetch('http://127.0.0.1:' + recovered.port + '/desktop', {
        method: 'POST', headers: { origin, 'x-tda-desktop': state.key, 'content-type': 'application/json' },
        body: JSON.stringify({ scope: before.scope, requestId: 'new-safe-stop', action: 'goal', objective: '暂停后不可创建' }),
      });
      expect(response.status).toBe(503);
      expect(runtime.goalTree.service.tree()).toHaveLength(0);
    } finally { await recovered.close(); }
  } finally { await runtime.dispose(); }
});

it('收件箱原文仅由桌面按需读取，普通快照和防重日志不包含原文', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tda-inbox-read-'));
  const runtime = await assembleRuntime({ dir, displayEnabled: true });
  const draft = await runtime.intake.service.enqueue({ sessionId: 'source-session', messageId: 'm1', segment: 0 }, '原始私有需求；构建；复验');
  const api = await startDesktopActions(runtime, 0, dir);
  const url = 'http://127.0.0.1:' + api.port + '/desktop';
  const origin = 'dsh-app://app';
  try {
    const state = await fetch(url, { headers: { origin } }).then(r => r.json()) as { key: string; scope: string };
    expect(JSON.stringify(state)).not.toContain('原始私有需求');
    const send = async (scope: string, draftId: string) => fetch(url, {
      method: 'POST', headers: { origin, 'x-tda-desktop': state.key, 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'read-inbox', requestId: 'read', scope, draftId }),
    });
    expect((await send('another-scope', draft.id)).status).toBe(409);
    const read = await send(state.scope, draft.id);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ text: '原始私有需求；构建；复验', source: { id: draft.id, sessionId: 'source-session' } });
    expect(runtime.goalTree.service.tree()).toHaveLength(0);
    expect(runtime.taskPool.service.list()).toHaveLength(0);
    const { access } = await import('node:fs/promises');
    await expect(access(join(dir, 'desktop-requests.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    await runtime.intake.service.activateNext();
    expect((await send(state.scope, draft.id)).status).toBe(409);
  } finally { await api.close(); await runtime.dispose(); }
});