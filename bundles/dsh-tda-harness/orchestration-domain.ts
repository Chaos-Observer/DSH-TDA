export type AgentRole = 'sidekick' | 'lead'
export type PreparedStep = {
  format?:import('./deliverables.ts').Format
  taskId: string; role: AgentRole; revision: number; subject: string; blockedBy: string[]
}
export type ModelRoute = { provider: string; model: string }
export type RunUsage = { input: number; output: number; cached: number; total: number }
export type NativeParent = { id: string; running: number; limit: number }
export type ProjectBudget = {goalId:string;limitFen:number;perRunFen:number;revision:number}
export type TextRun = ModelRoute & {
  id: string; taskId: string; started: number; state: 'running' | 'ready' | 'failed' | 'cancelled' | 'adopted'
  phase?:'draft'|'check'; sourceRun?:string
  dispatchKey?:string;retryOf?:string; reservedFen?:number; settledFen?:number; settledAt?:number
  outputLimit?: number; batchId?: string; adoptedAt?: number; ended?: number; usage?: RunUsage; parentId?: string; childId?: string
  inputHash: string; output?: string; reason?: string
}
export type TextInput = { taskId: string; prompt: string; system: string; hash: string }
export type BatchReview = ModelRoute & {
  id:string; at:number; outputLimit:number; parentId?:string; available:number
  items:{taskId:string;hash:string;impact:number}[]
}
export type Delegation = ModelRoute & {
  parentId?:string; outputLimit:number; budgetRevision:number; goalRevision:number; revision:number
  state:'active'|'paused'|'blocked'|'done'|'stopped'
  message:string; at:number
  owners?:string[]
  reviewer?:ModelRoute
  connection?:import('./capabilities.ts').Connection
  deadline?:number
  replan?:{at:number;reason:string;affected:string[]}[]
  retired?:string[]
  writing?:boolean
  approved:({taskId:string;quotes:string[]}&({receipt:{source:string;note:string;at:number;stamp?:string};runId?:never;checkId?:never}|{receipt?:never;runId:string;checkId:string}))[]
}
export type PreparedPlan = {
  delegation?:Delegation
  review?:BatchReview
  outputBudget?: number
  runs?: TextRun[]
  id: string; goalId: string; objective: string; revision: number; createdAt: number
  status: 'prepared' | 'cancelled'; steps: PreparedStep[]; fingerprint: string
}
export type PreparedPlanView = PreparedPlan & {
  roots?:import('./capabilities.ts').Root[]
  criteria?:string[]
  delegationIssue?:string
  conflicts?:string[]
  inputs?: TextInput[]; stale: boolean; reasons: string[]; independent: number; completed: number
}
export type OrchestrationSnapshot = {
  version: 1; provider: string; durable: boolean; healthy: boolean
  budgets?:ProjectBudget[]
  diagnostics?:Diagnostics;policy?:DispatchPolicy;batchLimit?: number; parents?: NativeParent[]; models?: ModelRoute[]; startsAgent: boolean; plans: PreparedPlanView[]
}

export type DispatchPolicy={revision:number;slots:number;paused:boolean;budgetRequired:boolean;native:boolean;direct:boolean;source:boolean}
export const defaultPolicy:DispatchPolicy={revision:0,slots:2,paused:false,budgetRequired:false,native:true,direct:true,source:true}
export function validPolicy(p:DispatchPolicy){
  return p && Number.isSafeInteger(p.revision)&&p.revision>=0&&Number.isInteger(p.slots)&&p.slots>=1&&p.slots<=4&&
    [p.paused,p.budgetRequired,p.native,p.direct,p.source].every(v=>typeof v==='boolean')
}

export type Diagnostics={plugins:{name:string;version:string;dependencies:string[];status:string}[];rss:number;uptime:number;cpu?:number}
