// Isolated React browser regression. It never connects to the installed DSH or task store.
// Pass a directory containing React, React DOM and optionally Playwright dependencies.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const deps = resolve(process.argv[2] || root);
const requireDeps = createRequire(join(deps, 'package.json'));
const requireHarness = createRequire(join(root, 'harness/tda-harness/package.json'));
const { build } = requireHarness('esbuild');
let playwright;
try { playwright = requireDeps('playwright'); }
catch {
  const fallback = process.env.USERPROFILE && join(process.env.USERPROFILE,
    '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
  if (!fallback) throw Error('Install Playwright in the supplied dependency directory.');
  playwright = await import(pathToFileURL(fallback).href);
}
const code = `
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { PlanEditor, homeStyle } from '${join(root, 'bundles/dsh-tda-harness/overview.ts').replaceAll('\\', '/')}';
import { Orchestration, orchestrationStyle } from '${join(root, 'bundles/dsh-tda-harness/orchestration.ts').replaceAll('\\', '/')}';
import { workspaceStyle } from '${join(root, 'bundles/dsh-tda-harness/workspace-style.ts').replaceAll('\\', '/')}';
window.ui = createRoot(document.getElementById('root'));
window.calls = []; window.completed = []; window.previewCalls = 0;
window.renderPlan = (mode = 'manual') => {
 window.ui.render(h('div', {className:'tda-app'},
 h('style', null, '.tda-app{container-type:inline-size}.tda-app *{box-sizing:border-box}'+workspaceStyle+homeStyle),
 h(PlanEditor,{key:mode,scope:'isolated-browser',previewKey:'fixture',initialExecution:mode,writable:true,
 submit:async body=>{window.calls.push(body);return body.action==='goal'?{goalId:'g1'}:{goalId:'g1',taskId:'t'+window.calls.length}},
 close:()=>{},done:(...args)=>window.completed.push(args)})));
};
window.renderOrchestration = () => {
 window.ui.render(h('div',{className:'tda-app'},h('style',null,workspaceStyle+orchestrationStyle),
 h(Orchestration,{data:{version:1,provider:'scripted-spawn',healthy:true,durable:true,startsAgent:false,plans:[{
 id:'fixture-plan',goalId:'g1',objective:'浏览器隔离目标',revision:0,createdAt:1,status:'prepared',stale:true,
 fingerprint:'x',independent:0,completed:0,reasons:['任务、验收标准或执行策略已变化，需要重新准备。'],
 steps:[{taskId:'t1',role:'sidekick',revision:0,subject:'证据',blockedBy:[]}]
 }]},goals:[{goalId:'g1',objective:'浏览器隔离目标'}],tasks:[],submit:async b=>{window.calls.push(b);return {goalId:'g1'}},
 writable:true,pending:false,demo:false,initialGoal:'',open:()=>{},newPlan:()=>{}})));
};
window.fetch = async (_, init) => {
 const body = JSON.parse(init.body);window.previewCalls++;
 const depth=[],layers=[];body.steps.forEach((step,i)=>{depth[i]=step.after.reduce((max,p)=>Math.max(max,depth[p]+1),0);(layers[depth[i]]??=[]).push(i)});
 return {ok:true,json:async()=>({preview:{provider:'scripted-spawn',layers,total:body.steps.length,independent:layers[0].length,
 parallelLimit:3,roles:[{role:'sidekick',maxParallel:3,sandbox:'read-only'},{role:'lead',maxParallel:3,sandbox:'workspace-write'}],
 missingCapabilities:[],startsAgent:false,requiresApproval:true}})};
};
window.renderPlan();
`;
const bundle = await build({ stdin: { contents: code, resolveDir: root, loader: 'ts' }, bundle: true, write: false,
  platform: 'browser', format: 'iife', alias: { react: requireDeps.resolve('react'), 'react-dom/client': requireDeps.resolve('react-dom/client') } });
const server = createServer((req, res) => {
  if (req.url === '/ui.js') { res.setHeader('Content-Type', 'text/javascript'); res.end(bundle.outputFiles[0].text); }
  else { res.setHeader('Content-Type', 'text/html; charset=utf-8'); res.end('<!doctype html><html><body style="margin:0;font-family:system-ui"><div id="root"></div><script src="/ui.js"></script></body></html>'); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await playwright.chromium.launch({ headless: true, ...(process.env.TDA_UI_BROWSER ? { executablePath: process.env.TDA_UI_BROWSER } : { channel: 'chrome' }) });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 960 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.getByRole('button', { name: '试排并行示例', exact: true }).click();
  await page.getByRole('button', { name: '预览 Agent 协作', exact: true }).click();
  await page.getByText('按策略首批最多 2 步。', { exact: true }).waitFor();
  await page.getByRole('button', { name: '定位第 3 步 汇总两项结果，等待 1、2', exact: true }).click();
  assert.equal(await page.getByRole('textbox', { name: '步骤 3', exact: true }).evaluate(el => el === document.activeElement), true);
  await page.getByRole('checkbox', { name: '第 2 步等待第 1 步 核对全新安装记录', exact: true }).check();
  assert.equal(await page.getByRole('button', { name: '收起协作预览', exact: true }).count(), 0);
  await page.getByRole('button', { name: '预览 Agent 协作', exact: true }).click();
  await page.getByText('按策略首批最多 1 步。', { exact: true }).waitFor();
  await page.getByRole('radio', { name: /Agent 协作准备/ }).check();
  assert.equal(await page.getByRole('combobox', { name: '协作角色', exact: true }).count(), 3);
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => ({ width: innerWidth, scroll: document.documentElement.scrollWidth,
    elements: [...document.querySelectorAll('*')].filter(el => el.getBoundingClientRect().right > innerWidth + 1).map(el => [el.tagName, el.className, Math.round(el.getBoundingClientRect().right)]).slice(0,20) }));
  assert.equal(overflow.scroll <= overflow.width, true, JSON.stringify(overflow));
  await page.getByRole('button', { name: '退出试排，填写需求', exact: true }).click();
  assert.equal(await page.evaluate(() => window.calls.length), 0);
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  await page.evaluate(async () => { window.renderPlan('agents'); await new Promise(requestAnimationFrame); await new Promise(requestAnimationFrame); });
  await page.getByRole('textbox', { name: '需求描述', exact: true }).fill('收集安装记录；核对升级路径；汇总证据');
  await page.getByRole('button', { name: '整理为计划', exact: true }).click();
  assert.equal(await page.getByRole('combobox', { name: '协作角色', exact: true }).count(), 3, await page.locator('body').innerText());
  await page.getByRole('combobox', { name: '协作角色', exact: true }).nth(2).selectOption('lead');
  await page.getByRole('button', { name: '建立 3 项任务与编排准备单', exact: true }).click();
  await page.waitForFunction(() => window.completed.length === 1);
  const result = await page.evaluate(() => ({ calls:window.calls, completed:window.completed, storage:localStorage.length }));
  assert.deepEqual(result.calls.map(b => b.action), ['goal','create','create','create','prepare-orchestration']);
  assert.equal(result.calls[4].steps[2].role, 'lead');
  assert.equal(result.completed[0][2], true);
  assert.equal(result.storage, 0);
  await page.evaluate(() => window.renderOrchestration());
  await page.getByText('版本已变化', { exact: true }).waitFor();
  await page.getByText('核对任务分工与保存版本', { exact: true }).click();
  await page.getByRole('button', { name: '撤回准备单', exact: true }).click();
  await page.waitForFunction(() => window.calls.some(b => b.action === 'cancel-orchestration'));
  assert.deepEqual(await page.evaluate(() => window.calls.at(-1)), { action:'cancel-orchestration',planId:'fixture-plan',revision:0 });
  assert.deepEqual(errors, []);
  console.log('PASS native React UI regression, including graph focus, invalidation, parallelism, role selection, narrow layout, trial isolation, publishing and withdrawal');
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
