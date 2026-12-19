import { projectTools } from './project-chat.ts';
import type { ProjectServices } from './project-tools.ts';
import { discussionTool } from './conversation.ts';
import { TdaError } from '@tda/kernel';
import { toDshToolDefinition, type DshToolDefinition } from '../../../plugins/tda-task-pool/src/dshTools.ts';
import type { TdaRuntime } from './runtime.ts';

export interface DshUserMessage {
  readonly id: string;
  readonly role: 'user';
  readonly content: readonly { readonly type: string; readonly text?: string }[];
}
export interface DshSessionEvent {
  readonly type: string;
  readonly seq?: number;
  /** DSH 0.3 emits the UserMessage itself as data for user/message. */
  readonly data: DshUserMessage | { readonly message?: DshUserMessage };
}
export interface DshEventHost {
  on(event: 'session/event', listener: (session: { readonly id: string }, event: DshSessionEvent) => void): () => void;
  inject(services: ['tools'], callback: (ctx: { tools: { register(tool: DshToolDefinition): () => void } }) => void): unknown;
}
export interface DshTdaBridge {
  enqueueUserMessage(sessionId: string, message: DshUserMessage): Promise<readonly string[]>;
  drain(): Promise<void>;
  dispose(): Promise<void>;
}

/** Only explicit inbox messages are recorded. Ordinary discussion remains in DSH alone. */
export function connectDshTdaRuntime(host: DshEventHost, runtime: TdaRuntime, projects?: ProjectServices): DshTdaBridge {
  const writes = new Set<Promise<unknown>>();
  const disposers: Array<() => void> = [];
  const failures: unknown[] = [];
  let closed = false;
  host.inject(['tools'], ({ tools }) => {
    if (closed) return;
    disposers.push(tools.register(discussionTool(runtime)));
    if (projects) for (const tool of projectTools(runtime, projects)) disposers.push(tools.register(tool));
    for (const definition of runtime.taskPool.tools) {
      disposers.push(tools.register(toDshToolDefinition(definition, {
        resolveCaller(exec) {
          const id = exec.agent?.session?.id;
          if (typeof id !== 'string' || !id.trim()) {
            throw new TdaError('TOOL_CALLER_UNRESOLVED', '任务写入必须携带 DSH Agent 会话身份');
          }
          return { actor: 'agent', sessionId: id as never };
        },
      })));
    }
  });
  async function enqueueUserMessage(sessionId: string, message: DshUserMessage): Promise<readonly string[]> {
    if (closed || message.role !== 'user') return [];
    const text = message.content.filter(block => block.type === 'text').map(block => block.text ?? '').join('\n');
    const match = text.match(/^\s*TDA\s+收件箱\s*[:：]\s*([\s\S]*)$/iu);
    if (!match) return [];
    const requests = match[1]!
      .split(/\r?\n/)
      .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)、])\s*/, '').trim())
      .filter(Boolean);
    const ids: string[] = [];
    for (let segment = 0; segment < requests.length; segment++) {
      const draft = await runtime.intake.service.enqueue(
        { sessionId, messageId: message.id, segment }, requests[segment]!,
      );
      ids.push(draft.id);
    }
    return ids;
  }
  const removeListener = host.on('session/event', (session, event) => {
    if (event.type !== 'user/message') return;
    const data = event.data as DshUserMessage & { readonly message?: DshUserMessage };
    const message = data.role === 'user' ? data : data.message;
    if (!message) return;
    let write: Promise<unknown>;
    write = enqueueUserMessage(session.id, message)
      .catch(error => { failures.push(error); })
      .finally(() => writes.delete(write));
    writes.add(write);
  });
  return {
    enqueueUserMessage,
    async drain() {
      while (writes.size) await Promise.all([...writes]);
      if (failures.length) throw failures.shift();
    },
    async dispose() {
      if (closed) return;
      closed = true;
      removeListener();
      for (const dispose of disposers.splice(0).reverse()) dispose();
      while (writes.size) await Promise.all([...writes]);
      if (failures.length) throw failures.shift();
    },
  };
}
