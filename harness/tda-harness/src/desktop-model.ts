import { maxOutput } from '../../../bundles/dsh-tda-harness/quota.ts';
import type { RunUsage, ModelRoute, TextInput } from '../../../bundles/dsh-tda-harness/orchestration-domain.ts';

// Structural subset of @deepseek-ai/dsh-llm 0.3 RC4. No registry credentials leave the host.
export interface DesktopModel {
  listProviders(): { id: string }[];
  listModels(provider: string): Promise<readonly { id: string }[]>;
  stream(options: ModelRoute & {
    system: string; messages: { role: 'user'; content: { type: 'text'; text: string }[] }[];
    signal: AbortSignal; maxTokens: number; tools: never[];
  }): AsyncIterable<{ type: string; usage?: TokenUsage; block?: { type: string; text?: string }; reason?: { kind: string } }>;
}
export type GetModel = () => DesktopModel | undefined;

export async function catalog(llm?: DesktopModel): Promise<ModelRoute[]> {
  if (!llm?.stream) return [];
  const providers = llm.listProviders();
  const routes = await Promise.allSettled(providers.map(async ({ id: provider }) =>
    (await llm.listModels(provider)).map(({ id: model }) => ({ provider, model }))));
  return routes.flatMap(r => r.status === 'fulfilled' ? r.value : []);
}

interface TokenUsage {
  inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number; totalTokens?: number;
}
export function measure(u?: TokenUsage): RunUsage | undefined {
  if (!u) return;
  const counts = [u.inputTokens, u.outputTokens, u.cacheReadTokens ?? 0, u.cacheWriteTokens ?? 0];
  if (!counts.every(n => Number.isSafeInteger(n) && n >= 0)) return;
  const cached = (u.cacheReadTokens ?? 0) + (u.cacheWriteTokens ?? 0);
  const sum = u.inputTokens + u.outputTokens + cached;
  const total = u.totalTokens !== undefined && Number.isSafeInteger(u.totalTokens) && u.totalTokens >= sum ? u.totalTokens : sum;
  return { input: u.inputTokens, output: u.outputTokens, cached, total };
}

export async function generate(llm: DesktopModel, route: ModelRoute & { outputLimit?: number }, input: TextInput, signal: AbortSignal,
  record: (usage: RunUsage) => void) {
  const blocks: string[] = [];
  for await (const chunk of llm.stream({
    provider: route.provider, model: route.model, system: input.system, maxTokens: route.outputLimit ?? maxOutput, tools: [], signal,
    messages: [{ role: 'user', content: [{ type: 'text', text: input.prompt }] }],
  })) {
    signal.throwIfAborted();
    if (chunk.type === 'usage') {
      const usage = measure(chunk.usage);
      if (usage) record(usage);
    }
    if (chunk.type === 'tool-call-delta' || chunk.block?.type === 'tool-call') break;
    if (chunk.type === 'block-end' && chunk.block?.type === 'text' && chunk.block.text) blocks.push(chunk.block.text);
    if (chunk.type === 'finish') {
      const output = blocks.join('\n').trim();
      if (chunk.reason?.kind === 'stop' && output && output.length <= 12000) return output;
      break;
    }
  }
  throw Error('Incomplete generation');
}
