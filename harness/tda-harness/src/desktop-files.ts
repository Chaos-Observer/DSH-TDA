import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, realpath, rename, link, unlink } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { DesktopInputError } from './desktop-input.ts';
import { report, type Artifact } from '../../../bundles/dsh-tda-harness/artifact-domain.ts';
import type { FileReview, FileReceipt, FileStatus } from '../../../bundles/dsh-tda-harness/file-review.ts';

const hash = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const conflict = () => new DesktopInputError('文件或成果已变化，请重新预览。');
async function stat(path: string) {
  try { return await lstat(path, { bigint: true }); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; return undefined; }
}
async function stamp(path: string, content: string) {
  const info = await stat(path);
  if (!info) return '';
  if (!info.isFile() || info.nlink !== 1n || info.size !== BigInt(Buffer.byteLength(content))) return 'conflict';
  const file = await open(path, 'r');
  try {
    const opened = await file.stat({ bigint: true });
    if (opened.ino !== info.ino || opened.dev !== info.dev || opened.size !== info.size) return 'conflict';
    const bytes = await file.readFile();
    if (!bytes.equals(Buffer.from(content))) return 'conflict';
    return hash([info.dev, info.ino, info.birthtimeNs, info.mtimeNs, hash(bytes)].join('/'));
  } finally { await file.close(); }
}

function fileName(item: Artifact) {
  return 'TDA-' + hash(JSON.stringify([item.goal.goalId, item.task.id, item.id])).slice(0, 20) + '-v' + item.version + '.md';
}
// Delivery files are create-only. A verified receipt already proves byte equality.
export function deliveryPreview(state: 'new' | 'saved' | 'conflict', content: string) {
  if (state === 'conflict') return {};
  if (state === 'saved') return { diff: [] };
  const diff: {kind: 'add'; text: string}[] = [];
  let offset = 0;
  while (offset < content.length && diff.length < 400) {
    const end = content.indexOf('\n', offset);
    const line = content.slice(offset, end < 0 ? content.length : end);
    diff.push({kind: 'add', text: line.replace(/\r$/, '')});
    offset = end < 0 ? content.length : end + 1;
  }
  return {diff, truncated: offset < content.length};
}

export function validReceipt(value: unknown): value is FileReceipt {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<FileReceipt>;
  return typeof r.name === 'string' && /^TDA-[a-f0-9]{20}-v[1-9][0-9]*\.md$/.test(r.name) &&
    typeof r.stamp === 'string' && /^[a-f0-9]{64}$/.test(r.stamp) &&
    (r.at === undefined || Number.isSafeInteger(r.at)) &&
    (r.archived === undefined || (typeof r.archived === 'string' && /^withdrawn-[a-f0-9-]{36}\.md$/.test(basename(r.archived))));
}

export async function fileStatuses(directory: string, items: Artifact[], records: ReadonlyMap<string, FileReceipt>): Promise<FileStatus[]> {
  const folder = join(await realpath(resolve(directory)), 'deliveries');
  const info = await stat(folder);
  if (info && (!info.isDirectory() || info.isSymbolicLink() || await realpath(folder) !== folder)) {
    throw new DesktopInputError('交付目录必须是工作区内的普通目录。');
  }
  const inspect = async (item: Artifact): Promise<FileStatus> => {
    const name = fileName(item);
    const path = join(folder, name);
    const record = records.get(name);
    const base = { id: item.id, taskId: item.task.id, goalId: item.goal.goalId, ...(record?.at ? { at: record.at } : {}) };
    try {
      if (!record) return { ...base, state: info && await stat(path) ? 'changed' : 'new' };
      const archived = record.archived && join(folder, basename(record.archived));
      const current = info ? await stamp(archived || path, report(item)) : '';
      if (archived && current === record.stamp) {
        return { ...base, archived, state: await stat(path) ? 'changed' : 'withdrawn' };
      }
      if (!archived && current === record.stamp) return { ...base, state: 'saved', path };
      return { ...base, state: current ? 'changed' : 'missing' };
    } catch { return { ...base, state: 'unavailable' }; }
  };
  const list: FileStatus[] = [];
  for (let i = 0; i < items.length; i += 8) list.push(...await Promise.all(items.slice(i, i + 8).map(inspect)));
  return list;
}

// All names and bytes come from the host snapshot. A preview never creates a directory.
export async function desktopFile(directory: string | undefined, item: Artifact, cmd: Record<string, unknown>,
  receiptFor: (name: string) => FileReceipt | undefined): Promise<{
    goalId: string; taskId: string; file?: FileReview; receipt?: FileReceipt
  }> {
  if (!directory) throw new DesktopInputError('此工作区未配置持久目录。');
  const content = report(item);
  const goalId = item.goal.goalId;
  const taskId = item.task.id;
  const name = fileName(item);
  const previous = receiptFor(name);
  try {
    const root = await realpath(resolve(directory));
    const folder = join(root, 'deliveries');
    const file = join(folder, name);
    const verify = async () => {
      const info = await stat(folder);
      if (info && (!info.isDirectory() || info.isSymbolicLink() || await realpath(folder) !== folder)) {
        throw new DesktopInputError('交付目录必须是工作区内的普通目录。');
      }
      return !!info;
    };
    const exists = await verify();
    const current = exists ? await stamp(file, content) : '';
    const state = !current ? 'new' : current !== 'conflict' && current === previous?.stamp && !previous.archived ? 'saved' : 'conflict';
    const token = hash(JSON.stringify([file, state, current, content, previous]));
    if (cmd.action === 'preview-file') {
      return { goalId, taskId, file: { path: file, state, token, content, ...deliveryPreview(state, content) } };
    }
    if (cmd.confirmed !== true || cmd.token !== token) throw conflict();
    if (cmd.action === 'publish-file' && state === 'new') {
      if (!exists) await mkdir(folder);
      if (!await verify()) throw conflict();
      const temp = join(folder, '.' + randomUUID() + '.tmp');
      const handle = await open(temp, 'wx', 0o600);
      try {
        try { await handle.writeFile(content, 'utf8'); await handle.sync(); }
        finally { await handle.close(); }
        // A hard link publishes the complete bytes only if the target is still absent.
        if (!await verify()) throw conflict();
        await link(temp, file);
      } finally { await unlink(temp); }
      const saved = await stamp(file, content);
      if (!saved || saved === 'conflict') throw conflict();
      return { goalId, taskId, receipt: { name, stamp: saved, at: Date.now() } };
    }
    if (cmd.action === 'withdraw-file' && state === 'saved') {
      const archived = join(folder, 'withdrawn-' + randomUUID() + '.md');
      if (!await verify() || await stamp(file, content) !== current) throw conflict();
      await rename(file, archived);
      if (await stamp(archived, content) !== current) {
        try { await link(archived, file); } catch { /* Preserve the archive even if the original name is occupied. */ }
        throw new DesktopInputError('文件在撤回期间变化，已保留副本于 ' + archived);
      }
      return { goalId, taskId, receipt: { name, stamp: current, archived, at: Date.now() } };
    }
    throw conflict();
  } catch (e) {
    if (e instanceof DesktopInputError) throw e;
    throw new DesktopInputError('文件操作未完成，请检查交付目录、权限和文件占用，再重新预览。');
  }
}
