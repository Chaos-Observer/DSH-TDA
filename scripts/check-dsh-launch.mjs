// End-to-end DSH Loader -> Harness plugin -> live session event -> persisted dashboard.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

assert.ok(process.argv[2], 'Pass the installed official DSH 0.3.0-rc.4 package prefix.');
const dsh = createRequire(resolve(process.argv[2], 'package.json'));
const { Context } = await import(pathToFileURL(dsh.resolve('@deepseek-ai/cordis')).href);
const { default: Loader } = await import(pathToFileURL(dsh.resolve('@deepseek-ai/cordis-plugin-loader')).href);
const { default: Include, parseEntryYaml, applyEntryPatches } = await import(pathToFileURL(dsh.resolve('@deepseek-ai/cordis-plugin-include')).href);
const { createUserMessage } = await import(pathToFileURL(dsh.resolve('@deepseek-ai/dsh-llm')).href);
const { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } = await import(pathToFileURL(dsh.resolve('@deepseek-ai/dsh-agent-loop-testkit')).href);
const profiles = readFileSync(new URL('../profiles/cordis-dsh-harness.yml', import.meta.url), 'utf8');
const { data: parsed } = applyEntryPatches([], parseEntryYaml(profiles));
assert.equal(parsed.length, 1);
assert.equal(parsed[0].id, 'tda-harness');
const prefix = mkdtempSync(join(tmpdir(), 'tda-launch-'));
const workspace = join(prefix, 'workspace');
const packageLink = join(process.argv[2], 'node_modules', 'tda-harness');
if (!existsSync(packageLink)) symlinkSync(resolve('harness/tda-harness'), packageLink, 'junction');
else assert.equal(realpathSync(packageLink), realpathSync('harness/tda-harness'), 'existing tda-harness link points at this workspace');
const entry = { ...parsed[0],
  config: { ...parsed[0].config, dir: workspace, displayPort: 0, tickIntervalMs: 120 } };
const boot = join(prefix, 'cordis.json');
writeFileSync(boot, JSON.stringify([entry]));
async function start() {
  const ctx = new Context();
  await ctx.plugin(Loader);
  await mountAgentLoopTestDependencies(ctx);
  await mountAgentLoopTestHarness(ctx);
  const plugin = ctx.plugin(Include, { path: pathToFileURL(boot).href });
  await plugin;
  for (let i = 0; i < 300 && !ctx.tdaHarness; i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(ctx.tdaHarness, 'profile did not activate tda-harness');
  assert.match(ctx.tdaHarness.dashboardUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
  const page = await fetch(ctx.tdaHarness.dashboardUrl);
  assert.match(await page.text(), /任务全景/);
  return { ctx, plugin, handle: ctx.tdaHarness };
}
let first, second;
try {
  first = await start();
  const goal = await first.handle.runtime.goalTree.service.create('human', {
    objective: '日常 DSH TDA 入门体验', completionCriteria: ['从真实 DSH 会话看到同一任务'], budget: { tokens: 1000 },
  });
  const agent = await first.ctx.agents.create({ sessionId: 'launch-user-1' });
  const message = createUserMessage({ content: [{ type: 'text', text: 'TDA 收件箱：\n- 接入日常 DSH\n- 查看任务全景' }] });
  await agent.agent.session.append([['user/message', message, { surfaceOp: 'append' }]]);
  await first.handle.bridge.drain();
  const result = await first.ctx.tools.execute({
    agent: agent.agent,
    calls: [{ type: 'tool_call', id: 'launch-1', name: 'task_create',
      arguments: JSON.stringify({ goalId: goal.id, subject: '同一工作区任务工具验证' }) }],
    signal: new AbortController().signal,
  });
  assert.equal(result.results[0].result.isError, false);
  const before = await (await fetch(first.handle.dashboardUrl + '/api/snapshot')).json();
  assert.equal(before.inbox.length, 2);
  assert.ok(before.panorama.some(task => task.subject === '同一工作区任务工具验证'));
  assert.ok(!JSON.stringify(before).includes('接入日常 DSH'));
  const url = first.handle.dashboardUrl;
  await agent.dispose();
  await first.plugin.dispose();
  await first.ctx.fiber.dispose();
  first = undefined;
  second = await start();
  assert.match(second.handle.dashboardUrl, /^http:\/\/127\.0\.0\.1:\d+$/, 'restart binds a reachable loopback URL');
  const after = await (await fetch(second.handle.dashboardUrl + '/api/snapshot')).json();
  assert.equal(after.inbox.length, 2);
  assert.ok(after.panorama.some(task => task.subject === '同一工作区任务工具验证'));
  console.log('DSH-LOADER-HARNESS-OK', second.handle.dashboardUrl);
} finally {
  if (first) { await first.plugin.dispose(); await first.ctx.fiber.dispose(); }
  if (second) { await second.plugin.dispose(); await second.ctx.fiber.dispose(); }
  rmSync(prefix, { recursive: true, force: true });
}
