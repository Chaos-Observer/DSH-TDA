import {execFile} from 'node:child_process';
import {mkdir,mkdtemp,writeFile,rm,realpath} from 'node:fs/promises';
import {join,dirname,basename,isAbsolute} from 'node:path';
import {homedir,tmpdir} from 'node:os';
import type {SourceCheck} from '../../../bundles/dsh-tda-harness/source-domain.ts';
import {DesktopInputError} from './desktop-input.ts';

async function nodeRunner() {
  if (/^node(?:\.exe)?$/i.test(basename(process.execPath))) return process.execPath;
  const paths=[
    ...(process.env.ProgramFiles?[join(process.env.ProgramFiles,'nodejs','node.exe')]:[]),
    join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','node','bin','node.exe')
  ];
  for(const path of paths) {
    if(isAbsolute(path) && await realpath(path).catch(()=>undefined)===path) return path;
  }
  throw new DesktopInputError('未检测到可用的 Node 测试运行器。');
}

export async function runSourceTest(path:string,source:string,testPath:string,test:string,others:readonly {path:string;after:string}[]=[]):Promise<SourceCheck>{
  const inputs=[path,...others.map(f=>f.path)];
  if(!/^[\p{L}\p{N} _./-]+\.(test|spec)\.(mjs|cjs|js)$/iu.test(testPath) ||
      [...inputs,testPath].some(p=>isAbsolute(p)||p.includes('\\')||p.includes(':')||p.split('/').some(x=>!x||x.startsWith('.'))) ||
      inputs.some(p=>p.toLowerCase()===testPath.toLowerCase())) throw new DesktopInputError('请选择独立的 .test 或 .spec 测试文件。');
  const node=await nodeRunner();
  const base=await realpath(tmpdir());
  const dir=await mkdtemp(join(base,'tda-source-check-'));
  const started=Date.now();
  try {
    for(const [name,content] of [[path,source],...others.map(f=>[f.path,f.after] as const),[testPath,test]] as const){
      const file=join(dir,name);
      await mkdir(dirname(file),{recursive:true});
      await writeFile(file,content,{flag:'wx',mode:0o600});
    }
    // Allow for Windows process startup under disk contention while keeping a finite deadline.
    // Import a selected suite directly. The --test CLI otherwise counts a file
    // with no registered tests as a successful synthetic file-level test.
    const driver="import 'node:test'; import {pathToFileURL} from 'node:url'; await import(pathToFileURL(process.argv[1]).href)";
    const result=await new Promise<{ok:boolean;out:string;reason:string}>(resolve=>{
      execFile(node,['--permission','--allow-fs-read='+dir,'--max-old-space-size=96','--test-reporter=tap','--input-type=module','--eval',driver,'./'+testPath],
        {cwd:dir,env:{...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{}),NO_COLOR:'1'},
          windowsHide:true,shell:false,timeout:12000,killSignal:'SIGKILL',maxBuffer:65536,encoding:'utf8'},
        (err,stdout,stderr)=>resolve({ok:!err,out:stdout+'\n'+stderr,reason:err?.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER'?'输出超限':err?.killed?'超过 12 秒时限':err?'执行失败':'已结束'}));
    });
    const count=(key:string)=>Number(new RegExp('^# '+key+' (\\d+)\\s*$','m').exec(result.out)?.[1]??-1);
    const total=count('tests'),pass=count('pass'),failed=count('fail');
    const passed=result.ok && total>0 && total===pass && failed===0 &&
      count('cancelled')===0 && count('skipped')===0 && count('todo')===0;
    const detail=total===0?'没有实际执行测试用例':total>0?'通过 '+Math.max(0,pass)+' / '+total+' · 失败 '+Math.max(0,failed):result.reason+'，缺少测试统计';
    const lines=result.out.replaceAll(dir,'<副本>').split(/\r?\n/).map(s=>s.trim()).filter(s=>/^(not ok|ok |error:|expected:|actual:|Error|TypeError|SyntaxError|node: |# (skipped|todo|cancelled))/.test(s));
    return {name:'Node 测试 · '+testPath,passed,detail:detail+' · '+(Date.now()-started)+' ms\n'+
      (lines.length?lines.join('\n'):result.out.replaceAll(dir,'<副本>').trim()).slice(0,1400)};
  } finally {
    if(dirname(dir)===base && basename(dir).startsWith('tda-source-check-')) await rm(dir,{recursive:true,force:true,maxRetries:2});
  }
}
