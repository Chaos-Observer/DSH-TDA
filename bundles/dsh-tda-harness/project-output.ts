import {createElement as h,useState} from 'react'
import {exportContent,formats,type Format} from './deliverables.ts'
export function ProjectOutput({kind,text,id}:{kind:Format;text:string;id:string}){
  const download=()=>{
    const file=exportContent(kind,text)
    const url=URL.createObjectURL(new Blob([file.content],{type:'application/octet-stream'}))
    const a=document.createElement('a')
    a.href=url
    a.download='TDA-'+id.replace(/[^a-z0-9_-]/gi,'-')+'.'+file.ext
    a.click()
    setTimeout(()=>URL.revokeObjectURL(url),2000)
  }
  const grid=kind==='table'?JSON.parse(text) as (string|number)[][]:undefined
  return h('div',null,
    grid?h('div',{style:{maxWidth:'100%',overflowX:'auto'}},h('table',{style:{borderCollapse:'collapse',width:'100%',fontSize:13,lineHeight:1.55}},
      h('tbody',null,...grid.map((row,i)=>h('tr',{key:i},...row.map((v,j)=>h(i?'td':'th',
        {key:j,style:{padding:'8px 10px',borderBottom:'1px solid #8797a742',background:i===0?'#229c891c':i%2?'transparent':'#8797a70d',minWidth:72,textAlign:'left',overflowWrap:'anywhere'}},String(v)))))))):
    h('pre',null,kind==='json'?JSON.stringify(JSON.parse(text),null,2):text),
    h('button',{className:'tda-preview',onClick:download},kind==='table'?'导出 CSV':'导出'+formats[kind]))
}
export function Receipt({disabled,submit,downstream}:{disabled:boolean;downstream:boolean;submit:(value:{source:string;note:string})=>void}){
  const [source,origin]=useState(''),[note,record]=useState('')
  const style={display:'block',width:'100%',boxSizing:'border-box',margin:'4px 0 10px',borderRadius:7,border:'1px solid #8797a76b',background:'transparent',color:'inherit',padding:8,font:'inherit'} as const
  return h('div',{className:'tda-health-summary'},
    h('label',null,'回执来源或编号',h('input',{style,maxLength:180,value:source,onChange:(e:{target:{value:string}})=>origin(e.target.value)})),
    h('label',null,'实际核对结果',h('input',{style,maxLength:400,value:note,onChange:(e:{target:{value:string}})=>record(e.target.value)})),
    h('small',null,'仅登记已核对的事实，不会访问外部系统。'+(downstream?'后续模型会收到回执，请勿填写敏感信息。':'')),
    h('button',{className:'tda-action',disabled:disabled||!source.trim()||note.trim().length<4,onClick:()=>submit({source,note})},'确认已核对并提交回执'))
}
