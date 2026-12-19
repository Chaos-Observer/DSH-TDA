import { expect, it } from 'vitest';
import { artifacts, report } from '../../../bundles/dsh-tda-harness/artifact-domain.ts';
import { quota } from '../../../bundles/dsh-tda-harness/quota.ts';
import type { OrchestrationSnapshot, PreparedPlan } from '../../../bundles/dsh-tda-harness/orchestration-domain.ts';
import type { ManualTask, Objective } from '../../../bundles/dsh-tda-harness/task-types.ts';

const goals = [{ goalId: 'g1', objective: '目标' }, { goalId: 'g2', objective: '另一目标' }] as Objective[];
const task = { id: 't', goalId: 'g1', subject: '材料', progress: '终稿', evidence: ['签收记录'], outcome: 'success', updatedAt: 3, stage: 'verifying', phase: 'closed', proposalPending: false } as unknown as ManualTask;
const draft = { taskId: 't', state: 'adopted', id: 'a', started: 1, output: '初稿', inputHash: 'first', provider: 'local', model: 'fixture' };
const data = { plans: [
  { goalId: 'g1', runs: [draft, { ...draft, id: 'b', output: '终稿', started: 2 }] },
  { goalId: 'g2', runs: [{ ...draft, id: 'other' }] },
] } as unknown as OrchestrationSnapshot;

it('keeps only the matching goal and attaches acceptance to the current version once', () => {
  const versions = artifacts(goals, [task], data);
  expect(versions.map(v => [v.id, v.state, v.version])).toEqual([['b', '已验收', 2], ['a', '历史版本', 1]]);
  expect(report(versions[0]!)).toContain('签收记录');
  expect(report(versions[1]!)).not.toContain('签收记录');
  expect(report(versions[1]!)).not.toContain('0 tokens');
});

it('preserves manual revisions and excludes empty tasks', () => {
  const versions = artifacts(goals, [{ ...task, progress: '手动修订' }], data);
  expect(versions.map(v => v.state)).toEqual(['已验收', '历史版本', '历史版本']);
  expect(artifacts(goals, [{ ...task, progress: '', evidence: [] }], null)).toEqual([]);
});

it('retains reservations for interrupted requests, counts reported output and reads legacy history', () => {
  const p = { steps: [{}], runs: [
    { state: 'running', outputLimit: 512 },
    { state: 'failed' },
    { state: 'ready', usage: { input: 200, output: 19, cached: 5, total: 224 } },
  ] } as unknown as PreparedPlan;
  expect(quota(p)).toEqual({ limit: 3072, used: 19, reserved: 512, unknown: 1536, available: 1005 });
  expect(quota({ ...p, outputBudget: 1024 }).available).toBe(0);
});
