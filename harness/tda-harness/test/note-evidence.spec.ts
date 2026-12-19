import {expect,it} from 'vitest';
import {mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assembleRuntime} from '../src/runtime.ts';
import {openProjectChanges} from '../src/project-tools.ts';
import {projectBrief} from '../src/project-brief.ts';
import {handoff} from '../../../bundles/dsh-tda-harness/brief-domain.ts';
import {noteEvidence} from '../../../bundles/dsh-tda-harness/note-evidence.ts';

it('normalizes optional metadata and deduplicates evidence without resolving links',()=>{
  expect(noteEvidence({})).toEqual({});
  expect(noteEvidence({confirmation:'  ',evidence:[]})).toEqual({});
  expect(noteEvidence({confirmation:' 用户原话 ',evidence:['https://example.invalid/a',' https://example.invalid/a ']})).toEqual({confirmation:'用户原话',evidence:['https://example.invalid/a']});
});
it.each([
 {confirmation:123},{confirmation:'x'.repeat(481)},{evidence:'https://example.invalid'},
 {evidence:[1]},{evidence:['']},{evidence:['javascript:alert(1)']},{evidence:['file:///C:/test']},
 {evidence:['https://user:pass@example.invalid']},{evidence:['/relative']},
 {evidence:['https:example.invalid']},{evidence:['https://example.invalid/a b']},
 {evidence:['https://example.invalid/'+ 'a'.repeat(2048)]},{evidence:Array(5).fill('https://example.invalid')}
])('rejects malformed or unsafe metadata %#',value=>{expect(()=>noteEvidence(value)).toThrow()});

it('preserves evidence versions and retry identity through reload, export and revoked access',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'tda-evidence-'));
 const runtime=await assembleRuntime({dir,displayEnabled:true});
 try {
  const goal=await runtime.goalTree.service.create('human',{objective:'证据项目',completionCriteria:[]});
  const runs=()=>undefined,open=()=>openProjectChanges(runtime,dir,runs);
  const changes=await open(),ref={goalId:goal.id,revision:goal.revision,sessionId:'evidence-session'};
  await changes.bind({...ref,action:'connect-project'},()=>[ref.sessionId]);
  const cmd={...ref,kind:'决定',text:'保持离线安装',confirmation:'用户确认第一版支持离线安装',evidence:['https://example.invalid/first']};
  const first=await changes.note(cmd,ref.sessionId);
  expect((await changes.note(cmd,ref.sessionId)).noteId).toBe(first.noteId);
  const revised={...cmd,action:'revise-project-note',noteId:first.noteId,confirmation:'用户补充验收环境',evidence:['https://example.invalid/second']};
  const next=await changes.note(revised,ref.sessionId);
  expect(next.revision).toBe(2);
  expect((await changes.note(revised,ref.sessionId)).noteId).toBe(next.noteId);
  await expect(changes.note({...revised,evidence:['https://example.invalid/branch']},ref.sessionId)).rejects.toThrow();
  const restored=await open(),memory=restored.memory(goal.id);
  expect(restored.healthy).toBe(true);
  expect(memory.notes[0]).toMatchObject({confirmation:revised.confirmation,evidence:revised.evidence});
  expect(memory.noteHistory[0]).toMatchObject({confirmation:cmd.confirmation,evidence:cmd.evidence,supersededBy:next.noteId});
  const exported=handoff(projectBrief(runtime,{changes:restored,runs},goal.id));
  for(const text of [cmd.confirmation,revised.confirmation,...cmd.evidence,...revised.evidence])expect(exported).toContain(text);
  await restored.bind({...ref,action:'disconnect-project',binding:restored.links()[0]!.draftId},()=>[]);
  await expect(restored.note({...cmd,text:'不可写入'},ref.sessionId)).rejects.toThrow();
 }finally{await runtime.dispose()}
});
it('keeps legacy notes readable and treats malformed persisted evidence as read-only',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'tda-evidence-corrupt-'));
 const runtime=await assembleRuntime({dir,displayEnabled:true});
 try{
  const goal=await runtime.goalTree.service.create('human',{objective:'旧记录',completionCriteria:[]});
  const changes=await openProjectChanges(runtime,dir,()=>undefined);
  await changes.note({goalId:goal.id,kind:'决定',text:'兼容旧记录'});
  const restored=await openProjectChanges(runtime,dir,()=>undefined);
  expect(restored.healthy).toBe(true);
  expect(restored.memory(goal.id).notes[0]?.confirmation).toBeUndefined();
  const file=join(dir,'desktop-changes.json'),data=JSON.parse(await readFile(file,'utf8'));
  data.notes[0].evidence=['file:///C:/private'];
  await writeFile(file,JSON.stringify(data));
  const corrupt=await openProjectChanges(runtime,dir,()=>undefined);
  expect(corrupt.healthy).toBe(false);
  await expect(corrupt.note({goalId:goal.id,kind:'经验',text:'不能覆盖损坏记录'})).rejects.toThrow();
 }finally{await runtime.dispose()}
});
