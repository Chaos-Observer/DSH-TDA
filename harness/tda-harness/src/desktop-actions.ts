import {formatIssue,formats} from '../../../bundles/dsh-tda-harness/deliverables.ts'
import {targets,standardsFor,verdict} from './delegation.ts'
import {diagnostics} from './desktop-diagnostics.ts'
import {acceptance} from './acceptance.ts';
import type { Retrospective } from '../../../bundles/dsh-tda-harness/brief-domain.ts';
import { sourceChange } from './source-change.ts';
import {sourceBatch,assertNoSourceBatch} from './source-batch.ts';
import type { FileReceipt } from '../../../bundles/dsh-tda-harness/file-review.ts';
import { desktopFile, fileStatuses, validReceipt } from './desktop-files.ts';
import { artifacts } from '../../../bundles/dsh-tda-harness/artifact-domain.ts';
import { projectBrief } from './project-brief.ts';
import { links, type ProjectChanges } from './project-tools.ts';
import { discussionSource } from './conversation.ts';
import { buildId } from '../../../bundles/dsh-tda-harness/build.ts';
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { asGoalId, asTaskId, asSessionId, asEntryId } from '@tda/kernel';
import type { TdaRuntime } from './runtime.ts';

const personal = asSessionId('tda-desktop-human');
const origin = 'dsh-app://app';
const host = '127.0.0.1';
// Allow the full 20 × 120 character plan including JSON escaping and dependencies.
const limit = 16 * 1024;
import { desktopField as field, DesktopInputError as InputError } from './desktop-input.ts';
import type { GetModel } from './desktop-model.ts';
import { openDesktopOrchestration } from './desktop-orchestration.ts';

function previewAgentPlan(runtime: TdaRuntime, body: Record<string, unknown>) {
  if (!Array.isArray(body.steps) || body.steps.length < 1 || body.steps.length > 20) {
    throw new InputError('计划需要 1 至 20 步才能预览协作。');
  }
  const steps = body.steps.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw new InputError('第 ' + (index + 1) + ' 步格式无效。');
    const step = raw as { name?: unknown; after?: unknown };
    const name = field(step.name, 120);
    const after = step.after === undefined ? [] : step.after;
    if (!Array.isArray(after) || after.some(parent => !Number.isInteger(parent) || parent < 0 || parent >= index)) {
      throw new InputError('第 ' + (index + 1) + ' 步的前置依赖无效。');
    }
    return { name, after: [...new Set(after as number[])] };
  });
  const depth: number[] = [];
  const layers: number[][] = [];
  for (const [index, step] of steps.entries()) {
    const level = step.after.reduce((max, parent) => Math.max(max, (depth[parent] ?? 0) + 1), 0);
    depth[index] = level;
    (layers[level] ??= []).push(index);
  }
  const policies = runtime.dispatch.service.policy();
  const rolePolicies = Array.isArray(policies) ? policies : [policies];
  const capabilities = runtime.dispatch.provider.capabilities;
  const missingCapabilities = Object.entries(capabilities).filter(([, supported]) => !supported).map(([name]) => name);
  const parallelLimit = Math.max(0, Math.floor(Math.min(...rolePolicies.map(policy => policy.maxParallel))));
  const independent = layers[0]?.length ?? 0;
  return {
    goalId: '',
    preview: {
      provider: runtime.dispatch.provider.name,
      layers,
      parallelLimit,
      independent,
      total: steps.length,
      roles: rolePolicies.map(policy => ({ role: policy.role, maxParallel: policy.maxParallel, sandbox: policy.sandbox })),
      capabilities,
      missingCapabilities,
      startsAgent: false,
      requiresApproval: true,
    },
  };
}

export async function desktopAction(runtime: TdaRuntime, body: Record<string, unknown>) {
  const pool = runtime.taskPool.service;
  const goals = runtime.goalTree.service;
  if (body.action === 'preview-agent-plan') return previewAgentPlan(runtime, body);
  if (body.action === 'goal') {
    const objective = field(body.objective);
    const completionCriteria = body.criteria ? (typeof body.criteria==='string'?body.criteria.split(/\r?\n/):[body.criteria]).map(v=>field(v,240)) : [];
    if(completionCriteria.length>12||new Set(completionCriteria).size!==completionCriteria.length)throw new InputError('请填写最多 12 条不重复的验收标准。');
    if(body.draftId!==undefined){
      const draft=runtime.intake.service.draft(field(body.draftId));
      if(!draft?.source||draft.status!=='queued')throw new InputError('请重新核对草稿。');
      const current=discussionSource(draft.source.messageId,runtime.timeline.service.get(asEntryId(draft.rawEntryId))?.content??'');
      if(current?.questions?.length)throw new InputError('请先确认草稿中的问题。');
    }
    const create=async()=>String((await goals.create('human',{objective,completionCriteria})).id);
    const goalId=body.draftId===undefined?await create():await runtime.intake.service.beginDesktopGoal(field(body.draftId),Number(body.draftRevision),create);
    if(!goalId)throw new InputError('草稿已更新或正在建立目标，请重新打开收件箱核对。');
    return {goalId:asGoalId(goalId)};
  }
  if (body.action === 'link-inbox') {
    const draftId = field(body.draftId);
    const goalId = asGoalId(field(body.goalId));
    const draft = runtime.intake.service.draft(draftId);
    if (!draft?.source || (draft.status !== 'queued' && draft.desktopGoalId !== goalId) ||
        (draft.preparingGoalId&&draft.preparingGoalId!==goalId) || !goals.get(goalId) || !pool.list({ goalId }).length) throw new InputError('需求已处理或目标没有任务。');
    await runtime.intake.service.linkDesktopGoal(draftId, goalId);
    return { goalId };
  }
  if (body.action === 'deliver') {
    const goalId = asGoalId(field(body.goalId));
    const goal = goals.get(goalId);
    if (!goal || goal.clearedAt !== undefined || goal.phase !== 'active' || goal.revision !== body.revision) {
      throw new InputError('目标已经变化，请刷新交付清单。');
    }
    const tasks = pool.list({ goalId }).filter(t => t.proposal?.status !== 'rejected');
    if (!tasks.length || tasks.some(t => t.phase !== 'complete' || t.outcome !== 'success' ||
      !t.evidence?.some(item => item.trim()) || t.proposal?.status === 'pending_approval')) {
      throw new InputError('请先逐项验收，并为每项任务保留证据。');
    }
    if (goals.tree().some(child => child.parentId === goalId && child.outcome !== 'success')) {
      throw new InputError('请先完成所有子目标。');
    }
    if (body.manifest !== manifest(runtime, goalId)) throw new InputError('交付清单已变化，请重新核对。');
    acceptance(runtime,body);
    await goals.complete('human', goalId, { expectedRevision: goal.revision }, 'success');
    return { goalId };
  }
  if (body.action === 'create') {
    const goalId = asGoalId(field(body.goalId));
    const goal = goals.get(goalId);
    if (!goal || goal.phase !== 'active' || goal.clearedAt !== undefined) throw new InputError('请先选择活跃目标。');
    const subject = field(body.subject);
    const refs = body.predecessors ?? (body.predecessor ? [body.predecessor] : []);
    if (!Array.isArray(refs) || refs.length > 20) throw new InputError('前置任务数量无效。');
    const blockedBy = [...new Set(refs.map(value => asTaskId(field(value))))];
    if (blockedBy.some(id => pool.get(id)?.goalId !== goalId)) {
      throw new InputError('前置任务必须属于当前目标。');
    }
    const task = await pool.create('human', { goalId, subject, blockedBy });
    return { taskId: task.id, goalId };
  }
  const id = asTaskId(field(body.taskId));
  const task = pool.get(id);
  if (!task || task.deletedAt !== undefined || task.revision !== body.revision) {
    throw new InputError('任务已经变化，请刷新后再操作。');
  }
  if (body.action === 'decide-task') {
    if (task.phase !== 'active' || task.proposal?.status !== 'pending_approval' || typeof body.approve !== 'boolean' ||
        goals.get(asGoalId(task.goalId))?.phase !== 'active') throw new InputError('这项提议已无法处理，请刷新。');
    const note = body.approve ? undefined : field(body.note, 240);
    await pool.approveProposal('human', id, { expectedRevision: task.revision }, body.approve, note);
    return { taskId: id, goalId: task.goalId };
  }
  if (task.phase === 'complete' || task.recurrence || (task.ownerId && task.ownerId !== personal) || (task.proposal ? task.proposal.status !== 'approved' : task.proposedBy !== 'human')) {
    throw new InputError('仅可操作未被认领的一次性人工任务。');
  }
  const ref = { expectedRevision: task.revision };
  const ready = () => {
    const goal = goals.get(asGoalId(task.goalId));
    if (goal?.phase !== 'active' || goal.clearedAt !== undefined || task.budget.zone !== 'normal') {
      throw new InputError('请先检查目标状态与任务预算。');
    }
    if (task.blockedBy.some(dep => {
      const parent = pool.get(asTaskId(dep));
      return !parent || parent.deletedAt !== undefined || parent.outcome !== 'success';
    })) {
      throw new InputError('请先完成前置任务。');
    }
  };
  switch (body.action) {
    case 'start':
      if (task.phase !== 'active' || task.stage !== 'planning') throw new InputError('仅可开始待执行任务。');
      ready();
      await pool.claim('human', id, ref, personal);
      break;
    case 'progress':
      if (task.phase !== 'active' || task.stage !== 'executing' || typeof body.note !== 'string' ||
          !body.note.trim() || body.note.length > 4000) throw new InputError('请在执行中填写 1 至 4000 字的工作记录。');
      await pool.edit('human', id, ref, { progress: body.note.trim() });
      break;
    case 'review':
      if (task.phase !== 'active' || task.stage !== 'executing') throw new InputError('请先开始任务。');
      ready();
      await pool.edit('human', id, ref, { stage: 'verifying' });
      break;
    case 'rework':
      if (task.phase !== 'active' || task.stage !== 'verifying') throw new InputError('任务尚未提交验收。');
      await pool.edit('human', id, ref, { stage: 'executing',...(body.note?{
        description:[task.description,'退回 v'+task.revision+' · '+field(body.note,240)].filter(Boolean).join('\n')
      }:{}) });
      break;
    case 'pause':
      if (task.phase !== 'active') throw new InputError('仅可暂停活跃任务。');
      await pool.pause('human', id, ref); break;
    case 'resume':
      if (task.phase === 'active') throw new InputError('任务已恢复。');
      await pool.resume('human', id, ref); break;
    case 'block':
      if (task.phase !== 'active') throw new InputError('仅可阻塞活跃任务。');
      await pool.block('human', id, ref, { code: 'manual', message: field(typeof body.note === 'string' ? body.note.replace(/[\r\n]+/g, ' ') : body.note, 240) });
      break;
    case 'finish':
      if (task.phase !== 'active' || task.stage !== 'verifying') throw new InputError('请先提交验收。');
      ready();
      await pool.complete('human', id, ref, { outcome: 'success', evidence: [field(typeof body.note === 'string' ? body.note.replace(/[\r\n]+/g, ' ') : body.note, 160)] });
      break;
    default: throw new InputError('未知操作。');
  }
  return { taskId: id, goalId: task.goalId };
}

function manifest(runtime: TdaRuntime, goalId: string) {
  const tasks = runtime.taskPool.service.list({ goalId: asGoalId(goalId) });
  return createHash('sha256').update(JSON.stringify(tasks.map(t => [t.id, t.revision]).sort())).digest('hex');
}

// Desktop-only transport. The existing read-only dashboard never accepts commands.
export async function startDesktopActions(runtime: TdaRuntime, port: number, directory?: string, getModel?: GetModel, native?: import('./desktop-native.ts').NativeBridge, projectChanges?: ProjectChanges) {
  const scope = directory ? createHash('sha256').update(directory).digest('hex').slice(0, 24) : randomUUID();
  const key = randomUUID();
  const diagnostic=diagnostics(runtime)
  const orchestration = await openDesktopOrchestration(runtime, directory, getModel, native,
    ()=>projectChanges?.list(undefined).map(c=>c.taskId)??[],
    (goalId,sessionId)=>!!projectChanges?.links().some(l=>l.goalId===goalId&&l.sessionId===sessionId));
  type ActionResult = { goalId: string; source?: { id: string; sessionId: string } | string } | Awaited<ReturnType<typeof desktopAction>> | Awaited<ReturnType<typeof orchestration.prepare>> | Awaited<ReturnType<typeof desktopFile>>;
  type DeliveryIntent = {goalId:string; manifest:string; review:Retrospective};
  const seal=(id:string,bodyHash:string,intent:DeliveryIntent)=>
    createHash('sha256').update(JSON.stringify([scope,id,bodyHash,intent])).digest('hex');
  type JournalEntry = { id: string; bodyHash: string; state: 'pending'; dispatch?:{planId:string;count:number;key:string}; delivery?:DeliveryIntent; checksum?:string } | { id: string; bodyHash: string; state: 'complete'; result: ActionResult };
  const requests = new Map<string, { bodyHash: string; result: Promise<ActionResult> }>();
  // Keep the latest receipt for each version independently of the bounded retry history.
  const receipts = new Map<string, FileReceipt>();
  const journalEntries = new Map<string, JournalEntry>();
  const journal = directory ? join(directory, 'desktop-requests.json') : undefined;
  let journalHealthy = true;
  let uncertainRequest = false;
  let commands = Promise.resolve();
  let writeQueue: Promise<void> = Promise.resolve();
  if (journal) {
    try {
      const stored: unknown = JSON.parse(await readFile(journal, 'utf8'));
      if (!stored || typeof stored !== 'object' || (stored as { version?: unknown }).version !== 1 || !Array.isArray((stored as { entries?: unknown }).entries)) {
        throw new Error('Invalid desktop request journal');
      }
      const files = (stored as { files?: unknown }).files;
      if (files !== undefined) {
        if (!Array.isArray(files) || !files.every(validReceipt)) throw Error('Invalid file history');
        for (const receipt of files) receipts.set(receipt.name, receipt);
      }
      for (const item of (stored as { entries: unknown[] }).entries.slice(-512)) {
        if (!item || typeof item !== 'object') throw new Error('Invalid desktop request entry');
        const entry = item as Partial<JournalEntry>;
        if (typeof entry.id !== 'string' || typeof entry.bodyHash !== 'string' || !/^[a-f0-9]{64}$/.test(entry.bodyHash) ||
            (entry.state !== 'pending' && entry.state !== 'complete')) {
          throw new Error('Invalid desktop request entry');
        }
        if (entry.state === 'complete') {
          const complete = item as Partial<Extract<JournalEntry, { state: 'complete' }>>;
          if (!complete.result || typeof complete.result !== 'object' || typeof complete.result.goalId !== 'string' ||
              ((complete.result as { taskId?: unknown }).taskId !== undefined && typeof (complete.result as { taskId?: unknown }).taskId !== 'string')) throw new Error('Invalid completed request entry');
          const valid = complete as Extract<JournalEntry, { state: 'complete' }>;
          if (files === undefined && 'receipt' in valid.result && validReceipt(valid.result.receipt)) {
            receipts.set(valid.result.receipt.name, valid.result.receipt);
          }
          journalEntries.set(valid.id, valid);
          requests.set(valid.id, { bodyHash: valid.bodyHash, result: Promise.resolve(valid.result) });
        } else {
          const pending = entry as Extract<JournalEntry, { state: 'pending' }>;
          journalEntries.set(pending.id, pending);
          uncertainRequest = true;
        }
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        journalHealthy = false;
        console.warn('[tda-harness] Desktop request history is unavailable. Writes are paused to prevent duplicate actions.');
      }
    }
  }
  const persistRequests = () => {
    if (!journal || !directory) return Promise.resolve();
    const payload = JSON.stringify({ version: 1, files: [...receipts.values()], entries: [...journalEntries.values()].slice(-512) });
    const operation = writeQueue.then(async () => {
      await mkdir(directory, { recursive: true });
      const temporary = journal + '.' + randomUUID() + '.tmp';
      await writeFile(temporary, payload, { encoding: 'utf8', flag: 'wx', flush:true });
      await rename(temporary, journal);
    });
    writeQueue = operation;
    return operation.catch(error => {
      journalHealthy = false;
      throw error;
    });
  };
  // Reconcile an interrupted dispatch only when the exact run group was committed.
  // No request is submitted during recovery, including on a missing or torn journal.
  const dispatchSeal=(id:string,hash:string,planId:string,count:number)=>
    createHash('sha256').update(JSON.stringify([scope,'dispatch-v1',id,hash,planId,count])).digest('hex');
  if(journalHealthy&&uncertainRequest&&orchestration.healthy){
    const pending=[...journalEntries.values()].filter(e=>e.state==='pending');
    const item=pending[0];
    if(pending.length===1&&item?.dispatch&&!item.delivery){
      const {planId,count,key}=item.dispatch;
      const matching=orchestration.snapshot().plans.flatMap(plan=>(plan.runs??[])
        .filter(r=>r.dispatchKey===key).map(run=>({plan,run})));
      const first=matching[0];
      if(first&&(Number.isInteger(count)&&count>=1&&count<=4)&&typeof planId==='string'&&matching.length===count&&
         typeof key==='string'&&key===dispatchSeal(item.id,item.bodyHash,planId,count)&&
         new Set(matching.map(v=>v.run.taskId)).size===count&&
         matching.every(({plan,run})=>plan.id===planId&&run.state!=='running'&&
           (count===1?!run.batchId:!!run.batchId&&run.batchId===first.run.batchId))){
        const result={goalId:first.plan.goalId,planId};
        journalEntries.set(item.id,{id:item.id,bodyHash:item.bodyHash,state:'complete',result});
        requests.set(item.id,{bodyHash:item.bodyHash,result:Promise.resolve(result)});
        await persistRequests();
        uncertainRequest=false;
      }
    }
  }
  // Reconcile only a single, verified delivery. Never repeat a completion or derive
  // historical evidence from new notes, later runs or current risk calculations.
  if (journalHealthy && uncertainRequest && projectChanges?.healthy) {
    const pending=[...journalEntries.values()].filter(e=>e.state==='pending');
    const entry=pending[0];
    if (pending.length===1 && entry?.delivery) {
      try {
        const intent=entry.delivery;
        const {goalId,review}=intent;
        const goal=runtime.goalTree.service.get(asGoalId(goalId));
        if (entry.checksum!==seal(entry.id,entry.bodyHash,intent) || !goal || goal.clearedAt!==undefined ||
            intent.manifest!==manifest(runtime,goalId) || review.frozen!==false || !Number.isSafeInteger(review.revision))
          throw Error('Unverified delivery');
        if(goal.phase==='active' && goal.revision===review.revision && !projectChanges.review(goalId)) {
          journalEntries.delete(entry.id);
        } else {
          await projectChanges.recoverDelivery(goalId,review);
          const result={goalId};
          journalEntries.set(entry.id,{id:entry.id,bodyHash:entry.bodyHash,state:'complete',result});
          requests.set(entry.id,{bodyHash:entry.bodyHash,result:Promise.resolve(result)});
        }
        await persistRequests();
        uncertainRequest=false;
      } catch {
        console.warn('[tda-harness] Delivery recovery requires review. Writes remain paused.');
      }
    }
  }
  const changes = new Map<string, { revision: number; rows: { revision: number; at: number; action: string }[] }>();
  const handleSource = async (cmd:Record<string,unknown>)=>{
    if (!directory || !projectChanges?.healthy || !native || !journalHealthy || uncertainRequest ||
        !orchestration.healthy || cmd.build!==buildId || cmd.scope!==scope) throw new InputError('请重新打开工作区。');
    const goalId=field(cmd.goalId),taskId=field(cmd.taskId);
    const roots=()=>native.roots().filter(r=>projectChanges.links().some(l=>l.sessionId===r.sessionId && l.goalId===goalId));
    const task=runtime.taskPool.service.get(asTaskId(taskId));
    if (!task || task.deletedAt!==undefined || task.goalId!==goalId || task.revision!==cmd.revision) throw new InputError('任务版本已更新。');
    if (cmd.action==='source-roots') return {goalId,roots:roots()};
    const choice=roots().find(r=>r.sessionId===cmd.sessionId && r.root===cmd.root);
    if (!choice) throw new InputError('请先关联有工作目录的在线会话。');
    const valid=()=>{
      const goal=runtime.goalTree.service.get(asGoalId(goalId));
      const current=runtime.taskPool.service.get(asTaskId(taskId));
      return !!goal && goal.clearedAt===undefined && !!current && current.goalId===goalId &&
        current.deletedAt===undefined && current.revision===task.revision && !orchestration.running(taskId) &&
        roots().some(r=>r.sessionId===choice.sessionId && r.root===choice.root) &&
        (cmd.action==='source-history' || cmd.action==='source-recover' || cmd.action==='source-restore' || ['source-batch-history','source-batch-recover','source-batch-restore','source-batch-retain'].includes(cmd.action as string) ||
        (goal.phase==='active' && current.phase==='active' && current.budget.zone==='normal' &&
          !current.recurrence && (!current.ownerId || current.ownerId===personal) &&
          (current.proposal?current.proposal.status==='approved':current.proposedBy==='human') &&
          current.blockedBy.every(id=>runtime.taskPool.service.get(asTaskId(id))?.outcome==='success')));
    };
    const context={...choice,goalId,taskId,directory,revision:task.revision};
    if (['source-batch-preview','source-batch-apply','source-batch-history','source-batch-recover','source-batch-restore','source-batch-retain'].includes(String(cmd.action))) {
      return {goalId,batch:await sourceBatch(context,cmd,valid)};
    }
    await assertNoSourceBatch(context);
    return sourceChange(context,cmd,valid);
  };
  const handleFile = (cmd: Record<string, unknown>) => {
    if (cmd.scope !== scope || cmd.build !== buildId) throw new InputError('工作区或版本已切换，请重新预览。');
    const snap = runtime.display!.service.snapshot();
    const row = snap.panorama.find(t => t.id === cmd.taskId && t.goalId === cmd.goalId);
    const summary = snap.overview.goals.find(g => g.goalId === cmd.goalId);
    const task = row && runtime.taskPool.service.get(asTaskId(row.id));
    const goal = summary && runtime.goalTree.service.get(asGoalId(summary.goalId));
    if (!row || !summary || !goal || !task || task.deletedAt !== undefined || task.revision !== cmd.revision) {
      throw new InputError('任务版本已变化，请刷新成果。');
    }
    const list = artifacts([{ ...summary, criteria: goal.completionCriteria }],
      [{ ...row, revision: task.revision, ...(task.progress ? { progress: task.progress } : {}) }], orchestration.snapshot());
    const item = list.find(a => a.id === cmd.artifactId);
    if (!item) throw new InputError('未找到此成果版本。');
    return desktopFile(directory, item, cmd, name => receipts.get(name));
  };
  const server = createServer(async (req, res) => {
    const authority = host + ':' + req.socket.localPort;
    if (req.headers.host !== authority || req.headers.origin !== origin || req.url !== '/desktop') {
      res.writeHead(403).end();
      return;
    }
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const reply = (code: number, value: unknown) => res.writeHead(code).end(JSON.stringify(value));
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'content-type, x-tda-desktop' }).end();
        return;
      }
      if (req.method === 'GET') {
        const snapshot = runtime.display!.service.snapshot();
        const pool = runtime.taskPool.service;
        const panorama = snapshot.panorama.map(item => {
          const t = pool.get(asTaskId(item.id));
          if (t && changes.get(item.id)?.revision !== t.revision) {
            const rows = pool.history(t.id).slice(-24).map(({ revision, at, operation }) => ({ revision, at, action: operation }));
            changes.set(item.id, { revision: t.revision, rows });
          }
          return { ...item, priority: t?.priority, history: changes.get(item.id)?.rows, revision: t?.revision, proposalStatus: t?.proposal?.status,
            proposalReason: t?.proposal?.reason, description: t?.description, progress: t?.progress,
            manual: !!t && (t.proposal ? t.proposal.status === 'approved' : t.proposedBy === 'human') && (!t.ownerId || t.ownerId === personal) && !t.recurrence && !t.deletedAt };
        });
        const goals = snapshot.overview.goals.map(g => ({
          ...g,schedule:projectChanges?.schedule(g.goalId), criteria: runtime.goalTree.service.get(asGoalId(g.goalId))?.completionCriteria,
          revision: runtime.goalTree.service.get(asGoalId(g.goalId))?.revision,
          outcome: runtime.goalTree.service.get(asGoalId(g.goalId))?.outcome,
          manifest: manifest(runtime, g.goalId), coverage:projectChanges?.review(g.goalId)?.coverage,
        }));
        const discussionPlans = runtime.intake.service.inbox().flatMap(d => {
          if (!d.source?.messageId.startsWith('tda-plan-')) return [];
          const plan = discussionSource(d.source.messageId, runtime.timeline.service.get(asEntryId(d.rawEntryId))?.content ?? '');
          return plan ? [{ id: d.id, title: plan.title, count: plan.steps.length, version:(d.priorEntries?.length??0)+1, questions:plan.questions?.length??0 }] : [];
        });
        const work = orchestration.snapshot();
        work.diagnostics=diagnostic();
        reply(200, { key, scope, projectVersion: projectChanges ? 1 : 0, briefVersion: projectChanges ? 1 : 0, changesHealthy: projectChanges?.healthy,
          notices: projectChanges?.notices(work) ?? [], changes: projectChanges?.list(work) ?? [], projectLinks: projectChanges?.links() ?? links(runtime), discussionVersion: 1, discussionPlans, planVersion: 1, agentPreviewVersion: 1, workspaceVersion: 2, nativeVersion: 1, build: buildId, actionsReady: journalHealthy && !uncertainRequest && orchestration.healthy, orchestration: work, pendingRecovery: uncertainRequest, snapshot: { ...snapshot, panorama, overview: { ...snapshot.overview, goals } } });
        return;
      }
      if (req.method !== 'POST' || req.headers['x-tda-desktop'] !== key || req.headers['content-type'] !== 'application/json') {
        reply(403, { error: '连接已更新，请刷新后再操作。' });
        return;
      }
      let size = 0;
      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) { reply(413, { error: '提交内容过长。' }); return; }
        chunks.push(chunk);
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      const cmd = JSON.parse(raw);
      const id = field(cmd?.requestId, 80);
      if (['source-roots','source-preview','source-history','source-apply','source-restore','source-recover','source-batch-preview','source-batch-apply','source-batch-history','source-batch-recover','source-batch-restore','source-batch-retain'].includes(cmd.action)) {
        const response=commands.then(()=>{
          if(!orchestration.sourceEnabled&&!['source-roots','source-history','source-restore','source-recover','source-batch-history','source-batch-restore','source-batch-recover','source-batch-retain'].includes(cmd.action))throw new InputError('工作区已关闭项目文件编辑，仍可恢复历史修改。')
          return handleSource(cmd)
        });
        commands=response.then(()=>{},()=>{});
        reply(200,await response);
        return;
      }
      // Pure plan queries must never evict a write receipt or leave a pending write.
      if (cmd.action === 'file-statuses') {
        if (!directory || cmd.scope !== scope || cmd.build !== buildId || !journalHealthy) throw new InputError('当前无法核对交付记录。');
        const snap = runtime.display!.service.snapshot();
        const goals = snap.overview.goals.map(g => ({
          ...g, criteria: runtime.goalTree.service.get(asGoalId(g.goalId))?.completionCriteria ?? [],
        }));
        const tasks = snap.panorama.flatMap(row => {
          const task = runtime.taskPool.service.get(asTaskId(row.id));
          return task && task.deletedAt === undefined ? [{ ...row, revision: task.revision, ...(task.progress ? { progress: task.progress } : {}) }] : [];
        });
        const list = artifacts(goals, tasks, orchestration.snapshot());
        const files = await fileStatuses(directory, list, new Map(receipts));
        reply(200, { goalId: '', files });
        return;
      }
      if (cmd.action === 'preview-file') {
        reply(200, await handleFile(cmd));
        return;
      }
      if (cmd.action === 'preview-agent-plan') {
        if (cmd.scope !== scope) throw new InputError('数据范围已切换，请重新打开计划。');
        reply(200, previewAgentPlan(runtime, cmd));
        return;
      }
      if (cmd.action === 'project-brief') {
        if (cmd.scope !== scope || cmd.build !== buildId || !projectChanges) throw new InputError('请重新打开工作区。');
        const goalId = field(cmd.goalId);
        const changes=projectChanges;
        const getBrief=()=>projectBrief(runtime,{changes,runs:()=>orchestration.snapshot()},goalId);
        if(journalHealthy&&!uncertainRequest&&orchestration.healthy){
          await changes.observeHealth(goalId,()=>{
            const brief=getBrief();
            const {state,waiting,paused,delayed,days,attention}=brief.health!;
            return {at:brief.at,state,waiting,paused,delayed,days,attention};
          });
        }
        reply(200,{goalId,brief:getBrief()});
        return;
      }
      if (cmd.action === 'list-conversations' || cmd.action === 'read-conversation') {
        if (cmd.scope !== scope || cmd.build !== buildId || !native) throw new InputError('请刷新工作区。');
        if (cmd.action === 'list-conversations') reply(200, { goalId: '', sessions: native.conversations() });
        else {
          const messages = native.discussion(field(cmd.sessionId, 256));
          if (!messages) throw new InputError('对话已离线，请先在 DSH 打开该对话。');
          reply(200, { goalId: '', messages });
        }
        return;
      }
      if (cmd.action === 'read-inbox') {
        if (cmd.scope !== scope) throw new InputError('数据范围已切换，请重新打开需求。');
        const draftId = field(cmd.draftId);
        const draft = runtime.intake.service.inbox().find(item => item.id === draftId);
        if (!draft?.source) throw new InputError('需求已被处理，请刷新收件箱。');
        const entry = runtime.timeline.service.get(asEntryId(draft.rawEntryId));
        if (!entry?.content) throw new InputError('需求原文暂不可用。');
        const plan = discussionSource(draft.source.messageId, entry.content);
        const previous=draft.priorEntries?.at(-1);
        const before=previous?discussionSource(draft.source.messageId,runtime.timeline.service.get(asEntryId(previous))?.content??''):undefined;
        reply(200, { goalId: '', ...(plan ? { plan, text: plan.steps.map(s => s.name).join('\n') } : { text: entry.content }), source: { id: draft.id, sessionId: draft.source.sessionId,revision:draft.priorEntries?.length??0,before } });
        return;
      }
      if (['set-schedule','set-health-days','ack-project-notice','draft-review-item','add-project-note','resolve-question','revise-project-note','decide-change','connect-project','disconnect-project','set-project-notify'].includes(cmd.action) && (!projectChanges?.healthy || cmd.scope !== scope || cmd.build !== buildId)) {
        throw new InputError('请检查工作区和变更记录。');
      }
      if(cmd.action==='delegate-plan'&&(!projectChanges?.healthy||cmd.scope!==scope||cmd.build!==buildId))throw new InputError('请刷新并检查工作区')
      if(cmd.action==='configure-dispatch'&&(cmd.scope!==scope||cmd.build!==buildId))throw new InputError('工作区已切换，请刷新。')
      if (['set-project-budget','settle-project-cost','review-batch','start-batch'].includes(cmd.action) && (cmd.build!==buildId || projectChanges?.healthy===false))
        throw new InputError('请刷新并核对编排和变更记录。');
      if (['set-project-budget','settle-project-cost','prepare-orchestration', 'cancel-orchestration', 'link-inbox', 'deliver', 'decide-task', 'review-batch', 'start-batch', 'start-native', 'start-text', 'cancel-text', 'adopt-text'].includes(cmd.action) && cmd.scope !== scope) {
        throw new InputError('数据范围已切换，请重新打开编排。');
      }
      if ((cmd.action==='goal' && cmd.draftId!==undefined && cmd.scope!==scope) || (cmd.scope !== undefined && cmd.scope !== scope) || (cmd.predecessors !== undefined && cmd.scope !== scope)) {
        throw new InputError('数据范围已切换，请重新打开计划。');
      }
      if ((!journalHealthy || uncertainRequest || !orchestration.healthy) && !requests.has(id)) {
        reply(503, { error: '有尚未核实的操作或防重复记录异常，写入已暂停，请先核对任务与恢复记录。' });
        return;
      }
      const bodyHash = createHash('sha256').update(raw).digest('hex');
      const previous = requests.get(id);
      if (previous && previous.bodyHash !== bodyHash) throw new InputError('操作内容已经改变，请重新提交。');
      if (!previous && requests.size >= 512) {
        const oldest = [...requests.keys()].find(existing => journalEntries.get(existing)?.state === 'complete');
        if (oldest) { requests.delete(oldest); journalEntries.delete(oldest); }
        else {
          reply(503, { error: '当前请求队列已满，请刷新任务状态后重试。' });
          return;
        }
      }
      let result = previous?.result;
      if (!result) {
        result = commands.then(async () => {
          if (!journalHealthy || uncertainRequest || !orchestration.healthy) {
            requests.delete(id);
            throw new InputError('上一个操作尚未核实，请先检查恢复记录。');
          }
          const count=cmd.action==='start-batch'&&Array.isArray(cmd.items)?cmd.items.length:1;
          const dispatch=['start-batch','start-native','start-text'].includes(cmd.action)&&typeof cmd.planId==='string'?
            {planId:cmd.planId,count,key:dispatchSeal(id,bodyHash,cmd.planId,count)}:undefined;
          if(cmd.action!=='deliver' || !projectChanges) {
            journalEntries.set(id, { id, bodyHash, state: 'pending',...(dispatch?{dispatch}:{}) });
            await persistRequests();
          }
          try {
            if (cmd.action !== 'cancel-text' && !(cmd.action === 'decide-change' && cmd.approve === false) && orchestration.running(cmd.taskId)) {
              throw new InputError('这项任务正在协作，请先等待结果或停止生成。');
            }
            const draftReview = async () => {
              const goalId = field(cmd.goalId);
              const review = projectChanges!.review(goalId);
              const goal = runtime.goalTree.service.get(asGoalId(goalId));
              const index = cmd.index;
              if (!review?.frozen || goal?.outcome !== 'success' || goal.clearedAt !== undefined ||
                review.revision !== cmd.revision || typeof index !== 'number' ||
                !Number.isSafeInteger(index) || !review.risks[index]) throw new InputError('请重新核对交付快照和遗留项。');
              const sessionId = 'tda-review-' + goalId;
              const draft = await runtime.intake.service.enqueue({
                sessionId, messageId: 'review-' + review.revision, segment: index
              }, '跟进「' + goal.objective + '」的交付遗留项 · ' + review.risks[index] + '\n来源目标 ' + goalId + ' · 交付版本 ' + review.revision);
              return {goalId, source:{id:draft.id,sessionId}, text:draft.status==='queued'?'已放入收件箱，可继续整理计划。':'这项草稿已处理。'};
            };
            const fromChat = async () => {
              if (cmd.scope !== scope || cmd.build !== buildId || !native) throw new InputError('请刷新工作区。');
              const sessionId = field(cmd.sessionId, 256);
              const text = typeof cmd.text === 'string' && cmd.text.trim();
              if (!text || text.length > 2400 || !native.conversations().some(a => a.id === sessionId)) throw new InputError('请检查会话及需求长度。');
              const draft = await runtime.intake.service.enqueue({ sessionId, messageId: 'discussion-' + id, segment: 0 }, text);
              return { goalId: '', source: { id: draft.id, sessionId } };
            };
            const value = cmd.action==='delegate-plan'?await orchestration.control(cmd)
              :cmd.action==='configure-dispatch'?await orchestration.configure(cmd)
              :cmd.action === 'add-project-note' || cmd.action === 'resolve-question' || cmd.action === 'revise-project-note' ? await projectChanges!.note(cmd)
              : cmd.action === 'connect-project' || cmd.action === 'disconnect-project' || cmd.action === 'set-project-notify'
              ? await projectChanges!.bind(cmd, () => native?.conversations().map(s => s.id) ?? [])
              : cmd.action === 'decide-change' ? await projectChanges!.decide(cmd)
              : cmd.action === 'set-schedule' ? await projectChanges!.setSchedule(cmd)
              : cmd.action === 'set-health-days' ? await projectChanges!.setHealthDays(cmd)
              : cmd.action === 'ack-project-notice' ? await projectChanges!.acknowledge(cmd)
              : cmd.action === 'draft-review-item' ? await draftReview()
              : cmd.action === 'capture-conversation' ? await fromChat()
              : cmd.action === 'publish-file' || cmd.action === 'withdraw-file' ? await handleFile(cmd)
              : cmd.action==='set-project-budget'||cmd.action==='settle-project-cost' ? await orchestration.money(cmd)
              : cmd.action === 'prepare-orchestration' ? await orchestration.prepare(cmd)
              : cmd.action === 'cancel-orchestration' ? await orchestration.cancel(cmd)
              : ['review-batch', 'start-batch', 'start-native', 'start-text', 'cancel-text', 'adopt-text'].includes(cmd.action) ? await orchestration.text(cmd,dispatch?.key)
              : cmd.action === 'deliver' && projectChanges
              ? await projectChanges.deliver(field(cmd.goalId),
                () => ({...projectBrief(runtime,{changes:projectChanges,runs:()=>orchestration.snapshot()},field(cmd.goalId)).retrospective!,coverage:acceptance(runtime,cmd)}),
                () => desktopAction(runtime,cmd),
                async review=>{
                  const goalId=field(cmd.goalId);
                  const goal=runtime.goalTree.service.get(asGoalId(goalId));
                  if(!goal || goal.phase!=='active' || review.revision!==cmd.revision || review.frozen ||
                    cmd.manifest!==manifest(runtime,goalId)) throw new InputError('交付清单已变化，请重新核对。');
                  const delivery={goalId,manifest:cmd.manifest as string,review};
                  journalEntries.set(id,{id,bodyHash,state:'pending',delivery,checksum:seal(id,bodyHash,delivery)});
                  await persistRequests();
                })
              : await desktopAction(runtime, cmd);
            if ('receipt' in value && validReceipt(value.receipt)) receipts.set(value.receipt.name, value.receipt);
            journalEntries.set(id, { id, bodyHash, state: 'complete', result: value });
            await persistRequests();
            return value;
          } catch (error) {
            if (error instanceof InputError) {
              journalEntries.delete(id);
              requests.delete(id);
              await persistRequests();
            } else {
              uncertainRequest = true;
            }
            throw error;
          }
        });
        if (!result) throw new Error('操作未生成结果。');
      commands = result.then(() => {}, () => {});
        requests.set(id, { bodyHash, result });
      }
      reply(200, await result);
    } catch (err) {
      reply(err instanceof InputError ? 409 : 503, { error: err instanceof InputError ? err.message : '操作未完成，请刷新并检查任务状态、前置依赖和目标预算。' });
    }
  });
  server.requestTimeout = 10000;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  const address = server.address();
  let observing:Promise<void>|undefined;
  const sample=async()=>{
    if(!projectChanges?.healthy||!journalHealthy||uncertainRequest||!orchestration.healthy||!runtime.display)return;
    const changes=projectChanges;
    const work=orchestration.snapshot();
    for(const goal of runtime.display.service.snapshot().overview.goals){
      if(goal.phase!=='active')continue;
      await changes.observeHealth(goal.goalId,()=>{
        const brief=projectBrief(runtime,{changes,runs:()=>work},goal.goalId);
        const {state,waiting,paused,delayed,days,attention}=brief.health!;
        return {at:brief.at,state,waiting,paused,delayed,days,attention};
      });
    }
  };
  let scheduling=false
  const finishDelegation=async(p:import('../../../bundles/dsh-tda-harness/orchestration-domain.ts').PreparedPlan)=>{
    const changes=projectChanges!
    const {goalId}=p
    const a=p.delegation!
    const pool=runtime.taskPool.service
    const goal=runtime.goalTree.service.get(asGoalId(goalId))!
    if(goal.outcome==='success'&&changes.review(goalId)?.frozen)return
    if(goal.revision!==a.goalRevision||goal.phase!=='active'||goal.clearedAt!==undefined||pool.list({goalId:goal.id}).length!==p.steps.length)throw new InputError('目标已改变')
    const owners=targets(p,goal.completionCriteria)
    const verified=a.approved.map(item=>{
      const step=p.steps.find(s=>s.taskId===item.taskId)!
      if(item.receipt){
        if(step.format!=='receipt')throw new InputError('回执与任务不符')
        return {step,output:item.receipt.note,evidence:[(item.receipt.stamp?'自动核验 · ':'人工核对回执 · ')+item.receipt.source,item.receipt.note,...(item.receipt.stamp?['输入版本 · '+item.receipt.stamp]:[])]}
      }
      const draft=p.runs!.find(r=>r.id===item.runId)!
      const check=p.runs!.find(r=>r.id===item.checkId)!
      const quotes=verdict(check,draft,standardsFor(p,step.taskId,goal.completionCriteria).length)
      if(step.format==='receipt'||!draft.output||formatIssue(step.format??'document',draft.output)||!quotes||JSON.stringify(quotes)!==JSON.stringify(item.quotes)||check.sourceRun!==draft.id)
        throw new InputError('缺少复核依据')
      return {step,output:draft.output,evidence:quotes.map((q,i)=>formats[step.format??'document']+'复核 '+check.id.slice(0,8)+' · '+(i+1)+' · '+q)}
    })
    for(const {step,output,evidence} of verified){
      const id=asTaskId(step.taskId)
      let task=pool.get(id)!
      if(task.goalId!==goalId||task.deletedAt!==undefined||task.ownerId||task.budget.zone!=='normal'||changes.list(undefined).some(c=>c.taskId===id))throw new InputError('写回范围已改变')
      if(task.revision===step.revision+2&&task.outcome==='success'&&task.progress===output&&JSON.stringify(task.evidence)===JSON.stringify(evidence))continue
      if(task.revision===step.revision&&task.phase==='active'&&task.stage==='planning')task=await pool.edit('scheduler',id,{expectedRevision:step.revision},{stage:'verifying',progress:output})
      if(task.revision!==step.revision+1||task.stage!=='verifying'||task.phase!=='active'||task.progress!==output)throw new InputError('写回冲突')
      await pool.complete('scheduler',task.id,{expectedRevision:task.revision},{outcome:'success',
        evidence})
    }
    const id='auto-'+randomUUID()
    const cmd={goalId,coverage:goal.completionCriteria.map((criterion,i)=>{
      const task=pool.get(asTaskId(owners[i]!))!
      return {criterion,tasks:[{id:task.id,revision:task.revision}]}
    })}
    const hash=manifest(runtime,goalId)
    const bodyHash=createHash('sha256').update(JSON.stringify([id,cmd,hash])).digest('hex')
    const validate=()=>{
      const tasks=pool.list({goalId:goal.id})
      if(manifest(runtime,goalId)!==hash||tasks.length!==p.steps.length||tasks.some(t=>t.outcome!=='success'||
        !verified.some(v=>v.step.taskId===t.id&&t.progress===v.output&&t.revision===v.step.revision+2))||
        changes.list(undefined).some(c=>p.steps.some(s=>s.taskId===c.taskId))||
        runtime.goalTree.service.tree().some(g=>g.parentId===goal.id&&g.outcome!=='success'))throw new InputError('清单已变化')
    }
    await changes.deliver(goalId,()=>{
      validate()
      return {...projectBrief(runtime,{changes,runs:()=>orchestration.snapshot()},goalId).retrospective!,coverage:acceptance(runtime,cmd)}
    },async()=>{
      validate()
      await runtime.goalTree.service.complete('scheduler',goal.id,{expectedRevision:goal.revision},'success')
    },async review=>{
      if(review.revision!==goal.revision)throw new InputError('目标版本已变化')
      const delivery={goalId,manifest:hash,review}
      uncertainRequest=true
      journalEntries.set(id,{id,bodyHash,state:'pending',delivery,checksum:seal(id,bodyHash,delivery)})
      await persistRequests()
    })
    journalEntries.set(id,{id,bodyHash,state:'complete',result:{goalId}})
    await persistRequests()
    uncertainRequest=false
  }
  const schedule=setInterval(()=>{
    if(scheduling||!orchestration.delegated)return
    scheduling=true
    commands=commands.then(async()=>{
      if(projectChanges?.healthy&&journalHealthy&&!uncertainRequest&&orchestration.healthy)
        await orchestration.advance(finishDelegation)
    }).catch(()=>{console.warn('[tda-harness] Delegation paused after unexpected failure');journalHealthy=false})
      .finally(()=>{scheduling=false})
  },500)
  schedule.unref()
  const timer=setInterval(()=>{
    if(!observing)observing=sample().catch(()=>{console.warn('[tda-harness] Health sample unavailable')}).finally(()=>{observing=undefined});
  },60000);
  timer.unref();
  return {
    runs: () => orchestration.snapshot(),
    port: typeof address === 'object' && address ? address.port : port,
    close: async () => {
      clearInterval(schedule);
      clearInterval(timer);
      await observing;
      await new Promise<void>(resolve => server.close(() => resolve()));
      await commands;
      await orchestration.close();
    },
  };
}
