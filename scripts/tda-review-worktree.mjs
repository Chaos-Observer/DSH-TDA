// Materialize a reviewed batch in a fresh detached Git worktree. No commit, push or edits to the source checkout.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {readFile,lstat,mkdir,realpath,writeFile,mkdtemp} from 'node:fs/promises'
import {resolve,join,sep,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
const run=promisify(execFile)
const git=async(cwd,...args)=>(await run('git',args,{cwd,windowsHide:true,timeout:60000,maxBuffer:2**20})).stdout.trim()
export async function reviewWorktree(repo,file){
  const root=await realpath(repo)
  if(await realpath(await git(root,'rev-parse','--show-toplevel'))!==root)throw Error('Choose a Git repository root')
  const manifest=JSON.parse(await readFile(file,'utf8'))
  if(manifest.version!==1||!Array.isArray(manifest.files)||!manifest.files.length||manifest.files.length>64)throw Error('Invalid review bundle')
  const paths=new Set()
  for(const entry of manifest.files){
    if(typeof entry?.path!=='string'||entry.path.length>200||!/\.(ts|tsx|js|jsx|mjs|cjs|json|css|html|md|txt)$/i.test(entry.path)||
        entry.path.split('/').some(s=>!s||/^[. ]|[. ]$|[<>:"\\|?*\x00-\x1f]|^(node_modules|con|aux|prn|nul|com\d|lpt\d)(\.|$)/i.test(s))||
        paths.has(entry.path.toLowerCase())||!(entry.before===null||typeof entry.before==='string')||
        typeof entry.after!=='string'||Buffer.byteLength(entry.after)>1024*1024)throw Error('Invalid or overlapping paths')
    paths.add(entry.path.toLowerCase())
  }
  const base=await git(root,'rev-parse','--verify','HEAD')
  const directory=await mkdtemp(join(await realpath(tmpdir()),'tda-review-'))
  const target=join(directory,'worktree')
  if(target.startsWith(root+sep))throw Error('Choose a temporary directory outside the repository')
  await git(root,'-c','core.hooksPath='+join(directory,'no-hooks'),'worktree','add','--detach',target,base)
  try{
    for(const entry of manifest.files){
      const parts=entry.path.split('/')
      let dir=target
      for(const part of parts.slice(0,-1)){
        dir=join(dir,part)
        try{await mkdir(dir)}catch(e){if(e.code!=='EEXIST')throw e}
        const meta=await lstat(dir)
        if(!meta.isDirectory()||meta.isSymbolicLink()||await realpath(dir)!==dir)throw Error('Invalid parent directory')
      }
      const path=join(dir,parts.at(-1))
      if(entry.before!==null){
        const stat=await lstat(path)
        if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||await realpath(path)!==path||
            !(await readFile(path)).equals(Buffer.from(entry.before)))throw Error('Committed content differs from reviewed base')
      }else if(await lstat(path).catch(e=>{if(e.code!=='ENOENT')throw e}))throw Error('File already exists')
    }
    for(const item of manifest.files){
      const path=join(target,item.path)
      if(await realpath(dirname(path))!==dirname(path))throw Error('Parent directory changed')
      await writeFile(path,item.after,{flag:item.before===null?'wx':'w',flush:true})
    }
    return {base,target,count:manifest.files.length}
  }catch(e){throw Error('Stopped. Inspect the isolated worktree at '+target,{cause:e})}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  console.log(await reviewWorktree(...process.argv.slice(2)))
