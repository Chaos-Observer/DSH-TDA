/**
 * P4 full-path integration regression.
 *
 * Covers requirement intake → approval → goal tree → plan approval → task pool
 * → executor tick. Component-level P4 tests remain responsible for edge cases.
 */
import { mkdtemp } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { assembleRuntime, type TdaRuntime } from '../src/runtime.ts';
import type { DraftExtractor, TreeDecomposer } from 'tda-intake';
import type { Decomposer } from 'tda-planner';

const scriptedExtractor: DraftExtractor = async () => ({
  objective: '交付可核验的项目清单',
  completionCriteria: ['清单已生成并通过自动校验'],
  constraints: ['保留原始文件'],
  generation: { provider: 'scripted', model: 'e2e-sidekick', schemaHash: 'e2e-extract' },
});

const scriptedTreeDecomposer: TreeDecomposer = async (input) => ({
  nodes: [{
    tempId: 'goal-root',
    objective: input.objective,
    completionCriteria: [...input.completionCriteria],
    pinned: [...input.constraints],
  }],
  generation: { provider: 'scripted', model: 'e2e-lead', schemaHash: 'e2e-goals' },
});

const scriptedPlanner: Decomposer = async () => ({
  tasks: [{
    tempId: 'task-1',
    subject: '生成并校验项目清单',
    completionCriteria: ['清单已生成并通过自动校验'],
    blockedByTempIds: [],
    criteriaRefs: [0],
  }],
  generation: { provider: 'scripted', model: 'e2e-planner', schemaHash: 'e2e-plan' },
});

describe('P4 full path', () => {
  it('intake → approved goal → approved plan → task execution → invariant verification', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tda-p4-e2e-'));
    let runtime: TdaRuntime | undefined;
    try {
      runtime = await assembleRuntime({
        dir,
        executorEnabled: true,
        plannerEnabled: true,
        intakeExtractor: scriptedExtractor,
        intakeDecomposer: scriptedTreeDecomposer,
        decomposer: scriptedPlanner,
      });

      const draft = await runtime.intake.service.intake('human', {
        text: '请生成项目清单并保留原始文件',
      });
      const extracted = await runtime.intake.service.extract(draft.id);
      const proposal = await runtime.intake.service.propose(extracted.id);
      expect(proposal.validation.passed).toBe(true);

      const intakeRequest = await runtime.intake.service.confirmRequest('human', proposal.id);
      const intakeApproval = runtime.supervision.service
        .pending({ kind: 'requirement-confirm' })
        .find((item) => String(item.approvalId) === intakeRequest.approvalId);
      expect(intakeApproval).toBeDefined();
      const goalIds = await runtime.approveAndCommitIntake(
        intakeRequest.approvalId,
        intakeApproval?.token.nonce ?? '',
      );
      expect(goalIds).toHaveLength(1);

      const plan = await runtime.planner.service.proposePlan(goalIds[0]!);
      expect(plan.coverage.passed).toBe(true);
      const planRequest = await runtime.planner.service.confirmRequest('human', plan.id);
      const planApproval = runtime.supervision.service
        .pending({ kind: 'task-plan' })
        .find((item) => String(item.approvalId) === planRequest.approvalId);
      expect(planApproval).toBeDefined();
      const planTicket = await runtime.supervision.service.approve(
        planRequest.approvalId as never,
        planApproval?.token.nonce ?? '',
      );
      const taskIds = await runtime.planner.service.applyPlan(plan.id, {
        approvalId: String(planTicket.approvalId),
        nonce: String(planTicket.nonce),
        from: String(planTicket.from),
        handle: String(planTicket.handle),
      });
      expect(taskIds).toHaveLength(1);

      const taskId = taskIds[0]!;
      const task = runtime.taskPool.service.get(taskId as never);
      expect(task?.planId).toBe(plan.id);
      if (task?.proposal !== undefined) {
        await runtime.taskPool.service.approveProposal(
          'human',
          taskId as never,
          { expectedRevision: task.revision },
          true,
        );
      }

      const tick = await runtime.tick();
      expect(tick.executed.some((entry) => entry.startsWith(`${taskId}:completed:success`))).toBe(true);
      expect(runtime.taskPool.service.get(taskId as never)?.outcome).toBe('success');
      await runtime.verifyInvariants();

      await runtime.dispose();
      runtime = undefined;
      runtime = await assembleRuntime({
        dir,
        executorEnabled: true,
        plannerEnabled: true,
        intakeExtractor: scriptedExtractor,
        intakeDecomposer: scriptedTreeDecomposer,
        decomposer: scriptedPlanner,
      });
      expect(runtime.goalTree.service.get(goalIds[0] as never)?.objective).toBe('交付可核验的项目清单');
      expect(runtime.taskPool.service.get(taskId as never)?.outcome).toBe('success');
      await runtime.verifyInvariants();
    } finally {
      await runtime?.dispose();
      // [test-rm-bypass] Detached cleanup avoids blocking the Windows test process.
      spawn('cmd', ['/c', 'rmdir', '/s', '/q', dir], { detached: true, stdio: 'ignore' })
        .on('error', () => undefined)
        .unref();
    }
  });
});
