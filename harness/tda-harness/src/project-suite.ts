import {createHash} from 'node:crypto'
import {readdir,realpath,lstat} from 'node:fs/promises'
import {join,posix} from 'node:path'
import {readBatchSuite,type SourceContext} from './source-change.ts'
import {runSourceTest} from './source-test.ts'
import {DesktopInputError as InputError} from './desktop-input.ts'
import type {SourceBatchFile,SourceCheck} from '../../../bundles/dsh-tda-harness/source-domain.ts'

const test=/\.(test|spec)\.[cm]?js$/i
const js=/\.[cm]?js$/i
export async function inspectSuite(ctx:SourceContext,files:readonly Pick<SourceBatchFile,'path'|'after'>[]){
  const tree=new Set<string>()
  const storage=await realpath(ctx.directory)
  let count=0
  async function visit(folder:string,depth:number):Promise<void>{
    const absolute=join(ctx.root,folder)
    if(absolute===storage||depth>12||await realpath(absolute)!==absolute||(await lstat(absolute)).isSymbolicLink())
      throw new InputError('无法确认扫描范围，请选择单个测试。')
    for(const entry of await readdir(absolute,{withFileTypes:true})){
      if(entry.name.startsWith('.')||/^(node_modules|dist|build|coverage|vendor|out)$/i.test(entry.name))continue
      if(++count>2500)throw new InputError('项目超过 2500 个条目，请选择单个测试。')
      const name=posix.join(folder,entry.name)
      if(join(ctx.root,name)===storage)continue
      if(entry.isSymbolicLink())throw new InputError('测试范围内存在链接，请改用单文件测试。')
      if(entry.isDirectory())await visit(name,depth+1)
      if(entry.isFile())tree.add(name)
    }
  }
  await visit('',0)
  const tests=[...tree].filter(p=>test.test(p)).sort()
  if(!tests.length||tests.length>6)throw new InputError('项目模式支持 1 至 6 个 Node 测试文件，请检查数量或指定单项。')
  if(files.some(f=>test.test(f.path)))throw new InputError('不能在同一批中修改用于验证的测试。')
  const sources=new Map<string,{path:string;after:string;stamp:string}>()
  let bytes=0
  async function load(path:string):Promise<void>{
    if(sources.has(path))return
    if(sources.size>=100)throw new InputError('测试依赖超过 100 个文件。')
    const original=await readBatchSuite(ctx,path)
    const after=files.find(f=>f.path===path)?.after??original.text
    if((bytes+=Buffer.byteLength(after))>2*1024*1024)throw new InputError('测试副本超过 2 MiB。')
    sources.set(path,{path,after,stamp:original.stamp})
    if(!js.test(path))return
    for(const match of after.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)){
      const dep=posix.normalize(posix.join(posix.dirname(path),match[1]!))
      if(dep.startsWith('../')||dep.includes('\\'))throw new InputError('本地依赖必须位于项目中。')
      const entry=[dep,dep+'.js',dep+'.json',dep+'/index.js',dep+'/index.json'].find(d=>tree.has(d))
      if(!entry)throw new InputError('静态依赖未找到，请核对 '+path)
      await load(entry)
    }
  }
  for(const name of [...tests,...files.map(f=>f.path)])await load(name)
  for(const path of [...sources.keys()]){
    for(let folder=posix.dirname(path);;folder=posix.dirname(folder)){
      const pkg=posix.join(folder,'package.json')
      if(tree.has(pkg))await load(pkg)
      if(folder==='.')break
    }
  }
  const copies=[...sources.values()]
  const stamp=createHash('sha256').update(JSON.stringify([ctx.taskId,ctx.revision,tests,copies])).digest('hex')
  return {stamp,tests,copies}
}

export async function checkProject(ctx:SourceContext,files:SourceBatchFile[],expected:unknown,valid:()=>boolean){
  const {stamp,tests,copies}=await inspectSuite(ctx,files)
  if(stamp!==expected||!valid())throw new InputError('测试范围或版本有变化，请重新扫描。')
  const checks:SourceCheck[]=[]
  for(let i=0;i<tests.length;i+=2){
    if(!valid())throw new InputError('任务已变化，停止后续测试。')
    checks.push(...await Promise.all(tests.slice(i,i+2).map(async name=>{
      const suite=copies.find(c=>c.path===name)!
      const rest=copies.filter(c=>c!==suite)
      return runSourceTest(rest[0]!.path,rest[0]!.after,name,suite.after,rest.slice(1))
    })))
  }
  if(!valid()||(await inspectSuite(ctx,files)).stamp!==stamp)throw new InputError('测试期间项目有变化，请重新扫描。')
  return {path:'项目 Node 测试',project:true,stamp,check:{name:'Node 项目回归',passed:checks.every(c=>c.passed),
    detail:checks.map(c=>(c.passed?'通过':'失败')+' · '+c.name+'\n'+c.detail).join('\n')}}
}
