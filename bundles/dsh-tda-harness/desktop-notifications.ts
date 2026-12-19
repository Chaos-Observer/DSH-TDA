import {createElement as h,useState} from 'react'
import {buildId} from './build.ts'
import {endpoint} from './workflow.ts'

const enabled='tda.desktop-notifications.v1.'
const read=(key:string)=>{try{return localStorage.getItem(key)}catch{return null}}
export function DesktopAlerts({scope}:{scope:string}){
  const key=enabled+scope
  const [on,setOn]=useState(()=>read(key)==='on')
  const [status,report]=useState('')
  const toggle=async()=>{
    try{
      if(!on&&(!('Notification' in window)||await Notification.requestPermission()!=='granted')){
        report('当前环境未允许系统通知，仍可在任务全景查看提醒。')
        return
      }
      localStorage.setItem(key,on?'off':'on')
      setOn(!on);report('')
      window.dispatchEvent(new Event('tda-alert-preference'))
    }catch{report('系统通知暂不可用，仍可在任务全景查看提醒。')}
  }
  return h('div',null,h('button',{type:'button',className:'tda-preview','aria-pressed':on,onClick:()=>void toggle()},
    on?'关闭系统通知':'启用系统通知'),
    h('p',null,status||'仅在 DSH 运行期间提醒新事项。通知隐藏项目、任务和对话内容。'))
}

export function monitorNotices(){
  let disposed=false,busy=false
  const active=new Map<string,Notification>()
  const close=()=>{for(const notice of active.values())notice.close();active.clear()}
  const poll=async()=>{
    if(disposed||busy)return
    if(!('Notification' in window)||Notification.permission!=='granted'){close();return}
    try{
      if(!Object.keys(localStorage).some(k=>k.startsWith(enabled)&&read(k)==='on')){close();return}
      busy=true
      const res=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(5000)})
      if(!res.ok||disposed)return
      const data=await res.json()
      if(disposed||data.build!==buildId||!data.changesHealthy||!Array.isArray(data.notices)||!data.scope||
        read(enabled+data.scope)!=='on'){close();return}
      const slot=enabled+data.scope+'.seen'
      const ids:string[]=data.notices.map((n:{id:string})=>n.id).filter((id:unknown)=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id))
      const seen=new Set<string>(JSON.parse(read(slot)??'[]'))
      const fresh=ids.filter(id=>!seen.has(id))
      if(!ids.length){close();return}
      if(!fresh.length)return
      close()
      const notice=new Notification('TDA · '+fresh.length+' 项新提醒',{body:'请打开 DSH 的任务全景查看。',tag:'tda-'+data.scope})
      active.set(data.scope,notice)
      notice.onclick=()=>{window.focus();notice.close()}
      localStorage.setItem(slot,JSON.stringify([...new Set([...ids,...seen])].slice(0,1024)))
    }catch{/* Workspace reminders remain the source of truth. */}
    finally{busy=false}
  }
  const onChange=()=>{close();void poll()}
  window.addEventListener('tda-alert-preference',onChange)
  const timer=setInterval(()=>void poll(),15000)
  void poll()
  return ()=>{disposed=true;clearInterval(timer);window.removeEventListener('tda-alert-preference',onChange);close()}
}
