import {spawnSync} from 'node:child_process';
import {it,expect,vi} from 'vitest';
import {mkdtemp,mkdir,realpath,writeFile,readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {sourceBatch,assertNoSourceBatch} from '../src/source-batch.ts';
import * as source from '../src/source-change.ts';

async function setup(){
 const root=await realpath(await mkdtemp(join(tmpdir(),'tda-batch-'))),directory=join(root,'db');
 await mkdir(directory);
 await writeFile(join(root,'a.json'),'{"v":"old"}\r\n');
 await writeFile(join(root,'b.json'),'{"v":"old"}\n');
 const ctx={root,directory,goalId:'g',taskId:'t',sessionId:'s',revision:1};
 const files=[{path:'b.json',from:'old',to:'new',expected:'new',dependsOn:['a.json']},{path:'a.json',from:'old',to:'new',expected:'new'}];
 const run=(cmd:Record<string,unknown>,valid=()=>true,context=ctx)=>sourceBatch(context,cmd,valid);
 const preview=()=>run({action:'source-batch-preview',files});
 const apply=(token:string,confirmed=true)=>run({action:'source-batch-apply',token,confirmed});
 const content=(path='a.json')=>readFile(join(root,path),'utf8');
 return {root,ctx,files,run,preview,apply,content};
}
it('persists the ordered batch and requires explicit confirmation, supports replay and whole batch restore',async()=>{
 const x=await setup(),p=await x.preview();
 expect(p.files.map(f=>f.path)).toEqual(['a.json','b.json']);
 expect(p.files[1]?.dependsOn).toEqual(['a.json']);
 expect((await x.run({action:'source-batch-history'})).token).toBe(p.token);
 await expect(x.apply(p.token,false)).rejects.toThrow(/明确确认/);
 expect(await x.content()).toBe('{"v":"old"}\r\n');
 const applied=await x.apply(p.token);
 expect(applied.state).toBe('applied');
 expect(await x.content()).toBe('{"v":"new"}\r\n');
 expect((await x.apply(p.token)).state).toBe('applied');
 const restored=await x.run({action:'source-batch-restore',token:p.token,confirmed:true});
 expect(restored.state).toBe('rolled-back');
 expect(await x.content()).toBe('{"v":"old"}\r\n');
 await expect(x.apply(p.token)).rejects.toThrow(/已经执行/);
 await assertNoSourceBatch(x.ctx);
});
it('preflights all files and all checks before the first project write',async()=>{
 const x=await setup(),p=await x.preview();
 const original=await x.content();
 await writeFile(join(x.root,'b.json'),'external');
 await expect(x.apply(p.token)).rejects.toThrow();
 expect(await x.content()).toBe(original);
 await assertNoSourceBatch(x.ctx);
 const y=await setup(),bad=await y.run({action:'source-batch-preview',files:y.files.map(f=>({...f,expected:'missing'}))});
 await expect(y.apply(bad.token)).rejects.toThrow();
 expect(await y.content()).toContain('old');
});
it.each([
 ['cycle',[{path:'a.json',dependsOn:['b.json']},{path:'b.json',dependsOn:['a.json']}]],
 ['missing',[{path:'a.json',dependsOn:['unknown.json']},{path:'b.json'}]],
 ['type',[{path:'a.json',dependsOn:'b.json'},{path:'b.json'}]],
 ['duplicate',[{path:'a.json'},{path:'a.json'}]],
 ['null',[null,{path:'b.json'}]],
 ['single',[{path:'a.json'}]],
 ['escape',[{path:'../a.json'},{path:'b.json'}]],
])('rejects malformed batch %s',async(_name,files)=>{
 const x=await setup();
 await expect(x.run({action:'source-batch-preview',files})).rejects.toThrow();
});
it('rejects Windows case aliases',async()=>{
 if(process.platform!=='win32')return;
 const x=await setup();
 await expect(x.run({action:'source-batch-preview',files:[x.files[1],{...x.files[1],path:'A.json'}]})).rejects.toThrow();
});
it('binds confirmation to the saved snapshot and task context',async()=>{
 const x=await setup(),p=await x.preview();
 await expect(x.run({action:'source-batch-apply',token:p.token,confirmed:true},()=>true,{...x.ctx,revision:2})).rejects.toThrow(/版本/);
 await expect(x.run({action:'source-batch-apply',token:p.token,confirmed:true},()=>true,{...x.ctx,taskId:'other'})).rejects.toThrow(/不属于/);
 await expect(x.run({action:'source-batch-apply',token:p.token,confirmed:true},()=>false)).rejects.toThrow();
 expect(await x.content()).toContain('old');
});
it.each(['after-first','after-second'])('recovers interruption %s and blocks unrelated writes until recovery',async point=>{
 const x=await setup(),p=await x.preview(),original=source.sourceChange;
 let count=0;
 const spy=vi.spyOn(source,'sourceChange').mockImplementation(async(...args)=>{
  const result=await original(...args);
  if(args[1].action==='source-apply'&&++count===(point==='after-first'?1:2))throw Error('injected after publication');
  return result;
 });
 try{
  const result=await x.apply(p.token);
  expect(result.state).toBe('rolled-back');
  expect(await x.content()).toContain('old');
  expect(await x.content('b.json')).toContain('old');
 }finally{spy.mockRestore()}
});
it('reports rollback failure, keeps a durable block, and preserves external edits',async()=>{
 const x=await setup(),p=await x.preview(),original=source.sourceChange;
 const spy=vi.spyOn(source,'sourceChange').mockImplementation(async(...args)=>{
  if(args[1].action==='source-apply'&&args[1].path==='b.json'){
   await writeFile(join(x.root,'a.json'),'external edit');
   throw Error('injected conflict');
  }
  return original(...args);
 });
 let result;
 try{result=await x.apply(p.token)}finally{spy.mockRestore()}
 expect(result.state).toBe('partial');
 expect(result.files.find(f=>f.path==='a.json')?.issue).toBeTruthy();
 await expect(assertNoSourceBatch(x.ctx)).rejects.toThrow();
 const history=await x.run({action:'source-batch-history'});
 expect(history.state).toBe('partial');
 const recovered=await x.run({action:'source-batch-recover',token:p.token,confirmed:true});
 expect(recovered.state).toBe('partial');
 expect(await x.content()).toBe('external edit');
});
it('rejects a changed manifest and corrupted progress',async()=>{
 const x=await setup(),p=await x.preview(),dir=join(x.ctx.directory,'source-batches');
 await writeFile(join(dir,p.token+'.json'),'{}');
 await expect(x.apply(p.token)).rejects.toThrow(/完整性/);
 const y=await setup(),q=await y.preview();
 await y.apply(q.token);
 const progress=join(y.ctx.directory,'source-batches',q.token+'.state');
 const raw=await readFile(progress,'utf8');
 await writeFile(progress,raw.replace('applied','partial'));
 await expect(y.run({action:'source-batch-history'})).rejects.toThrow(/损坏/);
 expect((await readdir(dir)).length).toBeGreaterThan(0);
});

it('binds a joint test to all candidates and rejects stale tests and single-file submission',async()=>{
 const x=await setup(),testPath='pair.test.cjs',path=join(x.root,testPath);
 const cmd={action:'source-batch-preview',files:x.files,testPath,trustedTest:true};
 const suite="require('node:test')('pair',()=>require('node:assert/strict').equal(require('./a.json').v+require('./b.json').v,'newnew'))";
 await writeFile(path,suite.replace('newnew','oldnew'));
 await expect(x.run({...cmd,trustedTest:false})).rejects.toThrow();
 const failed=await x.run(cmd);
 expect(failed.suite?.check.passed).toBe(false);
 await expect(x.apply(failed.token)).rejects.toThrow(/联合测试/);
 await expect(source.sourceChange(x.ctx,{action:'source-apply',confirmed:true,path:'a.json',token:failed.files[0]!.token},()=>true)).rejects.toThrow(/整批/);
 await writeFile(path,suite);
 const ok=await x.run(cmd);
 expect(ok.suite?.check.passed,ok.suite?.check.detail).toBe(true);
 await writeFile(path,suite+'\n');
 await expect(x.apply(ok.token)).rejects.toThrow(/联合测试/);
 expect(await x.content()).toContain('old');
 expect((await x.apply((await x.run(cmd)).token)).state).toBe('applied');
},30000);

it.each(['first','second','pending','complete','restoring','restored','external'])('recovers after process exit at %s',async phase=>{
 const x=await setup(),{token}=await x.preview();
 const restore=phase.startsWith('restor');
 if(restore)await x.apply(token);
 const cmd={action:restore?'source-batch-restore':'source-batch-apply',token,confirmed:true};
 const child=spawnSync(process.execPath,['--experimental-strip-types','--input-type=module','-e',`
   import fs from 'node:fs/promises';
   import {syncBuiltinESMExports} from 'node:module';
   const [phase,ctx,cmd,url]=process.argv.slice(1);
   let writes=0;
   for(const name of ['rename','writeFile']){
    const original=fs[name];
    fs[name]=async(...args)=>{
     const result=await original(...args);
     if(name==='writeFile'&&args[0].endsWith('.pending')&&phase==='pending')process.exit(73);
     if(name==='rename'&&args[1].endsWith('.current')&&++writes===(phase==='second'?2:1)&&!['complete','restored','external'].includes(phase))process.exit(73);
     if(name==='rename'&&args[1].endsWith('.state')){
       const {record}=JSON.parse(await fs.readFile(args[1],'utf8'));
       if((phase==='complete'&&record.state==='applied')||(phase==='restored'&&record.state==='rolled-back')||
          (phase==='external'&&record.files[0].state==='applied'))process.exit(73);
     }
     return result;
    };
   }
   syncBuiltinESMExports();
   const {sourceBatch}=await import(url);
   await sourceBatch(JSON.parse(ctx),JSON.parse(cmd),()=>true);
 `,phase,JSON.stringify(x.ctx),JSON.stringify(cmd),new URL('../src/source-batch.ts',import.meta.url).href],
 {encoding:'utf8',timeout:10000,windowsHide:true});
 expect(child.status,child.stderr).toBe(73);
 await expect(assertNoSourceBatch(x.ctx)).rejects.toThrow();
 const history=await x.run({action:'source-batch-history'});
 expect(history.state).toBe(phase==='complete'?'applied':phase==='restored'?'rolled-back':'interrupted');
 if(phase==='external')await writeFile(join(x.root,'a.json'),'external');
 const result=await x.run({action:'source-batch-recover',token,confirmed:true});
 if(phase==='external'){
   expect(result.state).toBe('partial');
   const retain={action:'source-batch-retain',token,confirmed:true};
   await expect(x.run(retain)).rejects.toThrow();
   expect((await x.run({...retain,reviewedToken:token})).state).toBe('retained');
   expect(await x.content()).toBe('external');
 }else{
   expect(result.state).toBe(phase==='complete'?'applied':'rolled-back');
   for(const f of ['a.json','b.json']){
    expect(await x.content(f)).toContain(phase==='complete'?'new':'old');
    expect(await source.pendingSource(x.ctx,f)).toBeUndefined();
   }
 }
 await assertNoSourceBatch(x.ctx);
 if(phase!=='complete')await expect(x.apply(token)).rejects.toThrow();
},20000);
