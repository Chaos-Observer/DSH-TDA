import {inspectSuite,checkProject} from './project-suite.ts'
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,realpath,lstat,readFile,writeFile,rename,unlink} from 'node:fs/promises';
import {join} from 'node:path';
import type {SourceBatchView,SourceBatchFile} from '../../../bundles/dsh-tda-harness/source-domain.ts';
import {DesktopInputError as InputError} from './desktop-input.ts';
import {sourceChange,sourcePath,verifySourceCopy,sourceCopyUnchanged,pendingSource,readBatchSuite,type SourceContext} from './source-change.ts';

import {runSourceTest} from './source-test.ts';

const fail=(message:string):never=>{throw new InputError(message)};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const key=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
type Manifest=Pick<SourceBatchView,'suite'> & {context:SourceContext;files:SourceBatchFile[];at:number;nonce:string};
type RecordState={state:Exclude<SourceBatchView['state'],'preview'>|'running'|'rolling-back';files:SourceBatchFile[];message?:string};
function identity(root:string,path:string) {
  const full=sourcePath(root,path);
  return process.platform==='win32'?full.toLowerCase():full;
}
function orderedFiles(root:string,value:unknown) {
  if(!Array.isArray(value)||value.length<2||value.length>4)return fail('批量修改需要选择 2 至 4 个文件。');
  const entries=value.map(v=>{
    if(!v||typeof v!=='object'||Array.isArray(v))return fail('请填写有效的文件清单。');
    const item=v as Record<string,unknown>;
    if(item.testPath||item.trustedTest)return fail('批量模式仅执行基础检查，选定的单文件测试请在单文件模式运行。');
    const path=typeof item.path==='string'?item.path:fail('请填写文件路径。');
    sourcePath(root,path);
    const deps=item.dependsOn??[];
    if(!Array.isArray(deps)||deps.length>3||deps.some(d=>typeof d!=='string'))return fail('文件依赖必须是最多三项路径。');
    return {path,from:item.from,to:item.to,expected:item.expected,dependsOn:deps as string[]};
  });
  const byPath=new Map(entries.map(item=>[identity(root,item.path),item]));
  if(byPath.size!==entries.length)return fail('同一个文件不能在批次中重复，包括大小写别名。');
  const visiting=new Set<string>(),seen=new Set<string>(),ordered:typeof entries=[];
  const visit=(id:string)=>{
    if(visiting.has(id))return fail('批量修改存在循环依赖。');
    if(seen.has(id))return;
    const item=byPath.get(id)??fail('批量修改依赖了未选择的文件。');
    visiting.add(id);
    for(const dep of item.dependsOn)visit(identity(root,dep));
    visiting.delete(id);seen.add(id);ordered.push(item);
  };
  for(const id of byPath.keys())visit(id);
  return ordered;
}
async function safeRead(file:string,max=8*1024*1024) {
  const stat=await lstat(file);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>max)return fail('批次记录不可读取，已暂停文件操作。');
  return readFile(file,'utf8');
}
async function optional(file:string) {
  try{return await safeRead(file)}catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return;throw e}
}
async function atomic(file:string,data:unknown) {
  const temp=file+'.'+randomUUID()+'.tmp';
  await writeFile(temp,JSON.stringify(data),{flag:'wx',encoding:'utf8',mode:0o600,flush:true});
  await rename(temp,file);
}
async function locations(ctx:SourceContext) {
  const storage=await realpath(ctx.directory),dir=join(storage,'source-batches');
  await mkdir(dir,{recursive:true,mode:0o700});
  if((await lstat(dir)).isSymbolicLink()||await realpath(dir)!==dir)return fail('批次记录目录不可用。');
  return {
    dir,active:join(dir,hash(identity(ctx.root,'tda-batch-lock.txt'))+'.active'),
    latest:join(dir,hash(JSON.stringify([ctx.root,ctx.goalId,ctx.taskId,ctx.sessionId]))+'.latest')
  };
}
async function readToken(file:string) {
  const raw=await optional(file);
  if(raw===undefined)return;
  const item=JSON.parse(raw);
  if(!key(item.token))return fail('批次索引损坏，已暂停文件操作。');
  return item.token as string;
}
async function loadManifest(dir:string,token:unknown,ctx:SourceContext):Promise<Manifest> {
  if(!key(token))return fail('请先检查完整批次。');
  const raw=await safeRead(join(dir,token+'.json'));
  if(hash(raw)!==token)return fail('批次快照完整性检查失败。');
  const m:Manifest=JSON.parse(raw);
  if(!m.context||['root','directory','goalId','taskId','sessionId'].some(k=>m.context[k as keyof SourceContext]!==ctx[k as keyof SourceContext])||
     !Array.isArray(m.files)||m.files.length<2||m.files.length>4)return fail('批次不属于当前任务或项目目录。');
  for(const f of m.files)if(!key(f.token)||typeof f.path!=='string')return fail('批次文件凭据无效。');
  return m;
}
async function state(dir:string,token:string):Promise<RecordState|undefined> {
  const raw=await optional(join(dir,token+'.state'));
  if(raw===undefined)return;
  const envelope=JSON.parse(raw);
  if(!envelope.record||envelope.checksum!==hash(JSON.stringify(envelope.record))||
     !['running','rolling-back','applied','rolled-back','partial','retained'].includes(envelope.record.state)||
     !Array.isArray(envelope.record.files))return fail('批次进度损坏，已暂停文件操作。');
  return envelope.record;
}
async function saveState(dir:string,token:string,record:RecordState) {
  await atomic(join(dir,token+'.state'),{record,checksum:hash(JSON.stringify(record))});
}
const view=(m:Manifest,token:string,s?:RecordState):SourceBatchView=>({
  root:m.context.root,token,...(m.suite?{suite:m.suite}:{}),at:m.at,files:s?.files??m.files,
  state:s?(s.state==='running'||s.state==='rolling-back'?'interrupted':s.state):'preview',
  ...(s?.message?{message:s.message}:{})
});
export async function assertNoSourceBatch(ctx:SourceContext) {
  const p=await locations(ctx);
  if(await readToken(p.active))return fail('此项目有未核实批次，请先打开批量修改并核对最近批次。');
}
export async function sourceBatch(ctx:SourceContext,cmd:Record<string,unknown>,valid:()=>boolean):Promise<SourceBatchView> {
  try{
    if(!valid())return fail('当前任务或项目关联已变化，已停止文件操作。');
    const p=await locations(ctx),action=cmd.action;
    const active=await readToken(p.active);
    if(action==='source-batch-preview') {
      if(active)return fail('此项目有未核实批次，请先核对最近批次。');
      const entries=orderedFiles(ctx.root,cmd.files),files:SourceBatchFile[]=[];
      for(const item of entries) {
        const result=await sourceChange(ctx,{...item,action:'source-preview'},valid,true);
        files.push({...result.change!,dependsOn:item.dependsOn});
      }
      if(!valid())return fail('任务已变化，请重新检查批次。');
      const m:Manifest={context:ctx,at:Date.now(),nonce:randomUUID(),files};
      if(cmd.projectScan===true){
        const {stamp,tests,copies}=await inspectSuite(ctx,files)
        if(!valid())return fail('任务已变化。')
        return {state:'preview',token:'',files,root:ctx.root,at:m.at,discovery:{stamp,tests,paths:copies.map(c=>c.path)}}
      }
      if(cmd.projectStamp!==undefined){
        if(cmd.testPath||cmd.trustedTest!==true)return fail('请核对并信任本次扫描的文件。')
        m.suite=await checkProject(ctx,files,cmd.projectStamp,valid)
      }else if(cmd.testPath!==undefined&&cmd.testPath!==''){
        if(typeof cmd.testPath!=='string'||cmd.trustedTest!==true)return fail('请确认所选测试和所有副本可信。');
        const test=await readBatchSuite(ctx,cmd.testPath);
        if(!valid())return fail('任务已变化，请重新检查批次。');
        const check=await runSourceTest(files[0]!.path,files[0]!.after,cmd.testPath,test.text,files.slice(1));
        if(!valid()||(await readBatchSuite(ctx,cmd.testPath)).stamp!==test.stamp)return fail('测试或任务已变化，请重新检查批次。');
        m.suite={path:cmd.testPath,stamp:test.stamp,check};
      }
      const raw=JSON.stringify(m),token=hash(raw);
      await writeFile(join(p.dir,token+'.json'),raw,{flag:'wx',encoding:'utf8',mode:0o600,flush:true});
      await atomic(p.latest,{token});
      return view(m,token);
    }
    if(!['source-batch-history','source-batch-apply','source-batch-recover','source-batch-restore','source-batch-retain'].includes(String(action)))return fail('无效的批次操作。');
    const token=action==='source-batch-history'?(active??await readToken(p.latest)):cmd.token;
    if(action==='source-batch-history'&&!token)return fail('该任务在此项目还没有批次。');
    const m=await loadManifest(p.dir,token,ctx);
    if(!key(token))return fail('批次编号无效。');
    const previous=await state(p.dir,token);
    const terminal=previous && ['applied','rolled-back','retained'].includes(previous.state);
    if(action==='source-batch-history'){
      if(active&&terminal){
        // A crash after durable completion only needs index and lock cleanup.
        await atomic(p.latest,{token});
        await unlink(p.active);
      }
      return view(m,token,previous??(active?{state:'running',files:m.files}:undefined));
    }
    if(cmd.confirmed!==true)return fail('核对全部差异并明确确认后才能操作批次。');
    if(active&&active!==token)return fail('此项目另有未核实批次，已停止操作。');
    if(action==='source-batch-retain'){
      if(active!==token||previous?.state!=='partial'||cmd.reviewedToken!==token)return fail('请逐项核对冲突并确认保留当前内容。');
      for(const f of m.files)if(await pendingSource(ctx,f.path))return fail('文件仍有中断操作，请先核对并恢复。');
      if(!valid())return fail('任务已变化。');
      const kept:RecordState={...previous,state:'retained',message:'已确认保留现场，未完成恢复的文件请按需手工处理。'};
      await saveState(p.dir,token,kept);
      await unlink(p.active);
      return view(m,token,kept);
    }
    if(action==='source-batch-apply'){
      if(active)return fail('此批次已中断，请先核对最近批次。');
      if(previous) {
        if(previous.state==='applied'&&!active)return view(m,token,previous);
        return fail('此批次已经执行或中断，请核对最近批次，重新修改需生成新预览。');
      }
      if(m.context.revision!==ctx.revision)return fail('任务版本已变化，请重新检查批次。');
      // Preflight every file before the first project write.
      for(const file of m.files)await verifySourceCopy(ctx,file.path,file.token,valid);
      if(m.suite&&(!m.suite.check.passed||(m.suite.project?await inspectSuite(ctx,m.files):await readBatchSuite(ctx,m.suite.path)).stamp!==m.suite.stamp))
        return fail('联合测试未通过或测试文件已变化，请重新检查批次。');
      if(!valid())return fail('任务已变化。');
      await writeFile(p.active,JSON.stringify({token}),{flag:'wx',encoding:'utf8',mode:0o600,flush:true});
      await atomic(p.latest,{token});
      let progress:RecordState={state:'running',files:m.files.map(f=>({...f}))};
      await saveState(p.dir,token,progress);
      try{
        for(let i=0;i<m.files.length;i++){
          const f=m.files[i]!;
          const result=await sourceChange(ctx,{action:'source-apply',path:f.path,token:f.token,confirmed:true},valid,true);
          progress.files[i]={...f,...result.change!};
          await saveState(p.dir,token,progress);
        }
        progress={...progress,state:'applied'};
        await saveState(p.dir,token,progress);
      }catch(e){
        return rollback(e instanceof Error?e.message:'批次应用中断');
      }
      await unlink(p.active);
      return view(m,token,progress);
    }
    if(action==='source-batch-recover'&&!active){
      if(terminal)return view(m,token,previous);
      return fail('没有需要恢复的活动批次。');
    }
    if(action==='source-batch-restore'){
      if(!previous||previous.state!=='applied')return fail('只有已应用批次可以整批恢复。');
      if(!active)await writeFile(p.active,JSON.stringify({token}),{flag:'wx',encoding:'utf8',mode:0o600,flush:true});
    }
    if(action==='source-batch-recover'&&terminal){
      await unlink(p.active);
      return view(m,token,previous);
    }
    return rollback('已按确认尝试恢复批次修改前内容。');

    async function rollback(message:string):Promise<SourceBatchView>{
      await atomic(p.latest,{token});
      const files=m.files.map(f=>({...f})),progress:RecordState={state:'rolling-back',files,message};
      await saveState(p.dir,token as string,progress);
      for(let i=files.length-1;i>=0;i--){
        const f=files[i]!;
        try{
          if(!valid())throw new InputError('任务或项目关联已变化。');
          if(await sourceCopyUnchanged(ctx,f.path,f.token).catch(()=>false)){files[i]={...f,state:'cancelled'};continue}
          let result=await sourceChange(ctx,{action:'source-history',path:f.path},valid);
          if(result.change!.token!==f.token)throw new InputError('该文件有其他修改记录，保留现场。');
          if(result.change!.state==='interrupted') result=await sourceChange(ctx,{action:'source-recover',path:f.path,token:f.token,confirmed:true},valid);
          if(result.change!.state==='applied')result=await sourceChange(ctx,{action:'source-restore',path:f.path,token:f.token,confirmed:true},valid);
          if(!['restored','cancelled'].includes(result.change!.state))throw new InputError('文件已外部修改或状态无法核实，保留现场。');
          files[i]={...f,...result.change!};
        }catch(e){files[i]={...f,state:'changed',issue:e instanceof Error?e.message:'无法恢复文件，保留现场。'}}
        await saveState(p.dir,token as string,progress);
      }
      progress.state=files.some(f=>f.issue)?'partial':'rolled-back';
      await saveState(p.dir,token as string,progress);
      if(progress.state==='rolled-back')await unlink(p.active);
      return view(m,token as string,progress);
    }
  }catch(e){
    if(e instanceof InputError)throw e;
    throw new InputError('批次记录或文件不可用。请核对最近批次，未核实前停止其他文件操作。');
  }
}
