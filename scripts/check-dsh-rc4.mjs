// Run with an isolated npm prefix. See docs/DSH-0.3适配.md.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { TASK_POOL_TOOL_NAMES } from '../plugins/tda-task-pool/src/index.ts';

assert.ok(process.argv[2], 'Pass the npm prefix containing the DSH release packages');
const host = createRequire(resolve(process.argv[2], 'package.json'));
async function load(name, version) {
  const pkg = '@deepseek-ai/' + name;
  assert.equal(host(pkg + '/package.json').version, version, pkg);
  return import(pathToFileURL(host.resolve(pkg)).href);
}
const { Context } = await load('cordis', '4.2.1');
const { default: Loader } = await load('cordis-plugin-loader', '1.2.1');
const { default: Include, parseEntryYaml, applyEntryPatches } = await load('cordis-plugin-include', '1.2.1');
const { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } =
  await load('dsh-agent-loop-testkit', '0.3.0-rc.4');

const yaml = readFileSync(new URL('../profiles/cordis.yml', import.meta.url), 'utf8');
const { data: entries } = applyEntryPatches([], parseEntryYaml(yaml), message => assert.fail(message));
assert.equal(entries.length, 27);
const rows = entries.filter(row => row.id === 'tda-task-pool');
assert.equal(rows.length, 1);
assert.equal(rows[0].name, 'tda-task-pool');

const dir = mkdtempSync(join(tmpdir(), 'tda-rc4-'));
const boot = join(dir, 'entry.json');
const ctx = new Context();
await ctx.plugin(Loader);
await mountAgentLoopTestDependencies(ctx);
await mountAgentLoopTestHarness(ctx);
const handles = [];
let owner;
let callId = 0;
async function call(name, args, agent = owner) {
  const id = String(++callId);
  const batch = await ctx.tools.execute({
    agent,
    calls: [{ type: 'tool_call', id, name, arguments: JSON.stringify(args) }],
    signal: new AbortController().signal,
  });
  assert.equal(batch.results.length, 1);
  assert.equal(batch.results[0].callId, id);
  return batch.results[0].result;
}
async function run(name, args) {
  const result = await call(name, args);
  assert.equal(result.isError, false, JSON.stringify(result));
  assert.deepEqual(JSON.parse(result.content[0].text), result.value);
  return result.value;
}
async function mount(exposeTools) {
  const name = new URL('../plugins/tda-task-pool/src/index.ts', import.meta.url).href;
  const config = { dir, sessionId: 'sess-rc4', exposeTools };
  writeFileSync(boot, JSON.stringify([{ ...rows[0], name, config }]));
  const fiber = ctx.plugin(Include, { path: pathToFileURL(boot).href });
  await fiber;
  for (let i = 0; i < 200 && !ctx.taskPool; i++) await delay(10);
  assert.ok(ctx.taskPool, 'Loader did not provide taskPool');
  assert.deepEqual(ctx.tools.getAll().map(t => t.name).sort(), exposeTools ? [...TASK_POOL_TOOL_NAMES].sort() : []);
  return fiber;
}
async function unload(fiber) {
  await fiber.dispose();
  assert.equal(ctx.taskPool, undefined);
  assert.deepEqual(ctx.tools.getAll(), []);
}
try {
  await unload(await mount(false));
  const first = await mount(true);
  const primary = await ctx.agents.create({ sessionId: 'sess-primary' });
  handles.push(primary);
  owner = primary.agent;
  const other = await ctx.agents.create({
    sessionId: 'sess-secondary',
    setup(scope) {
      scope.tools.restrict({ deny: ['task_approve'] });
    },
  });
  handles.push(other);
  assert.equal(ctx.tools.get('task_approve', other.agent), undefined);
  assert.ok(ctx.tools.get('task_approve', owner));
  assert.equal(ctx.tools.getAll(owner).length, TASK_POOL_TOOL_NAMES.length);
  const task = await run('task_create', { goalId: 'goal-1', subject: 'RC4' });
  assert.equal(task.proposalStatus, 'pending_approval');
  const ref = { taskId: task.id, expectedRevision: task.revision };
  assert.equal((await call('task_claim', ref)).isError, true);
  assert.equal((await call('task_approve', { ...ref, approve: true })).isError, true);
  const approved = await ctx.taskPool.approveProposal('human', task.id, ref, true);
  const claimed = await run('task_claim', { ...ref, expectedRevision: approved.revision });
  assert.equal(claimed.ownerId, 'sess-primary');
  const current = { taskId: task.id, expectedRevision: claimed.revision };
  for (const [name, args] of [
    ['task_release', current],
    ['task_complete', { ...current, outcome: 'success' }],
    ['task_edit', { ...current, subject: 'other' }],
  ]) {
    const rejected = await call(name, args, other.agent);
    assert.equal(rejected.isError, true, name);
    assert.match(rejected.error.message, /其他会话认领/);
  }
  assert.equal(ctx.taskPool.get(task.id).revision, claimed.revision);
  await unload(first);
  const second = await mount(true);
  const { task: restored } = await run('task_get', { taskId: task.id });
  assert.equal(restored.phase, 'active');
  assert.equal(restored.revision, claimed.revision);
  const done = await run('task_complete', {
    taskId: task.id, expectedRevision: restored.revision, outcome: 'success', evidence: ['rc4-smoke'],
  });
  assert.equal(done.phase, 'complete');
  await unload(second);
  console.log('DSH-RC4-OK');
} finally {
  for (const handle of handles.reverse()) await handle.dispose();
  await ctx.fiber.dispose();
  rmSync(dir, { recursive: true, force: true });
}
