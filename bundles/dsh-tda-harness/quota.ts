import type { PreparedPlan, ProjectBudget } from './orchestration-domain.ts'

export const maxOutput = 1536
export const outputChoices = [256, 512, 1024, maxOutput]
export const validLimit = (n: unknown): n is number => typeof n === 'number' && outputChoices.includes(n)

// Running requests reserve their full allowance. Keep it on missing usage, even after a restart.
export function quota(plan: PreparedPlan) {
  const limit = plan.outputBudget ?? plan.steps.length * 2 * maxOutput
  let used = 0, reserved = 0, unknown = 0
  for (const run of plan.runs ?? []) {
    const amount = run.outputLimit ?? maxOutput
    if (run.state === 'running') reserved += amount
    else if (run.usage) used += run.usage.output
    else unknown += amount
  }
  return { limit, used, reserved, unknown, available: Math.max(0, limit - used - reserved - unknown) }
}

export const yuan=(fen:number)=>'¥'+(fen/100).toFixed(2)
export const isFen=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=100000000
export function validBudget(v:ProjectBudget) {
  return v && typeof v.goalId==='string' && !!v.goalId && isFen(v.limitFen) &&
    isFen(v.perRunFen)&&v.perRunFen>0&&Number.isSafeInteger(v.revision)&&v.revision>0
}
export function projectBalance(plans:readonly PreparedPlan[],budget:ProjectBudget) {
  let spent=0,held=0,running=0
  for(const plan of plans)if(plan.goalId===budget.goalId)for(const r of plan.runs??[]){
    if(r.reservedFen===undefined)continue
    if(r.settledFen!==undefined)spent+=r.settledFen
    else if(r.state==='running')running+=r.reservedFen
    else held+=r.reservedFen
  }
  return {spent,held,running,remaining:budget.limitFen-spent-held-running}
}

export type Rates={input:number;output:number;cached:number}
export function estimateFen(usage:NonNullable<import('./orchestration-domain.ts').TextRun['usage']>,rates:Rates){
  if(usage.total!==usage.input+usage.cached+usage.output)return
  const value=usage.input*rates.input+usage.output*rates.output+usage.cached*rates.cached
  return Number.isSafeInteger(value)?Math.ceil(value/1000000):undefined
}
