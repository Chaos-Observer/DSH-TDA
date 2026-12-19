import type {TdaRuntime} from './runtime.ts'
import type {Diagnostics} from '../../../bundles/dsh-tda-harness/orchestration-domain.ts'
declare const __TDA_CATALOG__:Diagnostics['plugins']
const aliases:Record<string,string>={
  'goal-state':'goalTree','task-pool':'taskPool','skill-registry':'skills','subagent-dispatch':'dispatch','meta-thinking':'meta','plugin-scout':'scout'
}
export function diagnostics(runtime:TdaRuntime){
  const catalog=typeof __TDA_CATALOG__==='undefined'?[]:__TDA_CATALOG__
  const plugins=catalog.map(item=>{
    const short=item.name.slice(4)
    const key=(aliases[short]??short) as keyof TdaRuntime
    const status=!runtime[key]?'未装载':key==='executor'||key==='planner'?'桌面自动执行关闭':'已装载'
    return {...item,status}
  })
  let last=process.cpuUsage(),time=performance.now(),cpu:number|undefined
  return ():Diagnostics=>{
    const now=performance.now(),elapsed=now-time
    if(elapsed>=1000){
      const diff=process.cpuUsage(last)
      cpu=Math.round((diff.system+diff.user)/(elapsed*10))
      last=process.cpuUsage();time=now
    }
    return {plugins,rss:Math.round(process.memoryUsage.rss()/1048576),uptime:Math.floor(process.uptime()),...(cpu===undefined?{}:{cpu})}
  }
}
