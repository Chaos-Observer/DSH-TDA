export type NoteEvidence = { confirmation?:string; evidence?:string[] }
export function noteEvidence(value:Record<string,unknown>):NoteEvidence {
  const result:NoteEvidence={}
  if(value.confirmation!==undefined) {
    if(typeof value.confirmation!=='string'||value.confirmation.length>480)throw Error('确认依据限 480 字。')
    const text=value.confirmation.trim()
    if(text)result.confirmation=text
  }
  if(value.evidence!==undefined) {
    if(!Array.isArray(value.evidence)||value.evidence.length>4)throw Error('最多保存四条证据链接。')
    const links:string[]=[]
    for(const raw of value.evidence) {
      if(typeof raw!=='string'||!raw.trim()||raw.length>2048)throw Error('证据链接无效。')
      const text=raw.trim()
      let url:URL
      try{url=new URL(text)}catch{throw Error('证据链接须为完整的 HTTP 或 HTTPS 地址。')}
      if(!/^https?:\/\//i.test(text)||!['http:','https:'].includes(url.protocol)||url.username||url.password||/[\u0000-\u0020\u007f]/.test(text))throw Error('证据链接须为不含凭据的 HTTP 或 HTTPS 地址。')
      if(!links.includes(text))links.push(text)
    }
    if(links.length)result.evidence=links
  }
  return result
}
export function noteEvidenceLines(note:NoteEvidence) {
  return [...(note.confirmation?['确认依据 · '+note.confirmation]:[]),...(note.evidence??[]).map(url=>'证据链接 · '+url)]
}
