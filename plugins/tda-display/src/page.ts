/** 单页应用（J5 内联 HTML/JS，零构建零 CDN；**页面静态零动态数据**——数据全走
 *  /api/snapshot + DOM textContent 构建，注入面在浏览器侧天然关闭）。 */
export const PAGE_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TDA · 任务全景</title>
<style>
*{box-sizing:border-box}
:root{--ink:#192d35;--teal:#086d64;--line:#dce5e5;--muted:#526b73}
body{margin:0;background:#f3f6f6;color:var(--ink);font:14px/1.6 system-ui,"Microsoft YaHei",sans-serif}
button,input,select{font:inherit;color:inherit;background:white;border:1px solid var(--line);border-radius:8px;padding:7px 13px;max-width:100%}
button,select{cursor:pointer}
button:hover{border-color:var(--teal);background:#edf8f6}
nav,.bar,.row,.filters{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
nav{background:#102e35;color:white;padding:12px 4vw}
nav strong{letter-spacing:3px;font-size:18px;padding-right:22px;color:#8ce2ca}
nav button{border:none;color:#d1e1e4;background:none}
nav button.active,nav button:hover{background:#305058;color:white}
#meta{font-size:12px;margin-left:auto;color:#b2d9d2}
main,#controls{max-width:1480px;padding:0 4vw;margin:0 auto}
main{padding-bottom:4rem;overflow-wrap:anywhere}
#controls{margin-top:28px;margin-bottom:18px}
[hidden]{display:none!important}
h1{margin:0 auto 0 0;font-size:26px;letter-spacing:1px}
h2,h3{margin:22px 0 12px}
h3{font-size:16px}
small,.note{color:var(--muted);font-size:12px}
.filters{gap:8px;margin-bottom:22px}
.filters button{flex:1;text-align:left;min-width:90px;padding:11px 15px;display:flex;align-items:center;justify-content:space-between;gap:7px;font-size:13px}
.filters b{font-size:21px;font-variant-numeric:tabular-nums}
.filters [aria-pressed=true]{background:var(--teal);color:white}
.layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(270px,29%);gap:20px;align-items:start}
.box,aside,table{background:white;border:1px solid var(--line);border-radius:13px;overflow:hidden;margin-bottom:16px}
aside{position:sticky;top:15px;padding:20px;max-height:calc(100vh - 30px);overflow:auto}
aside h2{font-size:19px;margin:12px 0 6px}
aside button{display:block;text-align:left;margin:6px 0;width:100%;color:var(--teal);overflow-wrap:anywhere}
.row{padding:16px 18px}
.row strong{font-size:16px;flex:1;min-width:125px}
.line{height:5px;background:#e7eeed;border-radius:4px;overflow:hidden;display:flex;margin:0 18px 14px}
.line i{background:#168470}
.line i.fail{background:#d35843}
.task{display:grid;grid-template-columns:80px minmax(0,1fr) auto 14px;text-align:left;align-items:center;gap:12px;width:100%;border:0;border-top:1px solid #ecf0ef;border-radius:0;padding:13px 18px}
.task[aria-pressed=true]{background:#edf8f6;box-shadow:inset 3px 0 var(--teal)}
.task small{display:block}
.badge{display:inline-block;background:#edf1f4;color:#48606a;font-size:12px;border-radius:6px;padding:3px 8px;text-align:center;margin-right:4px}
.s1,.s2{background:#ffebe6;color:#a6361d}
.s3,.s6{background:#fff2d3;color:#85550a}
.s4,.s5{background:#e8efff;color:#2958b1}
.s9{background:#dcf5ed;color:#076653}
.reason{background:#fff2ed;color:#922f19;padding:10px 14px;border-radius:8px}
table{border-spacing:0;width:100%}
th,td{padding:11px;border-bottom:1px solid var(--line);text-align:left}
ul{list-style:none;padding-left:18px;border-left:1px solid #cbdad7}
li{padding:5px 0}
.alt{color:#85550a}
@media(max-width:850px){.layout{display:block}aside{position:static;max-height:none}nav{gap:2px}nav button{padding:6px}#meta{width:100%}.task{padding:12px;gap:7px;grid-template-columns:70px minmax(0,1fr) 12px}.task>.note{display:none}.filters button{min-width:95px;padding:6px 10px}h1{width:100%}input,select{width:100%}table{display:block;overflow-x:auto}}
.flow{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6%;position:relative;padding:18px;align-items:center;background:radial-gradient(#dee8e8 .8px,transparent .8px) 0 0/16px 16px,#fafcfc}
.flow svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.flow section{min-width:0;position:relative;display:grid;gap:14px}
.flow button,.flow .missing{padding:14px;text-align:left;white-space:normal;overflow-wrap:anywhere;min-width:0;box-shadow:0 3px 8px #153e4409}
.flow button strong,.flow button small,.flow .missing small{display:block;margin-top:6px}
.flow [aria-pressed=true]{background:#def3ee;border:2px solid var(--teal)}
.flow .missing{background:#fff5eb;border:1px dashed #ae6642;border-radius:8px}
.flow .note{text-align:center}
.flowbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:22px 0 14px}
.flowbar select{flex:1;min-width:0}
.flowbar h1{margin-right:10px}
@media(max-width:760px){.flow{grid-template-columns:minmax(0,1fr);gap:32px;padding:12px}.flow section{gap:8px}.flowbar select{flex:auto;width:100%}.flow section:not(:first-of-type):before{content:'↓';position:absolute;top:-32px;left:50%;color:var(--teal);font-size:20px}.flow svg{display:none}}
</style></head><body>
<nav>
 <strong>TDA</strong><button data-v="panorama" class="active">任务全景</button>
 <button data-v="inbox" hidden>收件箱</button>
 <button data-v="dependencies">依赖图</button>
 <button data-v="spectrum">树谱</button>
 <button data-v="overview">状态总览</button>
 <button data-v="approvals">审批与审计</button>
 <span class="meta" id="meta"></span>
</nav>
<div id="controls" class="bar"><h1>任务全景</h1><select id="goal" aria-label="筛选目标"></select><input type="search" id="query" placeholder="搜索任务、目标或会话" aria-label="搜索任务、目标或会话"></div>
<main id="view"></main>
<script>
'use strict';
const $=document.getElementById('view');
const el=(tag,text)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const badge=(t)=>{const s=el('span',t);s.className='badge';return s;};
let current='panorama';
const goalFilter=document.getElementById('goal');
const query=document.getElementById('query');
const controls=document.getElementById('controls');
let snapshot, selected, filter=0, lastData;
const labels=['全部','阻塞','失败','待审批','执行中','验证中','等待','待执行','已暂停','成功','已结束'];
function status(t){
 if(t.phase==='complete')return t.outcome==='success'?9:t.outcome==='failed'?2:10;
 if(t.phase==='blocked')return 1;
 if(t.proposalPending)return 3;
 if(t.phase==='paused')return 8;
 return ({executing:4,verifying:5,waiting:6})[t.stage]||7;
}
function part(tag,cls,text){const n=el(tag,text);n.className=cls;return n}
function action(cls,text,fn,pressed){
 const n=part('button',cls,text);
 n.onclick=fn;
 if(pressed!==undefined)n.setAttribute('aria-pressed',String(pressed));
 return n;
}
// Focus on one hop in each direction. The counts below include transitive edges.
let graphObserver;
function dependencies(s){
 const tasks=s.panorama;
 const nodes=new Map(tasks.map(t=>[t.id,t]));
 const goals=new Map(s.overview.goals.map(g=>[g.goalId,g.objective]));
 const before=new Map(),after=new Map();
 for(const t of tasks){
  const ids=new Set(t.blockedBy);
  before.set(t.id,ids);
  for(const id of ids){
   if(!after.has(id))after.set(id,new Set());
   after.get(id).add(t.id);
  }
 }
 const focus=nodes.get(selected)||tasks.find(t=>t.phase==='blocked')||tasks.find(t=>t.blockedBy.length)||tasks[0];
 const top=part('div','flowbar');
 top.append(el('h1','任务依赖图'));$.append(top);
 if(!focus){$.append(el('p','暂无任务数据'));return}
 selected=focus.id;
 function reach(edges){
  const seen=new Set([selected]),queue=[selected];
  for(const id of queue){
   for(const next of edges.get(id)||[]){
    if(!seen.has(next)){seen.add(next);queue.push(next)}
   }
  }
  seen.delete(selected);
  return seen;
 }
 const up=reach(before),down=reach(after);
 const cycle=[...up].some(id=>down.has(id))||before.get(selected).has(selected);
 const choose=id=>{selected=id;render(snapshot)};
 const select=el('select');
 select.setAttribute('aria-label','定位任务');
 for(const t of tasks)select.add(new Option(t.subject+' · '+t.id,t.id));
 select.value=selected;select.onchange=()=>choose(select.value);
 function openTask(){
  goalFilter.value='';query.value='';filter=0;
  document.querySelector('[data-v="panorama"]').click();
  $.querySelector('.task[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
 }
 top.append(select,action('','查看任务详情',openTask));
 $.append(part('p','note','箭头从前置任务指向后续任务。选择节点继续追踪，统计包含间接依赖。'));
 if(cycle)$.append(part('p','reason','当前任务存在循环依赖，请核对前置关系。'));
 const panel=part('article','box'),row=part('div','row');
 row.append(el('strong',focus.subject),badge('上游 '+up.size),badge('下游 '+down.size));
 panel.append(row);
 if(focus.blockedReason)panel.append(part('div','reason',focus.blockedReason));
 const flow=part('div','flow');
 panel.append(flow);$.append(panel);
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('aria-hidden','true');flow.append(svg);
 function column(title,ids,center=false){
  const col=el('section');flow.append(col);
  const cards=[];
  for(const id of ids){
   const t=nodes.get(id);
   const card=t?action('',undefined,center?openTask:()=>choose(id),center):part('div','missing');
   card.append(part('small','',title+' · '+id));
   if(t){
    card.append(el('strong',t.subject),part('small','',goals.get(t.goalId)||t.goalId),
     part('span','badge s'+status(t),labels[status(t)]));
    if(center&&t.ownerId)card.append(el('small','负责会话 · '+t.ownerId));
   }else card.append(el('strong','任务未载入'));
   col.append(card);cards.push(card);
  }
  if(!cards.length)col.append(part('p','note','无'+title));
  return cards;
 }
 const left=column('前置任务',before.get(selected));
 const [middle]=column('当前任务',[selected],true);
 const right=column('后续任务',after.get(selected)||[]);
 function draw(){
  svg.replaceChildren();
  if(!svg.clientWidth)return;
  const box=svg.getBoundingClientRect();
  function connect(a,b){
   const start=a.getBoundingClientRect(),end=b.getBoundingClientRect();
   const x=start.right-box.left,y=start.top+start.height/2-box.top;
   const u=end.left-box.left-3,v=end.top+end.height/2-box.top,k=(x+u)/2;
   const path=document.createElementNS(svg.namespaceURI,'path');
   path.setAttribute('d','M '+x+' '+y+' C '+k+' '+y+' '+k+' '+v+' '+u+' '+v+' m -6 -4 l 6 4 -6 4');
   path.setAttribute('stroke','#338778');path.setAttribute('stroke-width','1.7');
   path.setAttribute('fill','none');svg.append(path);
  }
  left.forEach(a=>connect(a,middle));right.forEach(b=>connect(middle,b));
 }
 graphObserver=new ResizeObserver(draw);
 graphObserver.observe(flow);
 for(const node of [...left,middle,...right])graphObserver.observe(node);
 draw();
}
function panorama(s){
 const tasks=s.panorama;
 const byId=new Map(tasks.map(t=>[t.id,t]));
 const goals=new Map(s.overview.goals.map(g=>[g.goalId,g]));
 for(const t of tasks)if(!goals.has(t.goalId))goals.set(t.goalId,{objective:t.goalId,goalId:t.goalId});
 const chosen=goalFilter.value;
 goalFilter.replaceChildren(new Option('全部目标',''));
 for(const [id,g] of goals)goalFilter.add(new Option(g.objective,id));
 goalFilter.value=goals.has(chosen)?chosen:'';
 const term=query.value.trim().toLowerCase();
 const scoped=tasks.filter(t=>(!goalFilter.value||t.goalId===goalFilter.value)&&
  [t.id,t.subject,t.ownerId,goals.get(t.goalId).objective].some(x=>x&&x.toLowerCase().includes(term)));
 const counts=labels.map(()=>0);
 for(const t of scoped)counts[status(t)]++;
 counts[0]=scoped.length;
 const filters=part('div','filters');
 labels.forEach((name,i)=>{
  if(!counts[i]&&i>5&&i!==9&&i!==filter)return;
  const b=action('',name,()=>{filter=i;render(snapshot)},filter===i);
  b.append(el('b',counts[i]));filters.append(b);
 });
 const layout=part('div','layout'), list=el('section'), detail=el('aside');
 layout.append(list,detail);$.append(filters,layout);
 const groups=new Map();
 const visible=[];
 for(const t of scoped){
  if(filter&&status(t)!==filter)continue;
  if(!groups.has(t.goalId))groups.set(t.goalId,[]);
  groups.get(t.goalId).push(t);visible.push(t);
 }
 const pick=visible.find(t=>t.id===selected)||visible.reduce((a,b)=>!a||status(b)<status(a)?b:a,undefined);
 selected=pick?.id;
 function choose(id,reset=false){
  if(reset){filter=0;query.value='';goalFilter.value=''}
  selected=id;render(snapshot);
  const target=matchMedia('(max-width:850px)').matches?$.querySelector('aside'):$.querySelector('.task[aria-pressed=true]');
  target?.scrollIntoView({block:'nearest'});
 }
 const stats=new Map();
 for(const t of tasks){
  if(!stats.has(t.goalId))stats.set(t.goalId,{total:0,done:0,fail:0});
  const x=stats.get(t.goalId);x.total++;if(status(t)===9)x.done++;if(status(t)===2)x.fail++;
 }
 for(const [id,g] of goals){
  const items=groups.get(id)||[];
  if(!items.length&&(term||filter||stats.has(id)||(goalFilter.value&&goalFilter.value!==id)))continue;
  const box=part('article','box'), header=part('div','row');
  const {total,done,fail}=stats.get(id)||{total:0,done:0,fail:0};
  if(g.focus)header.append(part('span','badge s9','焦点'));
  header.append(el('strong',g.objective),part('small','', '全目标成功 '+done+' / '+total+(fail?' · 失败 '+fail:'')));
  const bar=part('div','line');
  for(const [n,c] of [[done,''],[fail,'fail']]){
   const segment=part('i',c);segment.style.width=(100*n/(total||1))+'%';bar.append(segment);
  }
  box.append(header,bar);
  if(!items.length)box.append(part('div','row note','暂无任务'));
  for(const t of items.sort((a,b)=>status(a)-status(b)||b.updatedAt-a.updatedAt)){
   const b=action('task',undefined,()=>choose(t.id),selected===t.id);
   const body=el('span',t.subject);
   const info=t.blockedReason||(t.blockedBy.length?'前置任务 '+t.blockedBy.length:'');
   if(info)body.append(el('small',info));
   b.append(part('span','badge s'+status(t),labels[status(t)]),body,
    part('span','note',t.evidence.length?'证据 '+t.evidence.length:t.ownerId||''),el('span','›'));
   box.append(b);
  }
  list.append(box);
 }
 if(!pick){
  if(!list.children.length)list.append(el('p',tasks.length?'没有符合条件的任务':'暂无任务数据'));
  detail.hidden=true;return;
 }
 const t=pick;
 detail.append(part('span','badge s'+status(t),labels[status(t)]),el('h2',t.subject),el('small',t.id),
  el('p',goals.get(t.goalId).objective),el('small','更新于 '+new Date(t.updatedAt).toLocaleString()));
 detail.append(action('','查看依赖图 →',()=>document.querySelector('[data-v="dependencies"]').click()));
 if(t.ownerId)detail.append(el('p','负责会话 · '+t.ownerId));
 if(t.blockedReason)detail.append(part('p','reason',t.blockedReason));
 if(t.proposalPending)detail.append(el('p','等待审批，请在 DSH 中处理。'));
 function links(title,ids){
  if(!ids.length)return;
  detail.append(el('h3',title));
  for(const id of ids){
   const item=byId.get(id);
   detail.append(item?action('',labels[status(item)]+' · '+item.subject+' ↗',()=>choose(id,true)):el('p',id+'（当前范围外）'));
  }
 }
 links('上级任务',t.parentTaskId?[t.parentTaskId]:[]);
 links('子任务',tasks.filter(x=>x.parentTaskId===t.id).map(x=>x.id));
 links('前置任务',t.blockedBy);
 links('依赖此任务',tasks.filter(x=>x.blockedBy.includes(t.id)).map(x=>x.id));
 detail.append(el('h3','证据引用 · '+t.evidence.length));
 if(!t.evidence.length)detail.append(el('small','暂无证据引用'));
 for(const ref of t.evidence)detail.append(el('p',ref));
}
query.oninput=goalFilter.onchange=()=>{if(snapshot)render(snapshot)};
async function load(){
 const meta=document.getElementById('meta');
 try{
  const r=await fetch('/api/snapshot',{cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw Error();
  const data=await r.json();
  const key=JSON.stringify({...data,at:0});
  snapshot=data;
  if(key!==lastData){render(data);lastData=key}
  meta.textContent='更新于 '+new Date(data.at).toLocaleTimeString()+(data.degraded.length?' · 部分数据不可用 '+data.degraded.join(','):'');
 }catch{meta.textContent=snapshot?'刷新失败 · 保留上次数据':'连接失败 · 正在重试'}
 finally{setTimeout(load,2000)}
}
function renderInbox(s){
 const title=el('h2','需求收件箱');
 $.append(title);
 if(!s.inbox){
  $.append(el('p','暂时无法读取收件箱，正在重试。'));
  return;
 }
 if(!s.inbox.length){
  $.append(el('p','没有排队中的需求。'));
  return;
 }
 $.append(part('p','note','按接收顺序排列，进入澄清流程后移出队列。需求原文保留在来源会话。'));
 const box=part('section','box');
 s.inbox.forEach((item,index)=>{
  const row=part('div','row');
  row.append(badge(String(index+1)),el('strong',item.id),el('span','来源会话 · '+item.sessionId),
   el('small',new Date(item.createdAt).toLocaleString()));
  box.append(row);
 });
 $.append(box);
}
function render(s){
 const inboxTab=document.querySelector('[data-v="inbox"]');
 inboxTab.hidden=!s.inbox&&!s.degraded.includes('inbox')&&current!=='inbox';
 inboxTab.textContent=s.inbox?'收件箱 · '+s.inbox.length:'收件箱';
 graphObserver?.disconnect();
 graphObserver=undefined;
 controls.hidden=current!=='panorama';
 $.replaceChildren();
 if(current==='inbox')return renderInbox(s);
 if(current==='panorama')return panorama(s);
 if(current==='dependencies')return dependencies(s);
 if(current==='spectrum'){
  const h=el('h2','树谱');$.appendChild(h);
  const ul=el('ul');ul.className='tree';
  // 由 goals/tasks/edges 重建层级（T4.3 treeView 投影）
  const goalNodes=s.spectrum.goals||[],taskNodes=s.spectrum.tasks||[],edges=s.spectrum.edges||[];
  const tasksOf=(gid)=>taskNodes.filter(t=>edges.some(e=>e.kind==='parent'&&e.from===gid&&e.to===t.id)||t.rootGoalId===gid);
  const childGoals=(gid)=>goalNodes.filter(g=>edges.some(e=>e.kind==='parent'&&e.from===gid&&e.to===g.id));
  const taskAlt=(tid)=>{const e=edges.find(x=>x.kind==='alternativeOf'&&x.from===tid);return e?e.to:undefined;};
  const goalNode=(g,depth)=>{const li=el('li');
   li.appendChild(badge('目标'));li.appendChild(el('strong',g.label));li.appendChild(badge(g.stagePath?g.stagePath.join('/'):''));li.appendChild(badge('区域 '+g.zone));
   if(g.id===(s.spectrum.focusGoalId||''))li.appendChild(badge('焦点'));
   const ul=el('ul');
   childGoals(g.id).forEach(c=>ul.appendChild(goalNode(c,depth+1)));
   tasksOf(g.id).forEach(t=>{const li2=el('li');li2.appendChild(badge('任务'));li2.appendChild(el('span',t.label));li2.appendChild(badge(t.stagePath?t.stagePath.join('/'):''));li2.appendChild(badge('区域 '+t.zone));
    const alt=taskAlt(t.id);if(alt)li2.appendChild(el('span',' ⇢ 预案备选 '+alt)).className='alt';
    ul.appendChild(li2);});
   if(ul.children.length)li.appendChild(ul);
   return li;};
  const roots=goalNodes.filter(g=>!edges.some(e=>e.kind==='parent'&&e.to===g.id));
  roots.forEach(g=>ul.appendChild(goalNode(g,0)));
  if(s.spectrum.truncated)$.appendChild(el('p','⚠ 容量帽截断视图（T4.3 J7）'));
  $.appendChild(ul);
 }else if(current==='overview'){
  const h=el('h2','状态总览');$.appendChild(h);
  const o=s.overview;
  const t=el('p');t.appendChild(el('strong','任务：'));
  ['ready','executing','awaitingApproval','verifying','blocked','completedToday'].forEach(k=>t.appendChild(badge(k+' '+o.tasks[k])));
  $.appendChild(t);
  if(o.drift)$.appendChild(el('p','漂移：'+o.drift.band+'　趋势：['+o.drift.trend.join(', ')+']'));
  if(o.attention)$.appendChild(el('p','注意力：'+o.attention.consumedUnits+'/'+o.attention.quotaUnits+'（'+o.attention.zone+'），待决 '+o.attention.pendingCount));
  const tab=el('table');const tr=el('tr');['目标','阶段','区域','任务','完成'].forEach(x=>tr.appendChild(el('th',x)));tab.appendChild(tr);
  o.goals.forEach(g=>{const r=el('tr');[g.objective,g.phase+' / '+g.stage,g.zone,String(g.taskCount),String(g.completedCount)].forEach(x=>r.appendChild(el('td',x)));tab.appendChild(r);});
  $.appendChild(tab);
 }else{
  const h=el('h2','审批与审计');$.appendChild(h);
  $.appendChild(el('h3','待你决断（'+s.approvals.length+'）——动作仍走 DSH User Approval，本页只呈现'));
  const tab=el('table');const tr=el('tr');['ID','类型','风险','主题','摘要','理由'].forEach(x=>tr.appendChild(el('th',x)));tab.appendChild(tr);
  s.approvals.forEach(a=>{const r=el('tr');[a.approvalId,a.kind,a.riskLevel,a.subject,a.summary,(a.riskReasons||[]).join('；')].forEach(x=>r.appendChild(el('td',x)));tab.appendChild(r);});
  $.appendChild(tab);
  $.appendChild(el('h3','最近决策链'));
  const ul=el('ul');
  s.audit.recentDecisions.forEach(d=>ul.appendChild(el('li',new Date(d.at).toLocaleTimeString()+'　'+d.kind+(d.approvalId?'　'+d.approvalId:''))));
  $.appendChild(ul);
 }
}
document.querySelectorAll('nav button').forEach(b=>b.addEventListener('click',()=>{
 document.querySelectorAll('nav button').forEach(x=>x.classList.remove('active'));b.classList.add('active');
 current=b.dataset.v;if(snapshot)render(snapshot);}));
load();
</script></body></html>`;
