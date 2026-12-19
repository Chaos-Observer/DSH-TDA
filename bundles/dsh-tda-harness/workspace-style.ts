export const workspaceStyle = `
.tda-dependency-scope{display:flex;align-items:center;gap:12px;justify-content:space-between;flex-wrap:wrap;padding:16px 18px 0}
.tda-dependency-scope label{display:flex;gap:8px;align-items:center;min-width:0;max-width:100%;font-size:12px;color:var(--muted)}
.tda-dependency-scope select{max-width:100%;min-width:0;padding:8px;font:inherit;color:inherit;background:var(--paper);border:1px solid var(--edge);border-radius:8px}
.tda-dependency-scope>span{font-size:12px;color:var(--muted)}

.tda-app{--paper:var(--dsh-color-bg-primary,#fff);--edge:var(--dsh-color-border,#dee5eb);--muted:var(--dsh-color-text-secondary,#5c6d80);--accent:#1b665e;--soft:var(--dsh-color-bg-secondary,#f5f7f9);background:var(--soft)}
.tda-app .tda-header{padding:12px 18px 8px;border:none}
.tda-app .tda-brand-icon{background:#e3f3ed;color:var(--accent);border-radius:10px}
.tda-app .tda-brand-copy strong{font-size:17px}
.tda-app .tda-tabs{grid-template-columns:repeat(6,minmax(0,1fr));padding:0 12px}
.tda-app .tda-tab.active{color:var(--accent)}.tda-app .tda-tab.active:after{background:var(--accent)}
.tda-app .tda-tab.active .tda-tab-count{background:#e3f3ed;color:var(--accent)}
.tda-app .tda-action{background:var(--accent);font-size:13px;font-weight:600;padding:9px 14px;line-height:1.45;margin:0}
.tda-app .tda-action:hover{background:#124f47}
.tda-app .tda-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:14px 0}
.tda-controls button:not(.tda-action),.tda-preview{padding:8px 11px;background:var(--paper);color:inherit;border:1px solid var(--edge);border-radius:8px;cursor:pointer;font:inherit}
.tda-app .tda-controls button:hover:not(.tda-action),.tda-preview:hover{border-color:#288476}
.tda-start{margin:clamp(16px,7cqw,96px) auto 22px;padding:0 24px;display:grid;align-items:center;gap:34px;max-width:910px;grid-template-columns:1fr 1.15fr}
.tda-start-intro h2{font-size:clamp(19px,2.4cqw,27px);margin:0 0 12px;letter-spacing:-.4px}
.tda-start p,.tda-compose p,.tda-standard{line-height:1.8;color:var(--muted);margin:8px 0 16px}
.tda-start ol{padding:0;margin:24px 0;list-style:none}
.tda-start li{display:flex;gap:12px;align-items:center;padding:8px 0;font-size:14px}
.tda-start li span{border-radius:9px;background:#e5f4ee;color:#1c6960;font-size:12px;display:grid;place-items:center;width:32px;height:32px;font-weight:650}
.tda-compose-wrap{margin:24px auto;padding:0 16px;max-width:580px}
.tda-compose{padding:clamp(16px,3cqw,28px);border:1px solid var(--edge);border-radius:16px;background:var(--paper);box-shadow:0 8px 24px #27384608;min-width:0}
.tda-compose fieldset{min-width:0;border:none;margin:0;padding:0}
.tda-compose legend{padding:0;font-size:18px;font-weight:650}
.tda-compose label,.tda-fields label{display:grid;gap:6px;margin:14px 0 0;font-size:13px;font-weight:550}
.tda-compose input,.tda-compose select,.tda-fields input{width:100%;min-width:0;padding:10px 11px;border:1px solid var(--edge);background:var(--paper);color:inherit;border-radius:8px;font-size:14px;font-weight:400}
.tda-compose .tda-controls{margin:22px 0 0}.tda-compose input:focus,.tda-compose select:focus,.tda-fields input:focus{outline:2px solid #459a88;outline-offset:1px}
.tda-board{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;align-items:start}
.tda-lane-box{display:grid;min-width:0;gap:9px}
.tda-lane-cap{display:flex;align-items:center;gap:7px;padding:8px 3px}
.tda-lane-cap i{height:8px;width:8px;border-radius:50%}
.tda-lane-cap strong{font-size:14px}.tda-lane-cap span{color:var(--muted);font-variant-numeric:tabular-nums}
.tda-board .tda-task-card{padding:14px;border:1px solid var(--edge);background:var(--paper);border-radius:12px;box-shadow:0 2px 4px #243b5510;min-width:0}
.tda-board .tda-task-title{white-space:normal;overflow-wrap:anywhere;line-height:1.55}
.tda-board .tda-task-meta{flex-wrap:wrap;gap:7px;margin-top:12px}
.tda-board .tda-task-card:hover,.tda-board .tda-task-card.is-selected{border-color:#419382;box-shadow:0 0 0 2px #41938219}
.tda-quiet{color:var(--muted);border:1px dashed var(--edge);border-radius:12px;padding:20px 10px;text-align:center}
.tda-app .tda-detail h2{font-size:18px}.tda-app .tda-detail-section h3{font-size:14px}
.tda-work:has(.tda-inspector) .tda-board{grid-template-columns:repeat(2,minmax(0,1fr))}
.tda-app .tda-body{min-width:0}
@container (max-width:940px){.tda-board{grid-template-columns:repeat(2,minmax(0,1fr))}}
@container (max-width:710px){
  .tda-start{grid-template-columns:1fr;max-width:490px;gap:14px;padding:0 14px}
  .tda-start ol,.tda-start-intro p{display:none}
  .tda-start-intro{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px}
  .tda-start-intro h2{margin:0;font-size:17px}
  .tda-app .tda-tabs{display:flex;overflow-x:auto;scrollbar-width:thin}
  .tda-app .tda-tab{flex:1 0 64px}.tda-app .tda-tab-count{display:none}
  .tda-app .tda-inspector{max-height:52%}
}
@container (max-width:480px){
  .tda-app .tda-board,.tda-work:has(.tda-inspector) .tda-board{grid-template-columns:minmax(0,1fr)}
  .tda-app .tda-tab{flex-basis:48px}
  .tda-board .tda-task-card{padding:11px}
}
`
