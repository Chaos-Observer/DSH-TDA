// Run workspace-local compilers and tests without installing tools or resolving a package manager.
import {existsSync,readdirSync,readFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {execFile} from 'node:child_process'
const root=resolve(import.meta.dirname,'..')
const jobs=['packages','plugins','harness'].flatMap(d=>readdirSync(join(root,d)).map(p=>d+'/'+p))
  .filter(p=>existsSync(join(root,p,'package.json')))
const totals={packages:0,types:0,tests:0,files:0,skipped:0}
const failures=[]
function run(cwd,entry,args){
  return new Promise(resolve=>{
    const local=join(cwd,'node_modules',entry)
    execFile(process.execPath,[existsSync(local)?local:join(root,'node_modules',entry),...args],
      {cwd,windowsHide:true,timeout:300000,maxBuffer:4*1024*1024,env:{...process.env,NO_COLOR:'1'}},
      (error,out,err)=>resolve({ok:!error,text:out+'\n'+err+(error?'\n'+error.message:'')}))
  })
}
async function worker(){
  while(jobs.length){
    const p=jobs.shift(),cwd=join(root,p)
    const pkg=JSON.parse(readFileSync(join(cwd,'package.json'),'utf8'))
    if(pkg.scripts.test!=='vitest run'||pkg.scripts.typecheck!=='tsc --noEmit')throw Error('Check scripts for '+p)
    const types=await run(cwd,'typescript/bin/tsc',['--noEmit'])
    if(types.ok)totals.types++
    else{failures.push(p+' types');console.error(p,types.text.slice(-2400))}
    const tests=await run(cwd,'vitest/vitest.mjs',['run','--reporter=dot','--maxWorkers=2'])
    const count=k=>Number(tests.text.match(new RegExp(k+'\\s+(\\d+) passed'))?.[1]??0)
    const n=count('Tests'),f=count('Test Files')
    if(!tests.ok||!n||!f){failures.push(p+' tests');console.error(p,tests.text.slice(-2400))}
    totals.tests+=n;totals.files+=f;totals.packages++
    totals.skipped+=Number(tests.text.match(/Tests[^\n]*?(\d+) skipped/)?.[1]??0)
    console.log(p,types.ok?'types OK':'types FAIL',f,'files',n,'tests',tests.ok?'OK':'FAIL')
  }
}
await Promise.all([worker(),worker()])
console.log(JSON.stringify({totals,failures}))
if(failures.length)process.exitCode=1
