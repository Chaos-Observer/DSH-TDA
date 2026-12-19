import { access, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createScriptedProvider } from 'tda-subagent-dispatch';
import { assembleRuntime } from '../src/runtime.ts';
import { startDesktopActions } from '../src/desktop-actions.ts';

it('agent preview computes layers without dispatching', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tda-agent-preview-'));
  const runtime = await assembleRuntime({ dir, displayEnabled: true });
  const api = await startDesktopActions(runtime, 0, dir);
  const url = 'http://127.0.0.1:' + api.port + '/desktop';
  const origin = 'dsh-app://app';
  try {
    const state = await fetch(url, { headers: { origin } }).then(response => response.json()) as { key: string; scope: string };
    const response = await fetch(url, { method: 'POST', headers: { origin, 'x-tda-desktop': state.key, 'content-type': 'application/json' },
      body: JSON.stringify({ scope: state.scope, requestId: 'agent-preview', action: 'preview-agent-plan', steps: [
        { name: 'build', after: [] }, { name: 'sample', after: [] }, { name: 'verify', after: [0, 1] },
      ] }) });
    expect(response.status).toBe(200);
    const body = await response.json() as { preview: { layers: number[][]; independent: number; startsAgent: boolean; requiresApproval: boolean } };
    expect(state).toMatchObject({ agentPreviewVersion: 1 });
    expect(body.preview).toMatchObject({ provider: 'scripted-spawn', parallelLimit: 3, total: 3,
      roles: [{ role: 'sidekick', sandbox: 'read-only' }, { role: 'lead', sandbox: 'workspace-write' }] });
    await expect(access(join(dir, 'desktop-requests.json'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(body.preview.layers).toEqual([[0, 1], [2]]);
    expect(body.preview.independent).toBe(2);
    expect(body.preview.startsAgent).toBe(false);
    expect(body.preview.requiresApproval).toBe(true);
    expect(runtime.dispatch.service.list()).toHaveLength(0);
    expect(runtime.taskPool.service.list()).toHaveLength(0);
  } finally { await api.close(); await runtime.dispose(); }
});

it('预览独立于写入恢复，拒绝缺失范围、跨库和循环依赖，显示能力缺口', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tda-preview-readonly-'));
  const subagents = createScriptedProvider({ capabilities: { toolFilter: false } });
  const runtime = await assembleRuntime({ dir, displayEnabled: true, dispatchMaxParallel: 1, subagents });
  const file = join(dir, 'desktop-requests.json');
  const stored = JSON.stringify({ version: 1, entries: [{ state: 'pending', bodyHash: '1'.repeat(64), id: 'pending' }] });
  await writeFile(file, stored, 'utf8');
  const api = await startDesktopActions(runtime, 0, dir);
  const url = 'http://127.0.0.1:' + api.port + '/desktop';
  const origin = 'dsh-app://app';
  try {
    const state = await fetch(url, { headers: { origin } }).then(r => r.json()) as { key: string; scope: string };
    expect(state).toMatchObject({ actionsReady: false, pendingRecovery: true });
    const send = (scope: string | undefined, steps: unknown) => fetch(url, {
      method: 'POST', headers: { origin, 'x-tda-desktop': state.key, 'content-type': 'application/json' },
      body: JSON.stringify({ scope, requestId: 'preview', action: 'preview-agent-plan', steps }),
    });
    const steps = Array.from({ length: 20 }, (_, i) => ({
      name: '测'.repeat(120), after: Array.from({ length: i < 2 ? 0 : i }, (_, j) => j),
    }));
    expect((await send(undefined, steps)).status).toBe(409);
    expect((await send('another', steps)).status).toBe(409);
    for (const invalid of [[], [...steps, steps[0]], [{ name: '环', after: [0] }], [{ name: ' ' }]]) {
      expect((await send(state.scope, invalid)).status).toBe(409);
    }
    const response = await send(state.scope, steps);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ preview: { total: 20, independent: 2, parallelLimit: 1,
      missingCapabilities: ['toolFilter'], startsAgent: false, requiresApproval: true } });
    expect(await readFile(file, 'utf8')).toBe(stored);
    expect(runtime.goalTree.service.tree()).toHaveLength(0);
    expect(runtime.taskPool.service.list()).toHaveLength(0);
    expect(runtime.dispatch.service.list()).toHaveLength(0);
    expect(subagents.starts).toHaveLength(0);
  } finally { await api.close(); await runtime.dispose(); }
});
