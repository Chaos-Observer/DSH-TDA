import type { StatusSnapshot, DisplayTaskItem } from '../../plugins/tda-display/src/domain.ts'

// Kept in the client only. No inbox messages, dispatches or approvals are created.
export function exampleSnapshot(at: number): StatusSnapshot {
  const base = { goalId: 'release', phase: 'active', stage: 'planning', proposalPending: false, evidence: [], updatedAt: at }
  const panorama: DisplayTaskItem[] = [
    { ...base, id: 'T01', subject: '确认验收范围', phase: 'complete', outcome: 'success', ownerId: '产品', evidence: ['验收清单.md'] },
    { ...base, id: 'T02', subject: '适配窄屏布局', stage: 'executing', ownerId: '前端' },
    { ...base, id: 'T03', subject: '校验快照字段', stage: 'verifying', ownerId: '服务端' },
    { ...base, id: 'T04', subject: '联调任务面板', phase: 'blocked', ownerId: '测试', blockedBy: ['T02', 'T03'], blockedReason: '等待窄屏布局适配和快照字段校验完成。' },
    { ...base, id: 'T05', subject: '录制操作演示', phase: 'blocked', ownerId: '产品', blockedBy: ['T04'], blockedReason: '联调完成后才能录制。' },
    { ...base, id: 'T06', subject: '整理使用指南', goalId: 'guide' },
    { ...base, id: 'T07', subject: '发布帮助文档', goalId: 'guide', proposalPending: true },
  ]
  const goal = { phase: 'active', stage: 'executing', zone: 'normal', focus: false }
  return {
    at, panorama, spectrum: null, inbox: [], approvals: [], degraded: [], audit: { recentDecisions: [] },
    overview: {
      goals: [
        { ...goal, goalId: 'release', objective: '桌面端上线准备', taskCount: 5, completedCount: 1, focus: true },
        { ...goal, goalId: 'guide', objective: '帮助中心更新', taskCount: 2, completedCount: 0 },
      ],
      tasks: { ready: 1, executing: 1, awaitingApproval: 1, verifying: 1, blocked: 2, completedToday: 1 },
    },
  }
}
