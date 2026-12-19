import {validSchedule,type Schedule} from '../../../bundles/dsh-tda-harness/project-domain.ts'
import { noteEvidence } from '../../../bundles/dsh-tda-harness/note-evidence.ts';
import { projectNotices } from './project-notices.ts';
import type { HealthLog, HealthReading, Retrospective } from '../../../bundles/dsh-tda-harness/brief-domain.ts';
import { noteKinds, type ProjectNote } from '../../../bundles/dsh-tda-harness/brief-domain.ts';
import type { ProjectNotify } from '../../../bundles/dsh-tda-harness/project-domain.ts';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { asTaskId, asGoalId, TdaError } from '@tda/kernel';
import type { DshToolDefinition } from '../../../plugins/tda-task-pool/src/dshTools.ts';
import type { TdaRuntime } from './runtime.ts';
import { desktopField as field, DesktopInputError as InputError } from './desktop-input.ts';
import type { ChangeView, TaskChange, ProjectLink } from '../../../bundles/dsh-tda-harness/project-domain.ts';
import type { OrchestrationSnapshot } from '../../../bundles/dsh-tda-harness/orchestration-domain.ts';

function validFrozenCoverage(r:Retrospective):boolean {
  if(r.coverage===undefined)return true
  if(!Array.isArray(r.coverage)||r.coverage.length!==r.criteria.length)return false
  const evidence=new Set(r.rows.filter(t=>t.evidence.some(value=>value.trim())).map(t=>t.id))
  const versions=new Map<string,number>()
  return r.coverage.every((row,index)=>{
    if(row?.criterion!==r.criteria[index]||!Array.isArray(row.tasks)||!row.tasks.length)return false
    const used=new Set<string>()
    return row.tasks.every(ref=>{
      if(!ref||!evidence.has(ref.id)||used.has(ref.id)||!Number.isSafeInteger(ref.revision)||ref.revision<0||
        (versions.has(ref.id)&&versions.get(ref.id)!==ref.revision))return false
      used.add(ref.id)
      versions.set(ref.id,ref.revision)
      return true
    })
  })
}

export function links(runtime: TdaRuntime): ProjectLink[] {
  return runtime.intake.service.drafts().flatMap(d => d.desktopGoalId && d.source && !d.source.sessionId.startsWith('tda-review-')
    ? [{ goalId: d.desktopGoalId, sessionId: d.source.sessionId, draftId: d.id }] : []);
}

export async function openProjectChanges(runtime: TdaRuntime, directory: string, runs: () => OrchestrationSnapshot | undefined) {
  const path = join(directory, 'desktop-changes.json');
  let healthLogs = new Map<string,HealthLog>();
  const healthLog=(id:string):HealthLog=>healthLogs.get(id)??{days:3,revision:0,history:[]};
  const validDays=(days:unknown):days is number=>typeof days==='number'&&Number.isInteger(days)&&days>=1&&days<=90;
  let reviews: Record<string, Retrospective> = {};
  let schedules=new Map<string,Schedule>()
  let snoozed=new Map<string,number>()
  let notes: ProjectNote[] = [];
  let records: TaskChange[] = [];
  let manual: ProjectLink[] = [];
  let preferences = new Map<string,ProjectNotify>();
  let seen = new Set<string>();
  const allLinks = () => [...links(runtime), ...manual].map(link=>{
    const notify=preferences.get(link.draftId);
    return notify?{...link,notify}:link;
  });
  const notices = (work:OrchestrationSnapshot|undefined, session?:string) =>
    healthy ? projectNotices(runtime,work,allLinks(),records,notes,seen,session,healthLog).filter(n=>(snoozed.get(n.id)??0)<=Date.now()) : [];
  let healthy = true;
  try {
    const data = JSON.parse(await readFile(path,'utf8'));
    if (data.version !== 1 || !Array.isArray(data.records) || !data.records.every((r: TaskChange) => r &&
      [r.id,r.sessionId,r.goalId,r.objective,r.taskId,r.subject,r.before,r.reason].every(x => typeof x === 'string') &&
      (r.operation===undefined||['pause','resume','dependencies','goal'].includes(r.operation)) &&
      (r.operation!=='goal'||Number.isSafeInteger(r.goalRevision)&&Array.isArray(r.criteria)&&r.criteria.every(x=>typeof x==='string')&&Array.isArray(r.oldCriteria)) &&
      (r.operation!=='dependencies'||Array.isArray(r.dependencies)&&r.dependencies.every(x=>typeof x==='string')&&Array.isArray(r.prior)) &&
      Number.isSafeInteger(r.revision) && Number.isSafeInteger(r.createdAt) && ['pending','accepted','declined'].includes(r.state))) throw Error();
    if (data.manual !== undefined && (!Array.isArray(data.manual) || !data.manual.every((l: ProjectLink) =>
      l?.manual === true && typeof l.sessionId === 'string' && !!l.sessionId && typeof l.goalId === 'string' && !!l.goalId &&
      typeof l.draftId === 'string' && (l.notify === undefined || ['important','all','off'].includes(l.notify))))) throw Error('Invalid bindings');
    if (data.notes !== undefined && (!Array.isArray(data.notes) || !data.notes.every((n: ProjectNote) =>
      n && typeof n.goalId === 'string' && typeof n.text === 'string' && typeof n.id === 'string' &&
      noteKinds.includes(n.kind) && Number.isSafeInteger(n.at) && (n.resolvedAt === undefined || Number.isSafeInteger(n.resolvedAt)) &&
      (n.revision === undefined || (Number.isSafeInteger(n.revision) && n.revision >= 1)) &&
      (n.source === undefined || (typeof n.source === 'string' && n.source.length <= 512)) &&
      (n.supersedes === undefined || typeof n.supersedes === 'string')))) throw Error('Invalid notes');
    const noteIndex = new Map<string,ProjectNote>();
    const superseded = new Set<string>();
    for (const note of (data.notes ?? []) as ProjectNote[]) {
      noteEvidence(note as unknown as Record<string,unknown>);
      if (noteIndex.has(note.id)) throw Error('Duplicate note');
      if (note.supersedes !== undefined) {
        const previous = noteIndex.get(note.supersedes);
        if (!previous || previous.goalId !== note.goalId || previous.kind !== '决定' || note.kind !== '决定' ||
          previous.resolvedAt !== undefined || superseded.has(previous.id)) throw Error('Invalid decision history');
        superseded.add(previous.id);
      }
      noteIndex.set(note.id,note);
    }
    if (data.reviews !== undefined) {
      const strings = (x: unknown) => Array.isArray(x) && x.every(v=>typeof v==='string');
      if (!data.reviews || typeof data.reviews !== 'object' || Array.isArray(data.reviews) ||
          !Object.values(data.reviews as Record<string,Retrospective>).every(r=>r?.frozen===true &&
            [r.at,r.revision,r.failed,r.cancelled,r.unreported,r.passed,r.usage].every(Number.isSafeInteger) &&
            typeof r.summary==='string' && strings(r.criteria) && strings(r.risks) &&
            Array.isArray(r.rows) && r.rows.every(t=>strings(t.evidence) && strings([t.id,t.state,t.before??'',t.after??''])) &&
            validFrozenCoverage(r) && Array.isArray(r.runs) && r.runs.every(t=>strings([t.id,t.taskId,t.state,t.model]) && (t.total===undefined || Number.isSafeInteger(t.total))))) throw Error('Invalid review');
      reviews = data.reviews;
    }
    if(data.schedules!==undefined){
      if(!data.schedules||typeof data.schedules!=='object'||Array.isArray(data.schedules)||!Object.values(data.schedules as Record<string,Schedule>).every(validSchedule))throw Error('Invalid schedules')
      schedules=new Map(Object.entries(data.schedules))
    }
    if(data.snoozed!==undefined){
      if(!data.snoozed||typeof data.snoozed!=='object'||Array.isArray(data.snoozed)||!Object.values(data.snoozed).every(Number.isSafeInteger))throw Error('Invalid reminder time')
      snoozed=new Map(Object.entries(data.snoozed))
    }
    if (data.preferences!==undefined) {
      if (!data.preferences || typeof data.preferences!=='object' || Array.isArray(data.preferences) ||
        !Object.values(data.preferences).every(v=>v==='important'||v==='all'||v==='off')) throw Error('Invalid preferences');
      preferences=new Map(Object.entries(data.preferences));
    }
    if (data.seen!==undefined) {
      if (!Array.isArray(data.seen) || !data.seen.every((id:unknown)=>typeof id==='string' && /^[a-f0-9]{64}$/.test(id))) throw Error('Invalid acknowledgement');
      seen=new Set(data.seen);
    }
    if(data.healthLogs!==undefined){
      if(!data.healthLogs||typeof data.healthLogs!=='object'||Array.isArray(data.healthLogs))throw Error('Invalid health logs');
      for(const [id,log] of Object.entries(data.healthLogs as Record<string,HealthLog>)){
        if(!id||!log||!validDays(log.days)||!Number.isSafeInteger(log.revision)||log.revision<0||
          !Array.isArray(log.history)||log.history.length>30||log.history.some(v=>!v||!validDays(v.days)||
            typeof v.state!=='string'||![v.at,v.waiting,v.paused,v.delayed].every(n=>Number.isSafeInteger(n)&&n>=0)||
            !Array.isArray(v.attention)||!v.attention.every(k=>typeof k==='string')))throw Error('Invalid health record');
        healthLogs.set(id,log);
      }
    }
    notes = data.notes ?? [];
    manual = data.manual ?? [];
    records = data.records;
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') healthy = false; }
  let queue = Promise.resolve();
  function serialize<T>(fn: () => Promise<T>) {
    const result = queue.then(fn);
    queue = result.then(() => {}, () => {});
    return result;
  }
  async function save(next: TaskChange[], attached = manual, nextNotes = notes, nextReviews = reviews,
    nextPreferences = preferences, nextSeen = seen, nextHealth = healthLogs,nextSchedules=schedules,nextSnoozed=snoozed) {
    if (!healthy) throw new InputError('变更记录不可读取，已暂停变更。');
    await mkdir(directory, { recursive: true });
    const temp = path + '.' + randomUUID() + '.tmp';
    await writeFile(temp, JSON.stringify({ version: 1, records: next, schedules:Object.fromEntries(nextSchedules),snoozed:Object.fromEntries(nextSnoozed),manual: attached, notes: nextNotes, reviews: nextReviews, preferences:Object.fromEntries(nextPreferences), healthLogs:Object.fromEntries(nextHealth), seen:[...nextSeen] }), { flag: 'wx', encoding: 'utf8', flush:true });
    await rename(temp, path);
    records = next;
    manual = attached;
    notes = nextNotes;
    reviews = nextReviews;
    preferences = nextPreferences;
    seen = nextSeen;
    healthLogs = nextHealth;schedules=nextSchedules;snoozed=nextSnoozed;
  }
  function view(r: TaskChange, orchestration: OrchestrationSnapshot | undefined): ChangeView {
    const pool = runtime.taskPool.service;
    const t = pool.get(asTaskId(r.taskId));
    const goal = runtime.goalTree.service.get(asGoalId(r.goalId));
    const all=pool.list({goalId:asGoalId(r.goalId)}).filter(row=>row.deletedAt===undefined)
    const affected = r.operation==='goal'?all.map(row=>row.subject):pool.list({ goalId: asGoalId(r.goalId) }).filter(v => !v.deletedAt && v.blockedBy.some(id => id === r.taskId)).map(v => v.subject);
    const blocked = !allLinks().some(l => l.goalId === r.goalId && l.sessionId === r.sessionId) ? '来源会话已解除关联' :
      !goal || goal.phase !== 'active' || goal.clearedAt !== undefined ? '目标已关闭' :
      !t || t.deletedAt !== undefined || t.goalId !== r.goalId || t.revision !== r.revision || t.subject !== r.before ? '任务版本已变化，请在对话中重新提出' :
      r.operation==='goal' && (goal.revision!==r.goalRevision || all.some(row=>row.phase!=='active'||row.stage!=='planning'||row.ownerId||row.progress||row.proposal||row.proposedBy!=='human')||
        orchestration?.plans.some(p=>p.goalId===goal.id&&p.runs?.some(x=>x.state==='running'||x.state==='ready')))?'目标版本已变化或已有任务开工，请新建后续目标':
      r.operation==='dependencies'&&r.dependencies?.some(id=>!all.some(row=>row.id===id&&row.proposal?.status!=='rejected'))?'前置任务已移除':
      t.phase !== (r.operation==='resume'?'paused':'active') || t.stage !== 'planning' || t.ownerId || t.recurrence || t.progress ||
        (t.proposal ? t.proposal.status !== 'approved' : t.proposedBy !== 'human') ? '仅可修改尚未开始的人工任务' :
      orchestration?.plans.some(p => p.runs?.some(x => x.taskId === t.id && x.state === 'running')) ? '任务正在协作' : '';
    return { ...r, affected, blocked };
  }
  return {
    healthLog,
    schedule:(id:string)=>schedules.get(id),
    setSchedule(cmd:Record<string,unknown>){
      return serialize(async()=>{
        const goalId=field(cmd.goalId)
        const g=runtime.goalTree.service.get(asGoalId(goalId))
        const x=cmd.schedule as Schedule
        if(!g||g.clearedAt!==undefined||g.phase!=='active'||g.revision!==cmd.revision||!validSchedule(x)||
           x.revision!==(schedules.get(goalId)?.revision??0))throw new InputError('日期无效或计划版本已变化，请刷新后核对。')
        const {group,milestone,start,due,pinned}=x
        const updated=new Map(schedules).set(goalId,{group:group.trim(),milestone:milestone.trim(),start,due,pinned,revision:x.revision+1})
        await save(records,manual,notes,reviews,preferences,seen,healthLogs,updated)
        return {goalId}
      })
    },
    setHealthDays(cmd:Record<string,unknown>){
      return serialize(async()=>{
        const goalId=field(cmd.goalId),goal=runtime.goalTree.service.get(asGoalId(goalId));
        if(!goal||goal.clearedAt!==undefined||goal.phase!=='active'||!validDays(cmd.days))throw new InputError('请选择进行中的项目，时限为 1 至 90 个整天。');
        const current=healthLog(goalId);
        if(cmd.healthRevision!==current.revision)throw new InputError('健康设置已更新，请刷新简报后重试。');
        if(current.days!==cmd.days){
          const next={...current,days:cmd.days,revision:current.revision+1};
          await save(records,manual,notes,reviews,preferences,seen,new Map(healthLogs).set(goalId,next));
        }
        return {goalId};
      });
    },
    observeHealth(goalId:string,measure:()=>HealthReading){
      return serialize(async()=>{
        const current=healthLog(goalId),reading=measure();
        const same=(v:HealthReading)=>JSON.stringify({...v,at:0});
        if(current.history[0]&&same(current.history[0])===same(reading))return current;
        const next={...current,history:[reading,...current.history].slice(0,30)};
        await save(records,manual,notes,reviews,preferences,seen,new Map(healthLogs).set(goalId,next));
        return next;
      });
    },
    links: allLinks,
    notices,
    acknowledge(cmd:Record<string,unknown>) {
      return serialize(async()=>{
        const goalId=field(cmd.goalId), id=field(cmd.noticeId);
        if (!notices(runs()).some(n=>n.id===id && n.goalId===goalId)) throw new InputError('提醒已处理或关联已更改。');
        if(cmd.minutes!==undefined){
          if(cmd.minutes!==60&&cmd.minutes!==1440)throw new InputError('请选择稍后提醒的时间。')
          const now=Date.now(),next=new Map([...snoozed].filter(([,at])=>at>now))
          next.set(id,now+cmd.minutes*60000)
          await save(records,manual,notes,reviews,preferences,seen,healthLogs,schedules,next)
        }else await save(records,manual,notes,reviews,preferences,new Set(seen).add(id));
        return {goalId};
      });
    },
    review(goalId:string) {
      return Object.hasOwn(reviews,goalId) ? structuredClone(reviews[goalId]) : undefined;
    },
    recoverDelivery(goalId:string, review:Retrospective) {
      return serialize(async()=>{
        const goal=runtime.goalTree.service.get(asGoalId(goalId));
        if (!healthy || !goal || goal.clearedAt!==undefined || goal.outcome!=='success' ||
          goal.revision!==review.revision+1 || !validFrozenCoverage(review) || review.frozen!==false ||
          JSON.stringify(goal.completionCriteria)!==JSON.stringify(review.criteria)) throw Error('Delivery revision mismatch');
        const frozen={...review,frozen:true,revision:goal.revision,at:goal.updatedAt};
        if (Object.hasOwn(reviews,goalId)) {
          if (JSON.stringify(reviews[goalId])!==JSON.stringify(frozen)) throw Error('Conflicting delivery snapshot');
          return;
        }
        await save(records,manual,notes,{...reviews,[goalId]:frozen});
      });
    },
    deliver(goalId:string, preview:()=>Retrospective, complete:()=>Promise<unknown>,
      prepare?:(snapshot:Retrospective)=>Promise<void>) {
      return serialize(async () => {
        if (!healthy || Object.hasOwn(reviews,goalId)) throw new InputError('请核对交付记录。');
        const review = structuredClone(preview());
        await prepare?.(review);
        await complete();
        const goal = runtime.goalTree.service.get(asGoalId(goalId));
        if (goal?.outcome!=='success') throw Error('Delivery could not be verified');
        await save(records, manual, notes, {...reviews, [goalId]: {...review, frozen:true, revision:goal.revision, at:goal.updatedAt}});
        return {goalId};
      });
    },
    memory(goalId: string) {
      const all = notes.filter(n => n.goalId === goalId).reverse();
      const successors = new Map(all.filter(n=>n.supersedes).map(n=>[n.supersedes!,n.id]));
      const replaced = new Set(successors.keys());
      return { notes: all.filter(n=>!replaced.has(n.id)), noteHistory: all.filter(n=>replaced.has(n.id)).reduce<ProjectNote[]>((history,n)=>{const supersededBy=successors.get(n.id);history.push(supersededBy?{...n,supersededBy}:n);return history},[]), changes: records.filter(r => r.goalId === goalId).slice(-20).reverse() };
    },
    note(cmd: Record<string, unknown>, sessionId?: string) {
      return serialize(async () => {
        const goalId = field(cmd.goalId);
        const goal = runtime.goalTree.service.get(asGoalId(goalId));
        if (!goal || goal.clearedAt !== undefined) throw new InputError('目标已移除。');
        if (sessionId && !allLinks().some(l=>l.goalId===goalId && l.sessionId===sessionId)) throw new InputError('当前会话未关联此目标。');
        const source = sessionId ? 'DSH会话 '+field(sessionId,256) : 'TDA工作区';
        if (cmd.action === 'resolve-question') {
          const item = notes.find(n => n.id === cmd.noteId && n.goalId === goalId && n.kind === '待确认' && !n.resolvedAt && !notes.some(next=>next.supersedes===n.id));
          if (!item) throw new InputError('问题已处理，请刷新。');
          await save(records, manual, notes.map(n => n === item ? { ...n, resolvedAt:Date.now() } : n));
          return {goalId,noteId:item.id,resolved:true};
        }
        let metadata:ReturnType<typeof noteEvidence>;
        try{metadata=noteEvidence(cmd)}catch(e){throw new InputError((e as Error).message)}
        const sameEvidence=(n:ProjectNote)=>JSON.stringify(noteEvidence(n as unknown as Record<string,unknown>))===JSON.stringify(metadata);
        if (cmd.action === 'revise-project-note') {
          const text = field(cmd.text,480);
          const previous = notes.find(n=>n.id===cmd.noteId && n.goalId===goalId && n.kind==='决定' && !n.resolvedAt);
          if (!previous) throw new InputError('原决定不存在或已解决，请刷新。');
          const retry=notes.find(n=>n.supersedes===previous.id && n.text===text && n.source===source && sameEvidence(n));
          if (retry) return {goalId,noteId:retry.id,revision:retry.revision??2,...(retry.source?{source:retry.source}:{})};
          if (notes.some(n=>n.supersedes===previous.id)) throw new InputError('此决定已有新版本，请刷新后从当前版本继续。');
          if (text===previous.text && previous.source===source && sameEvidence(previous)) throw new InputError('决定内容、来源和依据没有变化。');
          const revision={id:randomUUID(),goalId,kind:'决定' as const,text,at:Date.now(),revision:(previous.revision??1)+1,source,supersedes:previous.id,...metadata};
          await save(records,manual,[...notes,revision]);
          return {goalId,noteId:revision.id,revision:revision.revision,supersedes:previous.id,source};
        }
        const kind = noteKinds.find(k => k === cmd.kind);
        if (!kind) throw new InputError('请选择记录类型。');
        const text = field(cmd.text, 480);
        const existing=notes.find(n=>n.goalId===goalId && !n.resolvedAt && n.kind===kind && n.text===text && n.source===source && sameEvidence(n) && !notes.some(next=>next.supersedes===n.id));
        if (existing) return {goalId,noteId:existing.id,revision:existing.revision??1,...(existing.source?{source:existing.source}:{}),duplicate:true};
        const note={id:randomUUID(),goalId,kind,text,at:Date.now(),revision:1,source,...metadata};
        await save(records, manual, [...notes,note]);
        return {goalId,noteId:note.id,revision:note.revision,source,duplicate:false};
      });
    },
    bind(cmd: Record<string, unknown>, online: () => string[]) {
      return serialize(async () => {
        const goalId = field(cmd.goalId);
        const sessionId = field(cmd.sessionId, 256);
        const goal = runtime.goalTree.service.get(asGoalId(goalId));
        if (!goal || goal.clearedAt !== undefined || goal.revision !== cmd.revision) throw new InputError('目标已变化，请刷新。');
        if (cmd.action === 'set-project-notify') {
          const found = allLinks().find(l=>l.goalId===goalId && l.sessionId===sessionId && l.draftId===cmd.binding);
          if(!found) throw new InputError('未找到此关联。');
          const notify=field(cmd.notify,32) as ProjectNotify;
          if(!['important','all','off'].includes(notify)) throw new InputError('消息偏好无效。');
          if (found.manual) await save(records,manual.map(l=>l.draftId===found.draftId?{...l,notify}:l));
          else await save(records,manual,notes,reviews,new Map(preferences).set(found.draftId,notify));
          return {goalId,notify};
        }
        if (cmd.action === 'connect-project') {
          if (!online().includes(sessionId)) throw new InputError('此会话已离线，请重新打开。');
          if (allLinks().some(l => l.goalId === goalId && l.sessionId === sessionId)) throw new InputError('此会话已经关联。');
          await save(records, [...manual, { goalId, sessionId, draftId: randomUUID(), manual: true }]);
        } else {
          const found = manual.find(l => l.goalId === goalId && l.sessionId === sessionId && l.draftId === cmd.binding);
          if (!found) throw new InputError('未找到此手动关联。');
          await save(records.map(r => r.state === 'pending' && r.sessionId === sessionId && r.goalId === goalId ?
            { ...r, state: 'declined' } : r), manual.filter(l => l !== found));
        }
        return { goalId };
      });
    },
    get healthy() { return healthy; },
    list(snapshot: OrchestrationSnapshot | undefined) {
      return records.filter(r => r.state === 'pending').map(r => view(r, snapshot));
    },
    history(sessionId: string) { return records.filter(r => r.sessionId === sessionId).slice(-20); },
    propose(sessionId: string, args: Record<string, unknown>) {
      return serialize(async () => {
        const taskId = field(args.taskId);
        const goalId = field(args.goalId);
        if (!allLinks().some(l => l.goalId === goalId && l.sessionId === sessionId)) throw new InputError('请在原始会话中修改目标。');
        const task = runtime.taskPool.service.get(asTaskId(taskId));
        const goal = runtime.goalTree.service.get(asGoalId(goalId));
        if (!task || !goal || task.goalId !== goalId || task.revision !== args.revision) throw new InputError('请重新查询任务与版本。');
        const operation=args.operation
        const update:Partial<TaskChange>={}
        if(operation==='goal'){
          if(args.goalRevision!==goal.revision||!Array.isArray(args.criteria)||!args.criteria.length||args.criteria.length>12)throw new InputError('请重新核对目标版本及验收标准。')
          update.operation=operation;update.goalRevision=goal.revision
          update.criteria=args.criteria.map(c=>field(c,240));update.oldCriteria=[...goal.completionCriteria]
          if(new Set(update.criteria).size!==update.criteria.length)throw new InputError('验收标准不能重复。')
        }else if(operation==='dependencies'){
          if(!Array.isArray(args.dependencies)||args.dependencies.length>20)throw new InputError('请提供完整前置编号列表。')
          update.operation=operation;update.dependencies=args.dependencies.map(v=>field(v));update.prior=[...task.blockedBy]
          const seen=new Set<string>()
          const visit=(id:string)=>{
            if(id===taskId)throw new InputError('依赖不能形成循环。')
            if(seen.has(id))return
            seen.add(id)
            const item=runtime.taskPool.service.get(asTaskId(id))
            if(!item||item.goalId!==goalId||item.deletedAt!==undefined||item.proposal?.status==='rejected')throw new InputError('前置任务必须属于当前项目。')
            item.blockedBy.forEach(visit)
          }
          if(new Set(update.dependencies).size!==update.dependencies.length)throw new InputError('前置编号不能重复。')
          update.dependencies.forEach(visit)
        }else if(operation==='pause'||operation==='resume')update.operation=operation
        else if(operation!==undefined)throw new InputError('不支持此变更。')
        const subject = operation==='pause'?'暂停 · '+task.subject:operation==='resume'?'恢复 · '+task.subject:operation==='dependencies'?'调整依赖 · '+task.subject:field(args.subject);
        if (!operation&&subject === task.subject) throw new InputError('任务内容没有变化。');
        const reason = field(args.reason, 240);
        const id = createHash('sha256').update(JSON.stringify([sessionId,goalId,taskId,task.revision,subject,reason,...(operation?[update]:[])])).digest('hex');
        const previous = records.find(r => r.id === id);
        if (previous) return previous;
        const request: TaskChange = { ...update,id, taskId, goalId, sessionId, objective: goal.objective, before: task.subject,
          subject, revision: task.revision, reason, createdAt: Date.now(), state: 'pending' };
        const { blocked } = view(request, runs());
        if (blocked) throw new InputError(blocked);
        await save([...records,request]);
        return request;
      });
    },
    decide(cmd: Record<string, unknown>) {
      return serialize(async () => {
        const r = records.find(x => x.id === cmd.changeId);
        if (!r || r.state !== 'pending' || r.taskId !== cmd.taskId || r.revision !== cmd.revision || typeof cmd.approve !== 'boolean') {
          throw new InputError('变更单已处理或版本已变化。');
        }
        if (cmd.approve) {
          const { blocked } = view(r, runs());
          if (blocked) throw new InputError(blocked);
          try {
            const pool=runtime.taskPool.service,id=asTaskId(r.taskId),ref={expectedRevision:r.revision}
            if(r.operation==='goal')await runtime.goalTree.service.edit('human',asGoalId(r.goalId),{expectedRevision:r.goalRevision!},{objective:r.subject,completionCriteria:r.criteria!})
            else if(r.operation==='pause')await pool.pause('human',id,ref)
            else if(r.operation==='resume')await pool.resume('human',id,ref)
            else if(r.operation==='dependencies')await pool.edit('human',id,ref,{blockedBy:r.dependencies!.map(x=>asTaskId(x))})
            else await pool.edit('human',id,ref,{subject:r.subject})
          } catch (e) {
            if (e instanceof TdaError) throw new InputError('任务状态已变化，请刷新后重新核对。');
            throw e;
          }
        }
        await save(records.map(x => x.id !== r.id ? x : { ...x, state: cmd.approve ? 'accepted' : 'declined' }));
        return { goalId: r.goalId, taskId: r.taskId };
      });
    },
    drain: () => queue,
  };
}
export type ProjectChanges = Awaited<ReturnType<typeof openProjectChanges>>;
export type ProjectServices = { changes: ProjectChanges; runs: () => OrchestrationSnapshot | undefined };
export type ProjectTool = DshToolDefinition;
