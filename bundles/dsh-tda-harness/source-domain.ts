export type SourceRoot = { sessionId:string; root:string }
export type SourceCheck = { name:string; passed:boolean; detail:string }
export type SourceBatchInput = { path:string; from:string; to:string; expected:string; dependsOn:string[] }
export type SourceBatchFile = SourceView & { dependsOn:string[]; issue?:string }
export type SourceBatchView = {
  root:string; token:string; files:SourceBatchFile[]; at:number
  state:'preview'|'applied'|'rolled-back'|'interrupted'|'partial'|'retained'
  discovery?:{stamp:string;tests:string[];paths:string[]}
  suite?:{path:string;stamp:string;check:SourceCheck;project?:boolean}
  message?:string
}
export type SourceView = {
  root:string; path:string; token:string; before:string; after:string
  state:'preview'|'applied'|'restored'|'changed'|'interrupted'|'cancelled'
  checks:SourceCheck[]; at:number; suite?:{path:string;stamp:string;candidate:string}
}
// A single replacement is a single contiguous hunk. Keep common context short.
export function sourceHunk(oldText:string,newText:string) {
  const before=oldText.split('\n'),after=newText.split('\n')
  let start=0,end=0
  while(start<before.length && start<after.length && before[start]===after[start]) start++
  while(end<Math.min(before.length,after.length)-start && before[before.length-1-end]===after[after.length-1-end]) end++
  const lines=(values:string[],from:number,to:number,kind:'same'|'add'|'remove')=>
    values.slice(from,to).map((text,i)=>({kind,text:text.replace(/\r$/,''),line:from+i+1}))
  return [
    ...lines(before,Math.max(0,start-2),start,'same'),
    ...lines(before,start,before.length-end,'remove'),
    ...lines(after,start,after.length-end,'add'),
    ...lines(after,after.length-end,after.length-end+2,'same')
  ]
}
