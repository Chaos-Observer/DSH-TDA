export const formats={document:'文档',checklist:'行动清单',table:'表格',json:'结构化数据',receipt:'外部回执'} as const
export type Format=keyof typeof formats
export function isFormat(v:unknown):v is Format{return typeof v==='string'&&Object.hasOwn(formats,v)}
export const directions:Record<Format,string>={
  document:'交付可直接使用的 Markdown 正文。',
  checklist:'交付至少两项不同的行动清单，每行用 - [ ] 开头，写清动作和完成条件，不加标题。',
  table:'仅输出 JSON 二维数组，第一行为不重复的列名，至少两列一行数据，单元格为非空字符串或有限数字。不要代码围栏。',
  json:'仅输出有效的非空 JSON 对象，使用描述性字段名。不加代码围栏。',
  receipt:'由项目参与人提交外部结果的来源和核对记录。模型不能代填。'
}
export function formatIssue(kind:Format,text:string):string{
  if(kind==='receipt')return '请提交外部回执'
  if(!text.trim())return '缺少成果'
  if(kind==='document')return ''
  if(kind==='checklist'){
    const rows=text.trim().split(/\r?\n/).map(x=>x.trim()).filter(Boolean)
    return rows.length>=2&&rows.every(x=>/^- \[ \] \S/.test(x))&&new Set(rows).size===rows.length?'':directions[kind]
  }
  try{
    const v=JSON.parse(text)
    if(kind==='json')return v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>k.trim())&&Object.keys(v).length?'':directions[kind]
    if(Array.isArray(v)&&v.length>=2&&Array.isArray(v[0])&&v[0].length>=2&&
       v[0].every((x:unknown)=>typeof x==='string'&&x.trim())&&new Set(v[0].map((x:string)=>x.trim())).size===v[0].length&&
       v.every(row=>Array.isArray(row)&&row.length===v[0].length&&row.every(x=>Number.isFinite(x)||typeof x==='string'&&x.trim())))return ''
  }catch{}
  return directions[kind]
}
export function exportContent(kind:Format,text:string){
  if(kind==='table'&&!formatIssue(kind,text)){
    const cell=(value:unknown)=>{
      const s=String(value)
      const safe=typeof value==='string'&&/^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/u.test(s)?"'"+s:s
      return '"'+safe.replaceAll('"','""')+'"'
    }
    return {ext:'csv',content:'\uFEFF'+(JSON.parse(text) as unknown[][]).map(row=>row.map(cell).join(',')).join('\r\n')}
  }
  return {ext:kind==='json'?'json':kind==='receipt'?'txt':'md',content:text}
}
