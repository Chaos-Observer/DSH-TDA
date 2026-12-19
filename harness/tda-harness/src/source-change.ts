import {runSourceTest} from './source-test.ts';
import { createHash, randomUUID } from 'node:crypto';
import { join, resolve, isAbsolute, parse, dirname, sep, basename } from 'node:path';
import { lstat, realpath, mkdir, readFile, open, writeFile, rename, link, unlink, mkdtemp, rmdir } from 'node:fs/promises';
import { Script } from 'node:vm';
import type { SourceCheck, SourceView } from '../../../bundles/dsh-tda-harness/source-domain.ts';
import { DesktopInputError as InputError } from './desktop-input.ts';

const fail = (message:string):never=>{ throw new InputError(message); };
const digest=(text:string)=>createHash('sha256').update(text).digest('hex');
const conflict=()=>fail('文件已经变化，已停止操作。请重新核对项目文件。');
const maxBytes=128*1024;
export type SourceContext = { root:string; directory:string; goalId:string; taskId:string; sessionId:string; revision:number };
type Archive = {batchOnly?:boolean} & SourceContext & Pick<SourceView, "suite"> & { path:string; before:string; after:string; stamp:string; at:number; checks:SourceCheck[]; nonce:string };
function fileName(root:string, path:unknown, data=false) {
  if (!isAbsolute(root) || resolve(root)===parse(root).root || root.startsWith('\\\\') ||
    typeof path!=='string' || path.length>200 || !(data&&/\.csv$/i.test(path)) && !/\.(?:js|cjs|json|ts|mjs|css|html|md|txt)$/i.test(path) ||
    path.split('/').some(part=>!part || /^[. ]|[. ]$|[<>:"\\|?*\x00-\x1f]/.test(part) ||
      /^(?:node_modules|con|aux|prn|nul|com\d|lpt\d)(?:\.|$)/i.test(part))) {
    return fail('请输入项目内已有的相对文件路径，子目录用 / 分隔。');
  }
  return join(root,path);
}

async function inspect(root:string,path:string,links=1n,data=false) {
  const file=fileName(root,path,data);
  if (await realpath(root)!==root || (await lstat(root)).isSymbolicLink()) return conflict();
  let parent=root;
  for (const part of path.split('/').slice(0,-1)) {
    parent=join(parent,part);
    const dir=await lstat(parent);
    if (dir.isSymbolicLink() || !dir.isDirectory() || await realpath(parent)!==parent) return conflict();
  }
  const stat=await lstat(file,{bigint:true});
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==links || stat.size>maxBytes ||
      await realpath(file)!==file) return fail('仅支持 128 KiB 以内、无链接的普通文本文件。');
  const handle=await open(file,'r');
  try {
    const actual=await handle.stat({bigint:true});
    if (actual.ino!==stat.ino || actual.dev!==stat.dev || actual.size!==stat.size || actual.nlink!==links) return conflict();
    const buffer=Buffer.alloc(Number(stat.size)+1);
    const {bytesRead}=await handle.read(buffer,0,buffer.length,0);
    const final=await handle.stat({bigint:true});
    if (bytesRead!==Number(stat.size) || final.mtimeNs!==stat.mtimeNs) return conflict();
    const bytes=buffer.subarray(0,bytesRead);
    const text=bytes.toString('utf8');
    if (text.includes('\0') || !Buffer.from(text).equals(bytes)) return fail('仅支持 UTF-8 文本。');
    return {text,mode:Number(stat.mode&0o777n),stamp:digest([stat.dev,stat.ino,stat.mtimeNs,stat.mode,digest(text)].join('/'))};
  } finally { await handle.close(); }
}

function testCopy(path:string,text:string,expected:string) {
  const checks:SourceCheck[]=[];
  const check=(name:string,run:()=>void)=>{
    try { run(); checks.push({name,passed:true,detail:'通过'}); }
    catch(e) { checks.push({name,passed:false,detail:e instanceof Error?e.message.slice(0,180):'检查失败'}); }
  };
  if (/\.json$/i.test(path)) check('JSON 解析',()=>{ JSON.parse(text.replace(/^\uFEFF/,'')); });
  if (/\.(js|cjs)$/i.test(path)) check('JavaScript 脚本语法',()=>{ new Script(text); });
  check('验收文本匹配',()=>{if (!text.includes(expected)) throw Error('副本中没有预期文本');});
  return checks;
}

function replacement(text:string,cmd:Record<string,unknown>) {
  const norm=(v:unknown)=>{
    if (typeof v!=='string'||v.length>4000||v.includes('\0')||Buffer.from(v).toString()!==v) return fail('每段内容最多 4000 字，请检查输入。');
    return v.replace(/\r?\n/g,text.includes('\r\n')?'\r\n':'\n');
  };
  const from=norm(cmd.from),to=norm(cmd.to),expected=norm(cmd.expected);
  if (!from.trim()||!expected.trim()||from===to) return fail('请填写原文、不同的新内容和预期文本。');
  const index=text.indexOf(from);
  if (index<0 || index!==text.lastIndexOf(from)) return fail('原文需要在文件中恰好匹配一次，请补充上下文。');
  const after=text.slice(0,index)+to+text.slice(index+from.length);
  if (!after.trim() || Buffer.byteLength(after)>maxBytes) return fail('修改后文件不能为空或超过 128 KiB。');
  return {after,expected};
}

async function loadCopy(location:string,ctx:SourceContext,token:unknown) {
  if (typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token)) return fail('请先选择已核对的副本。');
  const raw=await readFile(join(location,token+'.json'),'utf8');
  if (digest(raw)!==token) return conflict();
  const copy:Archive=JSON.parse(raw);
  if (copy.goalId!==ctx.goalId||copy.taskId!==ctx.taskId||copy.sessionId!==ctx.sessionId||copy.root!==ctx.root) return conflict();
  return copy;
}

type Intent = {
  token:string; path:string; folder:string; original:string; candidate:string;
  state:'applied'|'restored'
};
async function maybeStat(file:string) {
  try { return await lstat(file,{bigint:true}); }
  catch (e) { if ((e as NodeJS.ErrnoException).code!=='ENOENT') throw e; return undefined; }
}
async function readIntent(pending:string) {
  const stats=await maybeStat(pending);
  if (!stats) return;
  if (!stats.isFile() || stats.nlink!==1n || stats.size>4096n) return conflict();
  const item:Intent=JSON.parse(await readFile(pending,'utf8'));
  if (!item || typeof item.folder!=='string' || !/^\.tda-change-[a-zA-Z0-9]{6}$/.test(item.folder) ||
    ![item.token,item.original,item.candidate].every(v=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v)) ||
    (item.state!=='applied' && item.state!=='restored')) return conflict();
  return item;
}
async function receipt(pointer:string,item:Intent) {
  const temp=pointer+'.'+randomUUID();
  await writeFile(temp,JSON.stringify({token:item.token,state:item.state,stamp:item.candidate}),
    {flag:'wx',mode:0o600,flush:true});
  await rename(temp,pointer);
}

// Finish the confirmed write only if the selected file already is our staged inode.
// Before publication the only permitted repair is to put the displaced original back.
async function settle(ctx:SourceContext,item:Intent,pointer:string,pending:string,valid:()=>boolean) {
  const file=fileName(ctx.root,item.path);
  const parent=dirname(file);
  const temp=join(parent,item.folder);
  const saved=join(temp,'original.txt'), staged=join(temp,'candidate.txt');
  if (!valid() || await realpath(parent)!==parent) return conflict();
  const folder=await maybeStat(temp);
  if (folder && (!folder.isDirectory() || folder.isSymbolicLink() || await realpath(temp)!==temp)) return conflict();
  const current=await maybeStat(file);
  const prior=await maybeStat(saved);
  const next=await maybeStat(staged);
  const same=(other:typeof current)=>!!other && !!current && other.dev===current.dev && other.ino===current.ino;
  const double=same(prior)||same(next);
  if (prior && (await inspect(temp,'original.txt',same(prior)?2n:1n)).stamp!==item.original) return conflict();
  if (next && (await inspect(temp,'candidate.txt',same(next)?2n:1n)).stamp!==item.candidate) return conflict();
  const stamp=current?(await inspect(ctx.root,item.path,double?2n:1n)).stamp:undefined;
  if (!valid()) return conflict();
  if (!current) {
    if (!prior || !next) return conflict();
    await link(saved,file);
  } else if (stamp!==item.original && stamp!==item.candidate) return conflict();
  const committed=stamp===item.candidate;
  if (committed) await receipt(pointer,item);
  if (next) await unlink(staged);
  if (prior) await unlink(saved);
  if ((await inspect(ctx.root,item.path)).stamp!==(committed?item.candidate:item.original)) return conflict();
  if (folder) await rmdir(temp).catch(()=>{});
  await unlink(pending);
  return committed;
}

async function publish(ctx:SourceContext,path:string,stamp:string,text:string,valid:()=>boolean,
  pointer:string,pending:string,token:string,state:Intent['state']) {
  const file=fileName(ctx.root,path);
  const original=await inspect(ctx.root,path);
  if (original.stamp!==stamp) return conflict();
  const temp=await mkdtemp(join(dirname(file),'.tda-change-'));
  const staged=join(temp,'candidate.txt'),saved=join(temp,'original.txt');
  let logged=false;
  try {
    await writeFile(staged,text,{flag:'wx',mode:original.mode,flush:true});
    const candidate=await inspect(temp,'candidate.txt');
    if (candidate.text!==text || (await inspect(ctx.root,path)).stamp!==stamp || !valid()) return conflict();
    const item:Intent={token,path,folder:basename(temp),original:stamp,candidate:candidate.stamp,state};
    await writeFile(pending,JSON.stringify(item),{flag:'wx',mode:0o600,flush:true});
    logged=true;
    try {
      await rename(file,saved);
      if ((await inspect(temp,'original.txt')).stamp!==stamp || !valid()) return conflict();
      await link(staged,file);
    } catch (error) {
      // A failed authorization can still roll back our own move.
      await settle(ctx,item,pointer,pending,()=>true);
      throw error;
    }
    if (!await settle(ctx,item,pointer,pending,valid)) return conflict();
  } catch(e) {
    if (logged && await maybeStat(pending)) return fail('文件操作尚未核实，请查看最近修改。已保留现场 '+temp);
    throw e;
  } finally {
    if (!logged) {
      await unlink(staged).catch(()=>{});
      await rmdir(temp).catch(()=>{});
    }
  }
}

export async function sourceChange(ctx:SourceContext,cmd:Record<string,unknown>,valid:()=>boolean,batchOnly=false) {
  try {
    if (!valid()) return conflict();
    const storage=await realpath(ctx.directory);
    const location=join(storage,'source-changes');
    const path=cmd.path;
    const file=fileName(ctx.root,path);
    if (typeof path!=='string'||file.toLowerCase().startsWith(storage.toLowerCase()+sep)) return fail('请选择任务库以外的项目文件。');
    await mkdir(location,{recursive:true,mode:0o700});
    if ((await lstat(location)).isSymbolicLink() || await realpath(location)!==location) return conflict();
    const testFile=async(name:string)=>{
      if(fileName(ctx.root,name).toLowerCase().startsWith(storage.toLowerCase()+sep)) return fail('测试文件必须在任务库之外。');
      return inspect(ctx.root,name);
    };
    const pointer=join(location,digest(JSON.stringify([ctx.goalId,ctx.taskId,ctx.sessionId,ctx.root,path]))+'.current');
    const pending=join(location,digest(process.platform==='win32'?file.toLowerCase():file)+'.pending');
    const intent=await readIntent(pending);
    if (intent) {
      if (cmd.action!=='source-history' && cmd.action!=='source-recover') return fail('上一次修改中断，请先查看最近修改。');
      const copy=await loadCopy(location,ctx,intent.token);
      if (intent.path!==path || copy.path!==path) return conflict();
      const view={root:ctx.root,path,token:intent.token,before:copy.before,after:copy.after,checks:copy.checks,at:copy.at,...(copy.suite?{suite:copy.suite}:{})};
      if (cmd.action==='source-history') return {goalId:ctx.goalId,change:{...view,state:'interrupted'} satisfies SourceView};
      if (cmd.confirmed!==true || cmd.token!==intent.token) return conflict();
      const done=await settle(ctx,intent,pointer,pending,valid);
      const state=done?intent.state:intent.state==='applied'?'cancelled':'applied';
      return {goalId:ctx.goalId,change:{...view,state} satisfies SourceView};
    }
    if (cmd.action==='source-recover') return fail('没有待恢复的操作，请刷新记录。');
    const current=await inspect(ctx.root,path);
    if (cmd.action==='source-preview') {
      const {after,expected}=replacement(current.text,cmd);
      const checks=testCopy(path,after,expected);
      const copy:Archive={...ctx,batchOnly,path,before:current.text,after,checks,stamp:current.stamp,at:Date.now(),nonce:randomUUID()};
      if (cmd.testPath!==undefined && cmd.testPath!=='') {
        if (typeof cmd.testPath!=='string' || cmd.trustedTest!==true) return fail('请确认所选测试及源码可信。');
        const suite=await testFile(cmd.testPath);
        if (!valid()) return conflict();
        copy.suite={path:cmd.testPath,stamp:suite.stamp,candidate:digest(after)};
        const result=await runSourceTest(path,after,cmd.testPath,suite.text);
        if (!valid() || (await testFile(cmd.testPath)).stamp!==suite.stamp || (await inspect(ctx.root,path)).stamp!==current.stamp) return conflict();
        checks.push(result);
      }
      const raw=JSON.stringify(copy),token=digest(raw);
      await writeFile(join(location,token+'.json'),raw,{flag:'wx',mode:0o600,flush:true});
      return {goalId:ctx.goalId,change:{root:ctx.root,path,token,before:copy.before,after,checks,at:copy.at,...(copy.suite?{suite:copy.suite}:{}),state:'preview'} satisfies SourceView};
    }
    const readPointer=async()=>{
      const info=await lstat(pointer);
      if (!info.isFile()||info.isSymbolicLink()||info.size>1024) return conflict();
      return JSON.parse(await readFile(pointer,'utf8')) as {token:string;stamp:string;state:'applied'|'restored'};
    };
    const apply=cmd.action==='source-apply';
    const receipt=apply?undefined:await readPointer();
    const token=cmd.action==='source-history'?receipt?.token:cmd.token;
    if (typeof token!=='string') return conflict();
    const copy=await loadCopy(location,ctx,token);
    if (copy.path!==path || (receipt && receipt.token!==token)) return conflict();
    const view={root:ctx.root,path,token,before:copy.before,after:copy.after,checks:copy.checks,at:copy.at,...(copy.suite?{suite:copy.suite}:{})};
    if (cmd.action==='source-history' && receipt) {
      const state=receipt.stamp===current.stamp?receipt.state:'changed';
      return {goalId:ctx.goalId,change:{...view,state} satisfies SourceView};
    }
    if (cmd.confirmed!==true || !copy.checks.every(c=>c.passed)) return fail('必须先通过副本检查并确认操作。');
    if (apply) {
      if (!!copy.batchOnly!==batchOnly) return fail('批次副本只能随整批应用。');
      if (copy.suite && (copy.suite.candidate!==digest(copy.after) || (await testFile(copy.suite.path)).stamp!==copy.suite.stamp))
        return fail('测试文件或副本已变化，请重新执行测试。');
      if (copy.revision!==ctx.revision || current.stamp!==copy.stamp || current.text!==copy.before) return conflict();
    } else if (cmd.action!=='source-restore' || receipt?.state!=='applied' || receipt.stamp!==current.stamp || current.text!==copy.after) return conflict();
    const state:'applied'|'restored'=apply?'applied':'restored';
    await publish(ctx,path,current.stamp,apply?copy.after:copy.before,valid,pointer,pending,token,state);
    return {goalId:ctx.goalId,change:{...view,state} satisfies SourceView};
  } catch(e) {
    if (e instanceof InputError) throw e;
    throw new InputError('文件或记录不可用，请核对路径、访问权限和当前文件内容。');
  }
}


export async function pendingSource(ctx:SourceContext,path:string) {
  const file=fileName(ctx.root,path);
  const location=join(await realpath(ctx.directory),'source-changes');
  if ((await lstat(location)).isSymbolicLink() || await realpath(location)!==location) return conflict();
  return readIntent(join(location,digest(process.platform==='win32'?file.toLowerCase():file)+'.pending'));
}

export async function readDataFile(root:string,directory:string,path:string){
  const file=fileName(root,path,true)
  const storage=await realpath(directory)
  if(file.toLowerCase().startsWith(storage.toLowerCase()+sep))return conflict()
  return inspect(root,path,1n,true)
}

export async function readBatchSuite(ctx:SourceContext,path:string) {
  const file=fileName(ctx.root,path);
  if(file.toLowerCase().startsWith((await realpath(ctx.directory)).toLowerCase()+sep)) return conflict();
  return inspect(ctx.root,path);
}

export async function verifySourceCopy(ctx:SourceContext,path:string,token:unknown,valid:()=>boolean) {
  if(!valid()) return conflict();
  if(await pendingSource(ctx,path))return fail('文件有中断操作，请先恢复。');
  const storage=await realpath(ctx.directory), location=join(storage,'source-changes');
  const copy=await loadCopy(location,ctx,token);
  const current=await inspect(ctx.root,path);
  if(!copy.batchOnly || copy.path!==path || copy.revision!==ctx.revision || current.stamp!==copy.stamp ||
     current.text!==copy.before || !copy.checks.every(c=>c.passed)) return conflict();
  if(copy.suite) {
    const suite=await inspect(ctx.root,copy.suite.path);
    if(suite.stamp!==copy.suite.stamp || copy.suite.candidate!==digest(copy.after)) return conflict();
  }
  if(!valid()) return conflict();
}
export async function sourceCopyUnchanged(ctx:SourceContext,path:string,token:string) {
  if(await pendingSource(ctx,path))return false;
  const copy=await loadCopy(join(await realpath(ctx.directory),'source-changes'),ctx,token);
  const current=await inspect(ctx.root,path);
  return copy.path===path && current.stamp===copy.stamp && current.text===copy.before;
}
export function sourcePath(root:string,path:unknown) { return fileName(root,path); }
