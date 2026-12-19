import { maxOutput } from '../../../bundles/dsh-tda-harness/quota.ts';
import { measure } from './desktop-model.ts';
import type { NativeParent, RunUsage, TextInput, TextRun } from '../../../bundles/dsh-tda-harness/orchestration-domain.ts';

interface Agent {
  id: string;
  options: { subagentDepth?: number };
  session: { header: { delegationDepth?: number; cwd?:string; title?: string }; deriveMessages?(): { id?: string; role: string; content?: { type: string; text?: string }[] }[] };
  ctx: { tools: { restrict(filter: { allow: string[] }): unknown } };
}
interface Activation {
  childId: string;
  result: Promise<{ stopReason: string; output: readonly { type: string; text?: string }[] }>;
  dispose(): Promise<void>;
}
interface Subagents {
  getProvider(name: string): { continuable: boolean; inheritsParentContext: boolean;
    capabilities: { agentOptions: boolean; depthLimit: boolean } } | undefined;
  capacityOf(parent: Agent): { running: number; limit: number };
  resolveMaxDepth(): number | undefined;
  rootOf(parent: Agent): Agent;
  startActivation(spec: {
    parent: Agent; childId: string; provider: 'spawn'; delivery: 'caller'; signal: AbortSignal;
    label: string; maxDepth: number; agentOptions: { provider: string; model: string; maxTokens: number };
    prompt: { type: 'text'; text: string }[];
  }): Promise<Activation>;
}
interface Agents { list(): Agent[]; get(id: string): Agent | undefined }
type Chunk = { type: string; usage?: Parameters<typeof measure>[0]; block?: { type: string } };
type Options = { sessionId?: string; provider: string; model: string; tools?: unknown[]; maxTokens?: number };
export interface NativeHost {
  get?(name: 'agents'): Agents | undefined;
  get?(name: 'subagents'): Subagents | undefined;
  on(name: 'agent/created', listener: (payload: { agent: Agent }) => undefined): () => void;
  on(name: 'llm/stream', listener: (options: Options, next: () => AsyncIterable<Chunk>) => AsyncIterable<Chunk>): () => void;
}

// A reserved child identity binds the scoped tool filter and model request to this exact activation.
export function createNativeBridge(host: NativeHost) {
  const children = new Map<string, { run: TextRun; restricted: boolean; called: boolean; record: (usage: RunUsage) => void }>();
  const detachAgent = host.on('agent/created', ({ agent }) => {
    const child = children.get(agent.id);
    if (!child) return;
    agent.ctx.tools.restrict({ allow: [] });
    child.restricted = true;
  });
  const detachStream = host.on('llm/stream', (options, next) => {
    const child = options.sessionId && children.get(options.sessionId);
    if (!child) return next();
    return (async function* () {
      if (!child.restricted || child.called || options.tools?.length || options.provider !== child.run.provider ||
          options.model !== child.run.model || options.maxTokens !== (child.run.outputLimit ?? maxOutput)) throw Error('Unexpected child model request');
      child.called = true;
      for await (const chunk of next()) {
        if (chunk.type === 'tool-call-delta' || chunk.block?.type === 'tool-call') throw Error('Tool calls disabled');
        const usage = chunk.type === 'usage' && measure(chunk.usage);
        if (usage) child.record(usage);
        yield chunk;
      }
    })();
  });
  function current() {
    const agents = host.get?.('agents');
    const service = host.get?.('subagents');
    const provider = service?.getProvider('spawn');
    if (!agents || !service || !provider?.continuable || provider.inheritsParentContext !== false ||
        !provider.capabilities.depthLimit || !provider.capabilities.agentOptions || !(Number(service.resolveMaxDepth()) >= 1)) return;
    return { agents, service };
  }
  const parents = (): NativeParent[] => {
    try {
      const env = current();
      if (!env) return [];
      return env.agents.list().flatMap(a => {
        if ((a.session.header.delegationDepth ?? 0) !== 0 || (a.options.subagentDepth ?? 0) !== 0 ||
            env.service.rootOf(a) !== a || env.agents.get(a.id) !== a) return [];
        const { running, limit } = env.service.capacityOf(a);
        return [{ id: a.id, running, limit }];
      });
    } catch { return []; }
  };
  const conversations = () => {
    const agents = host.get?.('agents');
    return agents?.list().filter(a => a.session?.deriveMessages && !a.session.header.delegationDepth &&
      !a.options.subagentDepth && !children.has(a.id) && agents.get(a.id) === a) ?? [];
  };
  return {
    parents,
    roots: () => conversations().flatMap(a=>typeof a.session.header.cwd==='string' && a.session.header.cwd
      ? [{sessionId:a.id,root:a.session.header.cwd}]:[]),
    conversations: () => conversations().map(a => ({ id: a.id, title: a.session.header.title || a.id })),
    discussion(id: string) {
      const agent = conversations().find(a => a.id === id);
      if (!agent) return;
      return (agent.session.deriveMessages?.() ?? []).flatMap(m => {
        if ((m.role !== 'user' && m.role !== 'assistant') || !Array.isArray(m.content)) return [];
        const text = m.content.filter(c => c.type === 'text' && typeof c.text === 'string').map(c => c.text).join('\n').trim();
        return text ? [{ role: m.role, text: text.slice(0, 2400), truncated: text.length > 2400 }] : [];
      }).slice(-20);
    },
    async run(run: TextRun, input: TextInput, signal: AbortSignal, record: (usage: RunUsage) => void) {
      const env = current();
      const childId = run.childId;
      const parent = run.parentId && env?.agents.get(run.parentId);
      if (!childId || !env || !parent || !parents().some(a => a.id === parent.id && a.running < a.limit)) throw Error('No active parent');
      const child = { run, restricted: false, called: false, record };
      children.set(childId, child);
      let activation: Activation | undefined;
      let disposal: Promise<void> | undefined;
      const cancel = () => {
        if (activation) {
          disposal ??= activation.dispose();
          void disposal.catch(() => {});
        }
      };
      try {
        signal.throwIfAborted();
        activation = await env.service.startActivation({
          provider: 'spawn', delivery: 'caller', childId, parent, signal, label: 'TDA · ' + run.taskId, maxDepth: 1,
          agentOptions: { provider: run.provider, model: run.model, maxTokens: run.outputLimit ?? maxOutput },
          prompt: [{ type: 'text', text: input.system + '\n' + input.prompt }],
        });
        signal.addEventListener('abort', cancel, { once: true });
        signal.throwIfAborted();
        if (activation.childId !== childId || !child.restricted) throw Error('Child not restricted');
        const result = await activation.result;
        signal.throwIfAborted();
        const text = result.output.filter(x => x.type === 'text').map(x => x.text).join('\n').trim();
        if (!child.called || result.stopReason !== 'completed' || !text || text.length > 12000) throw Error('Incomplete child output');
        return text;
      } finally {
        signal.removeEventListener('abort', cancel);
        cancel();
        try { await disposal; } finally { children.delete(childId); }
      }
    },
    dispose() { detachStream(); detachAgent(); },
  };
}
export type NativeBridge = ReturnType<typeof createNativeBridge>;
