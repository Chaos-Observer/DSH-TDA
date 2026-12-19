import { createElement as h, useState } from 'react'
import { fundLines, handoff, reviewLines, noteKinds, type ProjectBrief } from './brief-domain.ts'
import { noteEvidenceLines } from './note-evidence.ts'
import type { Submit } from './workflow.ts'
import { buildId } from './build.ts'

export function Brief({ goalId, submit, pending, inspect, openBudget }: {
  goalId:string; openBudget:()=>void; submit:Submit; pending:boolean; inspect:(id:string,state:string)=>void
}) {
  const [data,update]=useState<ProjectBrief>()
  const [days,changeDays]=useState('')
  const [kind,choose]=useState('决定')
  const [text,edit]=useState('')
  const [confirmation,setConfirmation]=useState('')
  const [evidence,setEvidence]=useState('')
  const clear=()=>{edit('');setReviseId('');setConfirmation('');setEvidence('')}
  const [reviseId,setReviseId]=useState('')
  const [message,notify]=useState('')
  const [expanded,show]=useState(false)
  const run=async (action='project-brief',noteId?:string)=>{
    if(pending)return
    notify('')
    const ref={goalId,build:buildId}
    const metadata={confirmation,evidence:evidence.split(/\r?\n/).map(s=>s.trim()).filter(Boolean)}
    try {
      if(action!=='project-brief') {
        await submit({...ref,action,noteId,...(action==='set-health-days'?{days:Number(days),healthRevision:data?.health?.revision}:{}),...(action==='add-project-note'?{kind,text,...metadata}:{}),...(action==='revise-project-note'?{text,...metadata}:{})})
        if(action==='add-project-note'||action==='revise-project-note'){clear()}
      }
      const result=await submit({...ref,action:'project-brief'})
      if(result.brief?.goalId===goalId){update(result.brief);changeDays(String(result.brief.health?.days??3))}
    } catch(e){notify(e instanceof Error?e.message:'请重新加载简报。')}
  }
  const [notice,report]=useState('')
  const follow=async(index:number)=>{
    if(pending || !data?.retrospective?.frozen)return
    notify('');report('')
    try {
      const result=await submit({action:'draft-review-item',goalId,index,revision:data.retrospective.revision,build:buildId})
      report(result.text??'请查看收件箱。')
    } catch(e){notify(e instanceof Error?e.message:'请刷新后重试。')}
  }
  const download=()=>{
    if(!data)return
    const a=document.createElement('a')
    const url=URL.createObjectURL(new Blob([handoff(data)],{type:'text/markdown;charset=utf-8'}))
    a.href=url
    a.download='TDA-'+goalId.replace(/[^a-zA-Z0-9_-]/g,'-')+'-交接.md'
    document.body.append(a)
    try {a.click()} finally {a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
  }
  return h('section',{className:'tda-brief','aria-label':'项目简报'},
    h('button',{className:'tda-brief-toggle',disabled:pending,'aria-expanded':expanded,onClick:()=>{
      show(!expanded);if(!expanded)void run()
    }},h('strong',null,'项目简报与交接'),h('span',null,expanded?'收起 ↑':'查看下一步 →')),
    expanded?h('div',null,
      message?h('p',{role:'alert'},message):null,
      h('div',{className:'tda-controls'},h('button',{disabled:pending,onClick:()=>void run()},'刷新简报'),
        data?h('button',{onClick:download},'导出交接单'):null,
        data?h('small',null,'更新于 '+new Date(data.at).toLocaleTimeString()):null),
      data?h('div',{className:'tda-brief-grid'},
        h('div',null,data.health?h('div',{className:'tda-health-summary'},h('strong',null,'项目健康 · '+data.health.state),h('small',null,data.health.summary),h('small',null,'等待前置 '+data.health.waiting+' · 暂停 '+data.health.paused+' · 长期未更新 '+data.health.delayed),
          ...data.health.attention.map(id=>data.tasks.find(t=>t.id===id)).map(t=>t?h('button',{key:t.id,className:'tda-preview',onClick:()=>inspect(t.id,t.state)},'查看进度 · '+t.title):null),
          h('details',{className:'tda-health-log'},
            h('summary',null,'未更新时限 '+data.health.days+' 天 · 健康历史'),
            h('p',null,'等待前置、受阻、暂停和协作中的任务不计入长期未更新。'),
            !data.delivered?h('div',{className:'tda-controls'},
              h('label',null,'未更新时限（天）',h('input',{type:'number',min:1,max:90,value:days,disabled:pending,
                onChange:(e:{target:{value:string}})=>changeDays(e.target.value)})),
              h('button',{disabled:pending||!Number.isInteger(Number(days))||Number(days)<1||Number(days)>90||Number(days)===data.health.days,
                onClick:()=>void run('set-health-days')},'保存时限')):null,
            h('small',null,'DSH 运行时每分钟检查，打开或刷新简报也会记录变化。保留最近 30 条。'),
            data.health.history.length?h('div',{'aria-label':'健康变化',style:{display:'flex',gap:3,alignItems:'flex-end',height:48}},
              ...data.health.history.slice().reverse().map(v=>h('div',{key:v.at,title:new Date(v.at).toLocaleString()+' · '+v.state+' · 需关注 '+v.attention.length,
                style:{flex:1,borderRadius:3,height:Math.min(48,6+v.attention.length*6),background:v.attention.length?'#cb7828':'#248878'}}))):null,
            ...data.health.history.map((v,i)=>h('p',{key:i},new Date(v.at).toLocaleString()+' · '+v.state+' · 时限 '+v.days+' 天 · 等待 '+v.waiting+' · 暂停 '+v.paused+' · 超时 '+v.delayed)))):null,
          data.funds?h('section',{className:'tda-health-summary','aria-label':'费用概况'},
            ...fundLines(data.funds).map((line,i)=>h(i?'small':'strong',{key:i},line)),
            h('button',{type:'button',className:'tda-preview',disabled:pending,onClick:openBudget},'前往预算与核账')):null,
          data.batch?h('div',{className:'tda-health-summary'},h('strong',null,'并行候选 · '+data.batch.taskIds.length+' / '+data.batch.limit),h('small',null,data.batch.reason),
            data.batch.planId?h('small',null,'准备单 '+data.batch.planId+' · 版本 '+data.batch.revision):null,
            ...data.batch.taskIds.map(id=>h('small',{key:id},data.tasks.find(t=>t.id===id)?.title??id)),h('small',null,'仍需进入编排核对版本、输出额度和执行方式')):null,
          data.retrospective?h('details',{className:'tda-health-summary'},
            h('summary',null,'交付复盘 · '+(data.retrospective.frozen?'已冻结':data.delivered?'历史快照缺失，显示实时数据':'预览')),
            ...reviewLines({...data.retrospective,risks:[]}).map((line,i)=>h('p',{key:i},line)),
            ...data.retrospective.risks.map((risk,i)=>h('div',{key:'risk-'+i,className:'tda-brief-risk'},
              h('p',null,'遗留 · '+risk),
              data.retrospective?.frozen?h('button',{disabled:pending,onClick:()=>void follow(i)},'转为下一轮草稿'):null)),
            notice?h('p',{role:'status'},notice):null):null,
          h('h3',null,'建议下一步'),
          ...data.suggested.map(id=>data.tasks.find(t=>t.id===id)!).map(t=>h('button',{key:t.id,className:'tda-brief-row',onClick:()=>inspect(t.id,t.state)},
            h('strong',null,t.state+' · '+t.title),h('small',null,t.reason+(t.impact && t.state!=='可开始'?' · 影响 '+t.impact+' 项后续':'')))),
          !data.suggested.length?h('p',null,data.delivered?'已交付，可导出交接记录。':'请核对阻塞情况或交付清单。'):null,
          h('h3',null,'需关注 · '+data.risks.length),...data.risks.map((r,i)=>h('p',{className:'tda-brief-risk',key:i},r)),
          h('details',null,h('summary',null,'最近变更与协作 · '+(data.changes.length+data.runs.length)),
            ...[...data.changes,...data.runs].map((r,i)=>h('p',{key:i},r)))),
        h('div',null,h('h3',null,'项目记录'),
          h('small',null,'与此目标关联的会话可读取记录。'),
          h('div',{className:'tda-controls'},...noteKinds.map(k=>h('button',{key:k,'aria-pressed':kind===k,onClick:()=>choose(k)},k))),
          h('input',{value:text,maxLength:480,disabled:pending,'aria-label':'记录内容',placeholder:'写下'+kind+'及其依据',onChange:(e:{target:{value:string}})=>edit(e.target.value)}),
          h('input',{value:confirmation,maxLength:480,disabled:pending,'aria-label':'确认依据',placeholder:'确认依据或用户原话（可选）',onChange:(e:{target:{value:string}})=>setConfirmation(e.target.value)}),
           h('textarea',{value:evidence,maxLength:8195,rows:3,disabled:pending,'aria-label':'证据链接',placeholder:'证据链接，每行一条，最多四条（可选）',onChange:(e:{target:{value:string}})=>setEvidence(e.target.value)}),
           h('small',null,'依据为记录者填写，链接仅保存引用，未自动访问或验证。修订时请核对新版依据。'),
           h('button',{className:'tda-action',disabled:pending||!text.trim(),onClick:()=>void run(reviseId?'revise-project-note':'add-project-note',reviseId||undefined)},reviseId?'保存决定修订':'保存记录'),
          reviseId?h('button',{className:'tda-preview',disabled:pending,onClick:clear},'取消修订'):null,
          ...data.notes.map(note=>h('div',{key:note.id,className:'tda-brief-note'},
            h('small',null,note.kind+' · 第 '+(note.revision??1)+' 版 · '+(note.source??'旧版未记录来源')+(note.resolvedAt?' · 已解决':'')+' · '+new Date(note.at).toLocaleString()),h('p',null,note.text),...noteEvidenceLines(note).map((line,i)=>h('small',{key:i},line)),
            note.kind==='待确认'&&!note.resolvedAt?h('button',{className:'tda-preview',disabled:pending,onClick:()=>void run('resolve-question',note.id)},'标记已解决'):null,
            note.kind==='决定'&&!note.resolvedAt?h('button',{className:'tda-preview',disabled:pending,onClick:()=>{setReviseId(note.id);choose('决定');edit(note.text);setConfirmation(note.confirmation??'');setEvidence((note.evidence??[]).join('\n'))}},'修订决定'):null)),
          data.noteHistory?.length?h('details',null,h('summary',null,'已替代决定 · '+data.noteHistory.length),...data.noteHistory.map(note=>h('div',{key:note.id,className:'tda-brief-note'},h('small',null,'决定 · 第 '+(note.revision??1)+' 版 · '+(note.source??'旧版未记录来源')+' · '+new Date(note.at).toLocaleString()+' · 已由新版 '+(note.supersededBy??'记录')),h('p',null,note.text),...noteEvidenceLines(note).map((line,i)=>h('small',{key:i},line))))):null)):null):null)
}
export const briefStyle=`
.tda-brief{background:var(--paper);padding:12px;border:1px solid var(--edge);border-radius:12px;margin:10px 0;overflow-wrap:anywhere}
.tda-brief-toggle,.tda-brief-row{cursor:pointer;display:flex;align-items:center;justify-content:space-between;color:inherit;background:none;border:none;font:inherit;width:100%;text-align:left;padding:0;gap:6px}
.tda-brief-toggle span{color:#239780}.tda-brief small{display:block;line-height:1.7;color:var(--muted)}
.tda-brief-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:16px}
.tda-brief-grid>div{min-width:0}.tda-brief h3{font-size:14px;margin:14px 0 8px}
.tda-health-summary{padding:10px;border-radius:8px;background:var(--soft);border-left:3px solid #239780}.tda-health-summary strong{display:block}.tda-health-summary small{display:block}.tda-brief-row{display:block;background:var(--soft);border-left:3px solid #239780;margin:6px 0;padding:10px;border-radius:6px;overflow-wrap:anywhere}
.tda-brief-risk{border-left:3px solid #c58332;padding-left:8px}.tda-brief details{margin-top:16px}
.tda-brief input,.tda-brief textarea{width:100%;box-sizing:border-box;min-width:0;margin:8px 0;padding:10px;border-radius:8px;background:var(--soft);color:inherit;border:1px solid var(--edge)}
.tda-brief .tda-controls button[aria-pressed=true]{background:#17695b;color:white}
.tda-brief-note{padding:10px 0;border-top:1px solid var(--edge);margin-top:8px}.tda-brief-note p{margin:5px 0}
`
