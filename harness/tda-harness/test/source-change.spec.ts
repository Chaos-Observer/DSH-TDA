import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,writeFile,link,mkdir,symlink,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {it,expect} from 'vitest';
import {sourceChange} from '../src/source-change.ts';
import {sourceHunk} from '../../../bundles/dsh-tda-harness/source-domain.ts';

async function setup() {
  const root=await realpath(await mkdtemp(join(tmpdir(),'tda-source-test-')));
  const directory=join(root,'task-db');
  await mkdir(directory);
  const ctx={root,directory,goalId:'goal',taskId:'task',sessionId:'session',revision:5};
  const path='settings.json',file=join(root,path);
  const initial='{\r\n  "title": "原始版本"\r\n}\r\n';
  await writeFile(file,initial);
  const update={action:'source-preview',path,from:'原始版本',to:'更新',expected:'更新'};
  const run=(cmd:Record<string,unknown>,context=ctx,valid=()=>true)=>sourceChange(context,cmd,valid);
  const apply=(token:string)=>({action:'source-apply',confirmed:true,path,token});
  return {ctx,initial,path,file,update,run,apply};
}
it('rejects invalid copies, duplicate matches, stale versions and unconfirmed writes',async()=>{
  const {ctx,initial,file,update,run,apply}=await setup();
  const bad=await run({...update,to:'"更新'});
  expect(bad.change.checks.some(c=>!c.passed)).toBe(true);
  await expect(run(apply(bad.change.token))).rejects.toThrow();
  await expect(run({...update,from:'"'})).rejects.toThrow();
  const copy=await run(update);
  expect(sourceHunk(initial,copy.change.after).map(l=>l.kind)).toContain('remove');
  await expect(run({...apply(copy.change.token),confirmed:false})).rejects.toThrow();
  await expect(run(apply(copy.change.token),{...ctx,revision:6})).rejects.toThrow();
  await expect(run(apply(copy.change.token),{...ctx,taskId:'another'})).rejects.toThrow();
  expect(await readFile(file,'utf8')).toBe(initial);
});
it('preserves competing changes on apply and restore, including same-length edits',async()=>{
  const {initial,path,file,update,run,apply}=await setup();
  const first=await run(update);
  const external=initial.replace('原始','外部');
  await writeFile(file,external);
  await expect(run(apply(first.change.token))).rejects.toThrow();
  expect(await readFile(file,'utf8')).toBe(external);
  const second=await run({...update,from:'外部版本'});
  const cmd=apply(second.change.token);
  await run(cmd);
  await expect(run(cmd)).rejects.toThrow();
  await writeFile(file,initial);
  expect((await run({action:'source-history',path})).change.state).toBe('changed');
  await expect(run({...cmd,action:'source-restore'})).rejects.toThrow();
  expect(await readFile(file,'utf8')).toBe(initial);
});
it('rejects parent paths, links, the task store and unapproved file types',async()=>{
  const {ctx,file,update,run}=await setup();
  await link(file,join(ctx.root,'linked.json'));
  await writeFile(join(ctx.directory,'private.json'),'{"key":"原始版本"}');
  await symlink(ctx.directory,join(ctx.root,'linked-dir'),'junction');
  for(const path of ['../settings.json','settings.json','linked.json','linked-dir/private.json','task-db/private.json','C:/Windows/a.js','example.exe']) {
    await expect(run({...update,path})).rejects.toThrow();
  }
});
it('restores the original if eligibility changes while publishing',async()=>{
  const {ctx,file,initial,update,run,apply}=await setup();
  const preview=await run(update);
  let checks=0;
  await expect(run(apply(preview.change.token),ctx,()=>++checks<3)).rejects.toThrow();
  expect(await readFile(file,'utf8')).toBe(initial);
});
it('reports real JS syntax errors without executing the script',async()=>{
  const {ctx,update,run}=await setup();
  await writeFile(join(ctx.root,'check.cjs'),'throw Error("do not execute")');
  const copy=await run({...update,path:'check.cjs',from:'throw',to:'const v =',expected:'const v'});
  expect(copy.change.checks.every(c=>c.passed)).toBe(true);
  const invalid=await run({...update,path:'check.cjs',from:'throw',to:'const =',expected:'const'});
  expect(invalid.change.checks[0]?.passed).toBe(false);
});

async function interrupt(phase:string,undo=false) {
  const rig=await setup();
  const {ctx,update,run,apply}=rig;
  const {change}=await run(update);
  const cmd=apply(change.token);
  if (undo) {
    await run(cmd);
    cmd.action='source-restore';
  }
  // Real process exit skips every finally block. Intercept only the disposable child's filesystem.
  const child=spawnSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',`
    import fs from 'node:fs/promises';
    import {syncBuiltinESMExports} from 'node:module';
    const [phase,ctx,cmd,url]=process.argv.slice(1);
    for (const name of ['rename','link','unlink']) {
      const original=fs[name];
      fs[name]=async(...args)=>{
        const result=await original(...args);
        if ((phase==='displaced' && name==='rename' && args[1].endsWith('original.txt')) ||
          (phase==='published' && name==='link') ||
          (phase==='recorded' && name==='rename' && args[1].endsWith('.current')) ||
          (phase==='cleanup' && name==='unlink' && args[0].endsWith('original.txt'))) process.exit(73);
        return result;
      };
    }
    syncBuiltinESMExports();
    const {sourceChange}=await import(url);
    await sourceChange(JSON.parse(ctx),JSON.parse(cmd),()=>true);
  `,phase,JSON.stringify(ctx),JSON.stringify(cmd),new URL('../src/source-change.ts',import.meta.url).href],
  {encoding:'utf8',timeout:8000,windowsHide:true});
  expect(child.status,child.stderr).toBe(73);
  expect((await run({...cmd,action:'source-history'})).change.state).toBe('interrupted');
  await expect(run(update)).rejects.toThrow();
  const repair={...cmd,action:'source-recover'};
  await expect(run({...repair,confirmed:false})).rejects.toThrow();
  return {...rig,repair,cmd};
}
it.each(['displaced','published','recorded','cleanup'])('recovers a process exit after %s without replaying the write',async phase=>{
  const {repair,run,file,initial,cmd}=await interrupt(phase);
  const result=await run(repair);
  expect(result.change.state).toBe(phase==='displaced'?'cancelled':'applied');
  expect(await readFile(file,'utf8')).toBe(phase==='displaced'?initial:initial.replace('原始版本','更新'));
  await expect(run(repair)).rejects.toThrow();
  if(phase!=='displaced')await run({...cmd,action:'source-restore'});
  expect(await readFile(file,'utf8')).toBe(initial);
});
it('retains a concurrent save across restart and refuses to claim it as a receipt',async()=>{
  const {repair,run,file}=await interrupt('displaced');
  await writeFile(file,'external',{flag:'wx'});
  await expect(run(repair)).rejects.toThrow();
  expect(await readFile(file,'utf8')).toBe('external');
});
it.each(['displaced','published'])('handles interrupted undo at %s',async phase=>{
  const {repair,run,file,initial,cmd}=await interrupt(phase,true);
  expect((await run(repair)).change.state).toBe(phase==='displaced'?'applied':'restored');
  if(phase==='displaced')await run(cmd);
  expect(await readFile(file,'utf8')).toBe(initial);
});

it('runs a selected Node suite against the candidate and invalidates evidence on test edits',async()=>{
  const {run,update,ctx,file,initial,apply,path}=await setup();
  const testPath='release.test.cjs';
  const suite=join(ctx.root,testPath);
  const code="const test=require('node:test');const assert=require('node:assert/strict');test('version',()=>assert.equal(require('./settings.json').title,'更新'));";
  await writeFile(suite,code);
  await expect(run({...update,testPath})).rejects.toThrow();
  const result=await run({...update,testPath,trustedTest:true});
  expect(result.change.checks.at(-1)?.detail).toContain('通过 1 / 1');
  expect(result.change.checks.at(-1)?.passed).toBe(true);
  expect(await readFile(file,'utf8')).toBe(initial);
  await writeFile(suite,code.replace('更新','错误'));
  await expect(run(apply(result.change.token))).rejects.toThrow(/重新执行测试/);
  const failed=await run({...update,testPath,trustedTest:true});
  expect(failed.change.checks.at(-1)?.passed).toBe(false);
  expect(failed.change.checks.at(-1)?.detail).toContain('失败 1');
  await expect(run(apply(failed.change.token))).rejects.toThrow();
  await writeFile(suite,code);
  const valid=await run({...update,testPath,trustedTest:true});
  await run(apply(valid.change.token));
  expect((await run({action:'source-history',path})).change.suite).toEqual(valid.change.suite);
});
it('blocks empty and skipped suites and rejects reading the real workspace from the copy',async()=>{
  const {run,update,ctx,file}=await setup();
  const testPath='check.test.cjs';
  for(const script of ['', "require('node:test').skip('not run',()=>{})", "require('node:test')('outside',()=>require('node:fs').readFileSync("+JSON.stringify(file)+"))"]){
    await writeFile(join(ctx.root,testPath),script);
    const view=await run({...update,testPath,trustedTest:true});
    expect(view.change.checks.at(-1)?.passed).toBe(false);
  }
});
