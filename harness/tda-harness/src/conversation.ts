import {isFormat,formats} from '../../../bundles/dsh-tda-harness/deliverables.ts'
import { createHash } from 'node:crypto';
import type { DshToolDefinition } from '../../../plugins/tda-task-pool/src/dshTools.ts';
import type { TdaRuntime } from './runtime.ts';
import { desktopField as field, DesktopInputError } from './desktop-input.ts';
import type { Step } from '../../../bundles/dsh-tda-harness/plan.ts';

const prefix = 'TDA-DISCUSSION-1\n';
export function parseDiscussion(input: unknown) {
  const v = input as { title?: unknown; criteria?: unknown; steps?: unknown };
  const title = field(v?.title);
  const criteria = (typeof v?.criteria==='string'?v.criteria.split(/\r?\n/):[v?.criteria]).map(c=>field(c,240)).join('\n');
  if(criteria.split('\n').length>12)throw new DesktopInputError('最多 12 条标准。');
  const list=(key:string)=>{
    const entries=(input as Record<string,unknown>)[key];
    if(entries===undefined)return [];
    if(!Array.isArray(entries)||entries.length>8)throw new DesktopInputError('每类最多 8 条。');
    return entries.map(x=>field(x,120));
  };
  if (!Array.isArray(v.steps) || !v.steps.length || v.steps.length > 20) throw new DesktopInputError('请提供 1 至 20 步。');
  const steps: Step[] = v.steps.map((s, i) => {
    const name = field(s?.name);
    if (!Array.isArray(s.after) || s.after.some((n: unknown) => typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > i)) {
      throw new DesktopInputError('前置步骤请填写从 1 开始的已有步骤编号。');
    }
    if(s.format!==undefined&&!isFormat(s.format))throw new DesktopInputError('请核对步骤成果类型。')
    return { name, ...(s.format?{format:s.format}:{}), after: [...new Set<number>(s.after)].map(n => n - 1) };
  });
  const facts=list('facts'),questions=list('questions'),assumptions=list('assumptions');
  return {title,criteria,steps,...(facts.length?{facts}:{}),...(questions.length?{questions}:{}),...(assumptions.length?{assumptions}:{})};
}
export function discussionSource(messageId: string, raw: string) {
  if (!messageId.startsWith('tda-plan-') || !raw.startsWith(prefix)) return;
  try { return parseDiscussion(JSON.parse(raw.slice(prefix.length))); } catch { return; }
}
export function discussionTool(runtime: TdaRuntime): DshToolDefinition {
  return {
    name: 'tda_draft_plan',
    description: '用户希望从当前对话梳理需求并保存到 TDA 时使用。结合多轮讨论，以用户最后的修正为准。目标、关键取舍或验收条件不清楚时先追问。将同一目标和多个步骤保存为一份可编辑草稿。仅保存到任务全景收件箱，用户确认后才建任务。不要发送凭证或整段聊天。修改已有草稿时必须同时传入上次返回的 draftId 和 revision，提交完整新版。未确认内容单列，禁止擅自当作结论。',
    parameters: { type: 'object', additionalProperties: false, required: ['title', 'criteria', 'steps'], properties: {
      draftId:{type:'string',description:'继续修改本次对话已保存的草稿编号'},
      revision:{type:'integer',description:'该草稿的当前 revision'},
      ...Object.fromEntries([['facts','确认的需求'],['questions','待确认问题'],['assumptions','暂定假设']].map(([key,description])=>[key,{type:'array',items:{type:'string'},description}])),
      title: { type: 'string', description: '交付目标，单行 120 字以内' },
      criteria: { type: 'string', description: '每行一条验收标准，每条最多 240 字，共 12 条以内' },
      steps: { type: 'array', description: '1 至 20 步，前置在前', items: {
        type: 'object', additionalProperties: false, required: ['name','after'], properties: {
          format:{type:'string',enum:Object.keys(formats),description:'按交付物选择 document 文档、checklist 行动清单、table 表格、json 对象。实际操作、外部验证或线下事项使用 receipt 等待真实回执。'},
          name: { type: 'string', description: '任务及必要约束，单行 120 字以内' },
          after: { type: 'array', items: { type: 'integer' }, description: '依赖的前序步骤编号，从 1 开始，无依赖填 []' },
        },
      } },
    } },
    output: { schema: { type: 'object', properties: { draftId: { type: 'string' }, revision:{type:'integer'}, message: { type: 'string' } }, required: ['draftId','message'] },
      render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      const sessionId = field(exec.agent?.session?.id, 256);
      const proposal = parseDiscussion(args);
      const encoded = prefix + JSON.stringify({ ...proposal, steps: proposal.steps.map(s => ({ ...s, after: s.after.map(n => n + 1) })) });
      const messageId = 'tda-plan-' + createHash('sha256').update(encoded).digest('hex');
      exec.signal.throwIfAborted();
      const source={sessionId,messageId,segment:0};
      const {draftId,revision}=args as {draftId?:string;revision?:number};
      if((draftId!==undefined||revision!==undefined)&&(!draftId||!Number.isSafeInteger(revision)))throw new DesktopInputError('修订需要草稿编号和版本。');
      const draft=draftId?await runtime.intake.service.reviseQueued(draftId,revision!,source,encoded)
        :await runtime.intake.service.enqueue(source,encoded);
      if(!draft)throw new DesktopInputError('草稿版本已更新、正在发布或不属于本会话。请重新核对。');
      return { draftId: draft.id,revision:draft.revision, message: draft.desktopGoalId ? '这份计划已建立目标 ' + draft.desktopGoalId :
        '已保存「' + proposal.title + '」共 ' + proposal.steps.length + ' 步。请在任务全景 → 收件箱核对草稿。尚未创建任务或启动 Agent。' };
    },
  };
}
