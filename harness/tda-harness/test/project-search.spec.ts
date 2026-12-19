import {expect,it} from 'vitest';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assembleRuntime} from '../src/runtime.ts';
import {openProjectChanges} from '../src/project-tools.ts';
import {projectTools} from '../src/project-chat.ts';

it('searches linked goals and keeps replaced notes and private goals scoped',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'tda-search-'));
 const runtime=await assembleRuntime({dir,displayEnabled:true});
 try{
  const a=await runtime.goalTree.service.create('human',{objective:'安装交付',completionCriteria:[]});
  const b=await runtime.goalTree.service.create('human',{objective:'其他项目',completionCriteria:[]});
  const c=await runtime.goalTree.service.create('human',{objective:'另一会话项目',completionCriteria:[]});
  const changes=await openProjectChanges(runtime,dir,()=>undefined);
  const link=async(goalId:string,sessionId:string)=>changes.bind({action:'connect-project',goalId,revision:runtime.goalTree.service.get(goalId as never)!.revision,sessionId},()=>[sessionId]);
  await link(a.id,'search-session'); await link(b.id,'search-session'); await link(c.id,'private-session');
  const first=await changes.note({goalId:a.id,kind:'决定',text:'验证离线部署流程',confirmation:'用户已确认安装包校验',evidence:['https://example.invalid/offline']});
  await changes.note({action:'revise-project-note',goalId:a.id,noteId:first.noteId,text:'验证签名和离线部署',confirmation:'用户要求先核对签名',evidence:['https://example.invalid/signature']});
  await changes.note({goalId:b.id,kind:'经验',text:'离线部署需要镜像缓存'});
  await changes.note({goalId:c.id,kind:'决定',text:'离线部署密钥不能共享'});
  const tool=projectTools(runtime,{changes,runs:()=>undefined}).find(x=>x.name==='tda_search_project_memory')!;
  const call=(session:string,args:Record<string,unknown>)=>tool.execute(args,{signal:new AbortController().signal,agent:{session:{id:session}}} as never);
  const found=JSON.parse((await call('search-session',{query:'离线 部署'}) as {summary:string}).summary);
  expect(found.count).toBe(3);
  expect(found.results.map((n:any)=>n.goalId)).toEqual([a.id,a.id,b.id]);
  expect(found.results[0].evidence).toEqual(['https://example.invalid/signature']);
  expect(found.results[1].evidence).toEqual(['https://example.invalid/offline']);
  expect(JSON.stringify(found)).not.toContain(c.id);
  await expect(call('other-session',{query:'离线部署',goalId:a.id})).rejects.toThrow();
  await expect(call('search-session',{query:'x'})).rejects.toThrow();
  await changes.bind({action:'disconnect-project',goalId:a.id,revision:a.revision,sessionId:'search-session',binding:changes.links().find(l=>l.goalId===a.id)!.draftId},()=>[]);
  const revoked=JSON.parse((await call('search-session',{query:'离线部署'}) as {summary:string}).summary);
  expect(revoked.results.map((n:any)=>n.goalId)).toEqual([b.id]);
 }finally{await runtime.dispose()}
});
