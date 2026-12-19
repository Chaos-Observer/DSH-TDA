// Local, self-contained preview with synthetic tasks. No project storage or DSH required.
import { createServer } from 'node:http';
import {PAGE_HTML} from '../plugins/tda-display/src/page.ts';
import {createDisplayService} from '../plugins/tda-display/src/service.ts';

import assert from 'node:assert/strict';

const at=Date.now();
const goals=['适配 DSH 0.3 并验证真实会话','完善长期任务恢复机制'].map((objective,i)=>({goalId:'G-'+i,objective,focus:i===0,phase:'active',stage:'executing',zone:'normal'}));
const tasks=['核对工具在真实会话中的可见范围','接入 Agent 生命周期','复验原生工具注册表','加载任务池插件','审批与认领回归','验证审计恢复','补充重启后的结果核对','复盘重复执行场景'].map((subject,i)=>({subject,id:'T-10'+i,goalId:i<5?'G-0':'G-1',phase:['blocked','active','complete','complete','active','active','active','complete'][i],stage:['waiting','executing','verifying','verifying','verifying','planning','executing','verifying'][i],proposalPending:i===5,updatedAt:at,blockedBy:({0:['T-101','T-102'],1:['T-103'],2:['T-103'],4:['T-100'],5:['T-100'],6:['T-107']})[i]??[],blockedReason:i===0?'等待会话初始化完成，再核对工具清单。':undefined,evidence:[2,3,7].includes(i)?['run-'+i]:[],outcome:i===7?'failed':[2,3].includes(i)?'success':undefined,ownerId:[1,6].includes(i)?'session-0'+i:undefined}));
const svc=createDisplayService({goal:{list:()=>goals},taskPool:{list:()=>tasks},graph:{treeView:()=>({goals:goals.map(g=>({...g,id:g.goalId,label:g.objective})),tasks:tasks.map(t=>({...t,label:t.subject,rootGoalId:t.goalId})),edges:[]})}});
const s=svc.snapshot();
assert.equal(s.overview.tasks.executing,2);
const demo=PAGE_HTML.replace('load();\n</script>',()=> 'snapshot='+JSON.stringify(s).replaceAll('<','\\u003c')+';render(snapshot);document.getElementById("meta").textContent="演示数据 · 只读预览";\n</script>');

const server = createServer((req, res) => {
  if (req.method !== 'GET' || req.url !== '/') {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(demo);
});
server.listen(Number(process.argv[2] || 7392), '127.0.0.1', () => {
  console.log('TDA preview http://127.0.0.1:' + server.address().port + '/');
});
