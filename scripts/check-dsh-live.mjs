// Validates real DSH session events -> TDA inbox -> real task tools -> live dashboard.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { assembleRuntime } from '../harness/tda-harness/src/runtime.ts';
import { connectDshTdaRuntime } from '../harness/tda-harness/src/dsh-bridge.ts';

assert.ok(process.argv[2], 'Pass the isolated prefix of the official DSH 0.3.0-rc.4 packages');
const prefix = createRequire(import.meta.url).resolve(process.argv[2] + '/package.json');
const dsh = createRequire(prefix);
async function load(name) { return import(pathToFileURL(dsh.resolve('@deepseek-ai/' + name)).href); }
const { Context } = await load('cordis');
const kit = await load('dsh-agent-loop-testkit');
const llm = await load('dsh-llm');
const dir = mkdtempSync(join(tmpdir(), 'tda-dsh-live-'));
const ctx = new Context();
let runtime, bridge;
const handles = [];
try {
  runtime = await assembleRuntime({ dir: join(dir, 'workspace'), displayEnabled: true });
  const firstGoal = await runtime.goalTree.service.create('human', {
    objective: 'DSH RC4 端到端验证', completionCriteria: ['任务可见'], budget: { tokens: 1000 },
  });
  const secondGoal = await runtime.goalTree.service.create('human', {
    objective: '全景端到端验证', completionCriteria: ['收件箱可见'], budget: { tokens: 1000 },
  });
  await kit.mountAgentLoopTestDependencies(ctx);
  await kit.mountAgentLoopTestHarness(ctx);
  const seen = [];
  ctx.on('session/event', (session, event) => { if(event.type==='user/message')seen.push({session:session.id,message:event.data}); });
  bridge = connectDshTdaRuntime(ctx, runtime);
  const a = await ctx.agents.create({ sessionId: 'dsh-session-alpha' });
  const b = await ctx.agents.create({ sessionId: 'dsh-session-beta' });
  handles.push(a, b);
  await runtime.intake.service.setFocus(a.agent.session.id, { goalId: firstGoal.id });
  await runtime.intake.service.setFocus(b.agent.session.id, { goalId: secondGoal.id });
  const { url } = await runtime.display.service.startServer({ port: 0 });
  async function post(agent, id, text, existing) {
    const message = existing ?? llm.createUserMessage({ content: [{ type: 'text', text }] });
    await agent.agent.session.append([['user/message', message, { surfaceOp: 'append' }]]);
    await bridge.drain();
    return message.id;
  }
  const firstMessage = llm.createUserMessage({content:[{type:'text',text:'TDA 收件箱：\n- 验证 DSH 工具注册\n- 验证模型会话归属'}]});
  await post(a, 'alpha', firstMessage.content[0].text);
  const messageId = seen[0].message.id;
  await post(a, 'alpha', '普通讨论：不要作为需求。');
  await post(b, 'beta', 'TDA 收件箱: 完善全景数据同步');
  const repeated = await bridge.enqueueUserMessage(seen[0].session, seen[0].message);
  assert.equal(repeated.length, 2);
  assert.deepEqual(repeated, runtime.intake.service.inbox().map(x => x.id).slice(0,2));
  assert.equal(runtime.intake.service.inbox().length, 3);
  const inbox = runtime.intake.service.inbox();
  assert.equal(inbox.length, 3);
  assert.equal(new Set(inbox.map(x => x.id)).size, 3);
  assert.deepEqual(inbox.filter(x => x.source?.sessionId === 'dsh-session-alpha').map(x => x.source?.segment), [0, 1]);
  assert.equal(inbox.find(x => x.source?.sessionId === 'dsh-session-beta')?.source?.segment, 0);
  assert.ok(inbox.every(x => x.status === 'queued'));
  const response = await fetch(url + '/api/snapshot');
  const snapshot = await response.json();
  assert.deepEqual(snapshot.inbox.map(item => item.sessionId), ['dsh-session-alpha', 'dsh-session-alpha', 'dsh-session-beta']);
  assert.ok(!JSON.stringify(snapshot).includes('验证 DSH 工具注册'));
  const names = ctx.tools.getAll(a.agent).map(tool => tool.name);
  assert.ok(names.includes('task_create'));
  const probe = await ctx.tools.execute({
    agent: a.agent,
    calls: [{ type: 'tool_call', id: 'ordinary-talk', name: 'task_list',
      arguments: JSON.stringify({ goalId: secondGoal.id }) }],
    signal: new AbortController().signal,
  });
  assert.equal(probe.results[0]?.result.isError, false);
  assert.equal(ctx.tools.get('task_create', b.agent)?.name, 'task_create');
  const call = await ctx.tools.execute({
    agent: a.agent,
    calls: [{ type: 'tool_call', id: 'live-task-1', name: 'task_create',
      arguments: JSON.stringify({ goalId: firstGoal.id, subject: '从 DSH Agent 创建的真实任务' }) }],
    signal: new AbortController().signal,
  });
  assert.equal(call.results[0]?.result.isError, false);
  assert.equal(runtime.taskPool.service.list({ goalId: firstGoal.id }).length, 1);
  const task = runtime.taskPool.service.list({ goalId: firstGoal.id })[0];
  assert.ok(task);
  assert.equal(task.proposal?.status, 'pending_approval');
  assert.equal(task.proposedBy, 'agent');
  assert.equal(task.id === messageId, false);
  await runtime.verifyInvariants();
  const health = await fetch(url + '/api/health');
  assert.equal(health.status, 200);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(runtime.display.service.snapshot().inbox.length, 3);
  console.log('DSH-LIVE-BRIDGE-OK', JSON.stringify({ inbox: inbox.map(x=>x.id), task: task.id, preview: url }));
} finally {
  await bridge?.dispose();
  for (const handle of handles.reverse()) await handle.dispose();
  await ctx.fiber.dispose();
  await runtime?.dispose();
  rmSync(dir, { recursive: true, force: true });
}
