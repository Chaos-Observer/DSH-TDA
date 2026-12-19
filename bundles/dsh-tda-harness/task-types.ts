import type { DisplayTaskItem, GoalSummary } from '../../plugins/tda-display/src/domain.ts'

export type ManualTask = DisplayTaskItem & { revision?: number; manual?: boolean; priority?: number; history?: { at: number; action: string; revision: number }[]; proposalStatus?: string; proposalReason?: string; description?: string; progress?: string }
export type Objective = GoalSummary & { schedule?:import('./project-domain.ts').Schedule|undefined; criteria?: string[]; coverage?:import('./brief-domain.ts').Retrospective['coverage']; revision?: number; manifest?: string; outcome?: string }
