// Offline, byte-preserving snapshot of a TDA data directory. Never replace an existing directory.
import {createHash,randomUUID} from 'node:crypto'
import {lstat,realpath,readdir,readFile,writeFile,mkdir,open} from 'node:fs/promises'
import {join,resolve,dirname,basename,relative,sep,isAbsolute,parse} from 'node:path'
import {pathToFileURL} from 'node:url'

const inside=(root,file)=>{
  const path=relative(root,file)
  return !isAbsolute(path)&&path!=='..'&&!path.startsWith('..'+sep)
}
async function scan(root,write){
  const files=[]
  const visit=async folder=>{
    for(const entry of (await readdir(join(root,folder))).sort()){
      const name=folder?folder+'/'+entry:entry
      const file=join(root,name)
      const stat=await lstat(file)
      if(stat.isSymbolicLink()||await realpath(file)!==file)throw Error('Links are not supported')
      if(stat.isDirectory()){await visit(name);continue}
      if(!stat.isFile()||stat.nlink!==1||stat.size>256*1024*1024)throw Error('Only regular files up to 256 MiB are supported')
      if(/\.(tmp|pending|active)$/.test(entry))throw Error('Resolve incomplete workspace writes before exporting')
      const handle=await open(file,'r')
      try{
        const data=await handle.readFile()
        const last=await handle.stat()
        if(last.ino!==stat.ino||last.dev!==stat.dev||last.mtimeMs!==stat.mtimeMs||last.size!==data.length)throw Error('Data changed during copy')
        if(write)await write(name,data)
        files.push({name,bytes:data.length,hash:createHash('sha256').update(data).digest('hex')})
      }finally{await handle.close()}
    }
  }
  await visit('')
  if(!files.length)throw Error('Missing workspace data')
  return files
}
const same=(a,b)=>{if(JSON.stringify(a)!==JSON.stringify(b))throw Error('Snapshot verification failed')}
export async function workspaceCopy(mode,input,output){
  if(!['backup','verify','restore'].includes(mode)||!input||(mode!=='verify'&&!output))throw Error('Expected backup DATA NEW_DIR, verify BACKUP or restore BACKUP NEW_DIR')
  const src=await realpath(input)
  if(src===parse(src).root||!(await lstat(src)).isDirectory())throw Error('Choose a workspace directory')
  const root=mode==='backup'?src:join(src,'data')
  if(await realpath(root)!==root)throw Error('Invalid snapshot root')
  const expected=await scan(root)
  if(mode!=='backup'){
    const manifest=JSON.parse(await readFile(join(src,'manifest.json'),'utf8'))
    if(manifest.version!==1)throw Error('Unknown snapshot format')
    same(expected,manifest.files)
    if(mode==='verify')return {verified:expected.length}
  }
  const dest=join(await realpath(dirname(resolve(output))),basename(resolve(output)))
  if(inside(src,dest)||inside(dest,src))throw Error('Use a separate new location')
  await mkdir(dest,{mode:0o700})
  const target=mode==='backup'?join(dest,'data'):dest
  if(target!==dest)await mkdir(target,{mode:0o700})
  const copied=await scan(root,async(name,data)=>{
    const path=join(target,name)
    await mkdir(dirname(path),{recursive:true,mode:0o700})
    await writeFile(path,data,{flag:'wx',mode:0o600,flush:true})
  })
  same(expected,copied)
  same(expected,await scan(target))
  same(expected,await scan(root))
  if(mode==='backup')await writeFile(join(dest,'manifest.json'),JSON.stringify({version:1,id:randomUUID(),at:Date.now(),files:expected}),{flag:'wx',mode:0o600,flush:true})
  return {verified:expected.length,mode}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  console.log(await workspaceCopy(...process.argv.slice(2)))
