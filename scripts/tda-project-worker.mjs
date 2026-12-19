// Independent, bounded file worker. No DSH profile, model, credentials or system service required.
import {statistics} from '../harness/tda-harness/src/project-connectors.ts'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,realpath,open,readFile,link,unlink} from 'node:fs/promises'
import {basename,dirname,join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'

const digest=s=>createHash('sha256').update(s).digest('hex')
async function load(path){
  const before=await lstat(path,{bigint:true})
  if(!before.isFile()||before.nlink!==1n||before.size>131072n||await realpath(path)!==path)throw Error('Use an unlinked, ordinary file up to 128 KiB')
  const f=await open(path,'r')
  try{
    const buf=Buffer.alloc(Number(before.size)+1)
    const {bytesRead}=await f.read(buf,0,buf.length,0)
    const after=await f.stat({bigint:true})
    if(bytesRead!==Number(before.size)||after.nlink!==1n||after.ino!==before.ino||after.dev!==before.dev||after.mtimeNs!==before.mtimeNs)throw Error('Input changed during read')
    return new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,bytesRead))
  }finally{await f.close()}
}
async function publish(dir,name,payload){
  if(await realpath(dir)!==dir||!(await lstat(dir)).isDirectory())throw Error('Select an existing unlinked destination')
  const path=join(dir,name),tmp=join(dir,'.tda-worker-'+randomUUID()+'.tmp')
  const handle=await open(tmp,'wx',0o600)
  const text=JSON.stringify(payload,null,2)
  try{
    try{await handle.writeFile(text);await handle.sync()}finally{await handle.close()}
    if(await realpath(dir)!==dir)throw Error('Destination changed')
    await link(tmp,path).catch(e=>{if(e.code!=='EEXIST')throw e})
  }finally{if(await realpath(dir)===dir)await unlink(tmp)}
  if((await lstat(path)).nlink!==1||await realpath(path)!==path||await readFile(path,'utf8')!==text)throw Error('Destination conflict, existing file preserved')
  return path
}
export async function processData(mode,target,file,column){
  const source=resolve(file),input=await load(source)
  if(typeof column!=='string'||!column.trim()||column.length>100||/[\x00-\x1f]/.test(column))throw Error('Invalid column')
  const summary=statistics(source,input,column)
  const reference=digest(JSON.stringify([column,input]))
  if(mode==='watch')return publish(resolve(target),'summary-'+reference+'.json',{version:1,reference,summary})
  if(mode!=='reply')throw Error('Use reply REQUEST INPUT COLUMN or watch NEW_REPORTS_FOLDER INPUT COLUMN SECONDS')
  const requestPath=resolve(target),dir=dirname(requestPath)
  const n=/^request-([1-9]|1\d|20)\.json$/.exec(basename(requestPath))?.[1]
  const request=JSON.parse(await load(requestPath))
  if(!n||request.version!==1||!Number.isSafeInteger(request.revision)||request.revision<0||
    ![request.connection,request.goalId,request.planId,request.taskId,request.subject].every(x=>typeof x==='string'&&x.length&&x.length<=200)||
    basename(dir)!=='TDA-'+request.connection||!/^[-a-f0-9]{36}$/.test(request.connection)||summary.length>250)
    throw Error('Request does not match the selected directory')
  const {version,connection,goalId,planId,taskId,revision,subject}=request
  return publish(dir,'result-'+n+'.json',{version,connection,goalId,planId,taskId,revision,subject,status:'success',reference,summary})
}
export async function worker(mode,target,file,column,seconds){
  if(!['reply','watch'].includes(mode)||!target||!file||!column)throw Error('Expected reply REQUEST INPUT COLUMN or watch FOLDER INPUT COLUMN SECONDS')
  const lifetime=Number(seconds??0)
  if(!Number.isInteger(lifetime)||lifetime<0||lifetime>604800||(!lifetime&&mode==='watch'))throw Error('Watch requires 1 to 604800 seconds')
  const until=Date.now()+lifetime*1000
  let previous='',errors=0
  do{
    try{
      const path=await processData(mode,target,file,column)
      if(path!==previous)console.log(path)
      previous=path
      errors=0
      if(mode==='reply')return
    }catch(error){
      if(!lifetime||++errors>=5)throw error
      console.warn('Input unavailable or invalid, retry '+errors+' / 5')
    }
    await delay(Math.max(0,Math.min(5000,until-Date.now())))
  }while(Date.now()<until)
  if(!previous||errors)throw Error('Time limit reached without a current result')
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await worker(...process.argv.slice(2))
