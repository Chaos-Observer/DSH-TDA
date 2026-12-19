import {processData} from './tda-project-worker.mjs'
import {mkdtemp,readFile,writeFile,mkdir,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'
const dir=await mkdtemp(join(tmpdir(),'tda-worker-')),connection=randomUUID()
const target=join(dir,'TDA-'+connection),csv=join(dir,'test.csv')
await mkdir(target)
const file=join(target,'request-1.json')
const request={version:1,connection,taskId:'task-1',subject:'统计',revision:0,goalId:'goal',planId:'plan'}
await writeFile(file,JSON.stringify(request))
await writeFile(csv,'数据\n0.1\n0.2')
const run=(...args)=>promisify(execFile)(process.execPath,[join(import.meta.dirname,'tda-project-worker.mjs'),...args],{windowsHide:true,timeout:15000})
await run('reply',file,csv,'数据')
const read=async()=>JSON.parse(await readFile(join(target,'result-1.json'),'utf8'))
assert.match((await read()).summary,/合计 0.3/)
await run('reply',file,csv,'数据')
await run('watch',dir,csv,'数据','1')
await processData('watch',dir,csv,'数据')
await writeFile(csv,'数据\n12')
await processData('watch',dir,csv,'数据')
assert.equal((await readdir(dir)).filter(n=>n.startsWith('summary-')).length,2)
await assert.rejects(run('reply',file,csv,'数据'))
assert.match((await read()).summary,/合计 0.3/)
console.log('PASS offline independent process, replay, bounded watch and conflict')
