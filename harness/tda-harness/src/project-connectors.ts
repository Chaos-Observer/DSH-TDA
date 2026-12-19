import {createHash,randomUUID} from 'node:crypto'
import {join,resolve,parse,sep} from 'node:path'
import {lstat,realpath,mkdir,open,readFile,link,unlink} from 'node:fs/promises'
import {adapters,validBinding,type Connection,type Binding,type Root} from '../../../bundles/dsh-tda-harness/capabilities.ts'
import type {PreparedPlan} from '../../../bundles/dsh-tda-harness/orchestration-domain.ts'
import {exportContent} from '../../../bundles/dsh-tda-harness/deliverables.ts'
import {readDataFile} from './source-change.ts'
import {runSourceTest} from './source-test.ts'
import {DesktopInputError as InputError} from './desktop-input.ts'
const fail=(msg:string):never=>{throw new InputError(msg)}
const hash=(text:string)=>createHash('sha256').update(text).digest('hex')
const hex=/^[0-9a-f]{64}$/
export const folder=(c:Connection)=>'TDA-'+c.id
export function validConnection(c:Connection,p:PreparedPlan){
  return !!c&&typeof c.id==='string'&&/^[a-f0-9-]{36}$/.test(c.id)&&typeof c.root==='string'&&typeof c.sessionId==='string'&&
    typeof c.archive==='boolean'&&Array.isArray(c.bindings)&&c.bindings.length<=p.steps.length&&
    c.bindings.every(b=>validBinding(b)&&p.steps.some(s=>s.taskId===b.taskId&&s.format==='receipt')&&
      (b.kind!=='test'||hex.test(b.stamp??'')))&&new Set(c.bindings.map(b=>b.taskId)).size===c.bindings.length
}
async function testPair(directory:string,c:Root,b:Binding){
  if(!/\.(spec|test)\.[cm]?js$/i.test(b.argument)||b.path===b.argument)fail('请指定源码和独立的 Node 测试')
  const src=await readDataFile(c.root,directory,b.path)
  const suite=await readDataFile(c.root,directory,b.argument)
  return {src,suite,stamp:hash(src.stamp+suite.stamp)}
}
export async function connect(directory:string,p:PreparedPlan,roots:Root[],value:unknown){
  try{
    const v=value as Connection
    const base=roots.find(r=>r.root===v.root&&r.sessionId===v.sessionId)
    if(!base||!Array.isArray(v.bindings)||v.bindings.length>20)throw Error()
    const c:Connection={...base,id:randomUUID(),archive:v.archive===true,bindings:[]}
    for(const raw of v.bindings){
      if(!validBinding(raw))throw Error()
      const {taskId,path,kind,argument}=raw
      const b:Binding={taskId,path,kind,argument}
      if(kind==='test')b.stamp=(await testPair(directory,c,b)).stamp
      else if(kind!=='exchange')await readDataFile(c.root,directory,path)
      c.bindings.push(b)
    }
    if(!validConnection(c,p)||(!c.archive&&!c.bindings.length))throw Error()
    await safeRoot(directory,c)
    return c
  }catch{throw new InputError('请核对关联目录、回执步骤和指定文件。仅支持项目内已有的普通文件。')}
}
async function safeRoot(directory:string,c:Connection){
  const root=c.root
  if(root!==resolve(root)||root===parse(root).root||root.startsWith('\\\\')||await realpath(root)!==root||
    (root+sep).toLowerCase().startsWith(((await realpath(directory))+sep).toLowerCase()))fail('项目目录已变化')
}
async function publish(directory:string,c:Connection,name:string,text:string){
  await safeRoot(directory,c)
  const dir=join(c.root,folder(c)),target=join(dir,name)
  await mkdir(dir,{mode:0o700}).catch(e=>{if(e.code!=='EEXIST')throw e})
  if((await lstat(dir)).isSymbolicLink()||await realpath(dir)!==dir)fail('交付目录异常')
  const temp=join(dir,'.'+randomUUID()+'.tmp')
  const file=await open(temp,'wx',0o600)
  try{
    try{await file.writeFile(text);await file.sync()}finally{await file.close()}
    if(await realpath(dir)!==dir)fail('交付目录变化')
    await link(temp,target).catch(e=>{if(e.code!=='EEXIST')throw e})
  }finally{if(await realpath(dir)===dir)await unlink(temp)}
  const stat=await lstat(target)
  if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size!==Buffer.byteLength(text)||
    await realpath(target)!==target||!(await readFile(target)).equals(Buffer.from(text)))fail('同名成果已变化，保留原文件')
  return {name,digest:hash(text)}
}

// A strict, single-line CSV dialect. Malformed or ambiguous records must never be silently dropped.
export function statistics(path:string,text:string,key:string){
  const raw=text.replace(/^\uFEFF/,'').trim()
  let values:unknown[]
  if(/\.json$/i.test(path)){
    const rows=JSON.parse(raw)
    if(!Array.isArray(rows)||!rows.every(r=>r&&typeof r==='object'&&!Array.isArray(r)&&Object.hasOwn(r,key)))return fail('JSON 需要同字段的对象数组')
    values=rows.map(r=>r[key])
  }else if(/\.csv$/i.test(path)){
    const lines=raw.split(/\r?\n/).map(line=>{
      const cells:string[]=[]
      let at=0
      for(const match of (line+',').matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*)),/g)){
        if(match.index!==at)fail('CSV 引号不匹配')
        cells.push((match[1]?.replaceAll('""','"')??match[2]!).trim())
        at+=match[0].length
      }
      if(at!==line.length+1)fail('CSV 格式错误')
      return cells
    })
    const header=lines.shift()!,idx=header.indexOf(key)
    if(idx<0||header.includes('')||new Set(header).size!==header.length||lines.some(r=>r.length!==header.length))return fail('请检查 CSV 列名与列数')
    values=lines.map(r=>r[idx])
  }else return fail('仅支持 CSV 和 JSON 数据')
  if(!values.length)return fail('缺少数据行')
  let sum=0n,low:bigint|undefined,high:bigint|undefined
  for(const v of values){
    if(!['string','number'].includes(typeof v)||!/^[-+]?\d{1,15}(?:\.\d{1,6})?$/.test(String(v)))fail('数值列缺失或超出精度')
    const [whole,fraction='']=String(v).split('.')
    const n=BigInt(whole+fraction.padEnd(6,'0'))
    sum+=n
    if(low===undefined||n<low)low=n
    if(high===undefined||n>high)high=n
  }
  const dec=(v:bigint)=>(v<0n?'-':'')+(v<0n?-v:v).toString().padStart(7,'0').replace(/(\d{6})$/,'.$1').replace(/\.?0+$/,'')
  return key+' · '+values.length+' 条 · 合计 '+dec(sum)+' · 最小 '+dec(low!)+' · 最大 '+dec(high!)
}

export async function inspectBinding(directory:string,p:PreparedPlan,b:Binding,prior?:string){
  const c=p.delegation!.connection!
  const step=p.steps.find(s=>s.taskId===b.taskId)!
  const index=p.steps.indexOf(step)+1
  const source=adapters[b.kind]+' · '+(b.path||folder(c)+'/result-'+index+'.json')
  if(b.kind==='test'){
    const pair=await testPair(directory,c,b)
    if(pair.stamp!==b.stamp)fail('代码或测试已改变，停止执行')
    if(prior)return {source,note:'',stamp:pair.stamp}
    const result=await runSourceTest(b.path,pair.src.text,b.argument,pair.suite.text)
    if(!result.passed)fail('测试未通过 · '+result.detail.slice(0,120))
    if((await testPair(directory,c,b)).stamp!==pair.stamp)fail('测试期间文件变化')
    return {source,note:b.argument+' · '+result.detail.split('\n')[0],stamp:pair.stamp}
  }
  if(b.kind==='exchange'){
    const request={version:1,connection:c.id,goalId:p.goalId,planId:p.id,taskId:b.taskId,revision:step.revision,subject:step.subject}
    const requestText=JSON.stringify(request,null,2)
    await publish(directory,c,'request-'+index+'.json',requestText)
    const result=await readDataFile(c.root,directory,folder(c)+'/result-'+index+'.json')
    const v=JSON.parse(result.text)
    if(!v||!Object.entries(request).every(([k,val])=>v[k]===val)||v.status!=='success'||
      typeof v.reference!=='string'||!v.reference.trim()||v.reference.length>120||typeof v.summary!=='string'||
      v.summary.trim().length<4||v.summary.length>250||/[\u0000-\u001f]/.test(v.reference+v.summary))fail('应用回执不匹配或未成功')
    return {source,note:v.reference+' · '+v.summary,stamp:result.stamp}
  }
  const file=await readDataFile(c.root,directory,b.path)
  if(b.kind==='contains'&&!file.text.includes(b.argument))fail('文件尚未包含约定内容')
  return {source,stamp:file.stamp,note:b.kind==='data'?statistics(b.path,file.text,b.argument):'文件内容匹配 · '+b.argument}
}
export async function archive(directory:string,p:PreparedPlan){
  const a=p.delegation!,c=a.connection!
  const files=[]
  for(const [i,s] of p.steps.entries()){
    const item=a.approved.find(x=>x.taskId===s.taskId)!
    const text=item.receipt?item.receipt.source+' · '+item.receipt.note:p.runs!.find(r=>r.id===item.runId)!.output!
    const output=exportContent(s.format??'document',text)
    const file=await publish(directory,c,'artifact-'+(i+1)+'.'+output.ext,output.content)
    files.push({...file,taskId:s.taskId,subject:s.subject,format:s.format??'document',evidence:item.quotes})
  }
  await publish(directory,c,'manifest.json',JSON.stringify({version:1,goalId:p.goalId,planId:p.id,objective:p.objective,files},null,2))
}
