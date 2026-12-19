export const deskStyle = `
.tda-priorities{margin:14px 0 16px;border:1px solid var(--edge);border-radius:15px;overflow:hidden;background:var(--paper);overflow-wrap:anywhere}
.tda-pulse{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));padding:8px;gap:4px}
.tda-pulse button{min-width:0;color:inherit;display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:3px 9px;font:inherit;font-size:12px;cursor:pointer;background:none;padding:8px 2px;border:1px solid transparent;border-radius:10px}
.tda-pulse button:hover{background:var(--soft)}.tda-pulse button[aria-pressed=true]{border-color:#2b9989;background:var(--soft)}
.tda-pulse strong{font:650 22px/1.2 system-ui;font-variant-numeric:tabular-nums}
.tda-priority,.tda-scope-line{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:16px 18px}
.tda-priority{background:linear-gradient(105deg,#123e3a,#186159);color:white}
.tda-priority>div{flex:1 1 200px;min-width:0}
.tda-priority strong{font-size:17px;line-height:1.45;display:block;margin:4px 0}
.tda-desk .tda-priority small,.tda-desk .tda-priority span{display:block;color:#cee9e3;font-size:12px;line-height:1.55;margin:0}
.tda-priority button,.tda-scope-line button{border:0;cursor:pointer;border-radius:8px;background:#effff9;color:#114d42;padding:9px 13px;font:600 13px/1.4 system-ui}
.tda-priority button:hover{background:#c4f5e6}
.tda-scope-line{padding:6px 12px;font-size:12px}.tda-scope-line button{font-size:12px;background:var(--soft);color:inherit}
.tda-priorities>p{padding:10px 16px;margin:0;border-top:1px solid var(--edge);font-size:13px}
.tda-desk>.tda-recent{margin:0 0 16px}
@container(max-width:520px){.tda-pulse button{flex-direction:column}.tda-pulse strong{font-size:19px}.tda-priority{padding:12px}.tda-priority strong{font-size:15px}.tda-priority button{flex-grow:1}}
.tda-sim{background:var(--soft);padding:10px 12px;border-radius:10px;margin:12px 0;overflow-wrap:anywhere}
.tda-sim-title{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;font:inherit;color:inherit;cursor:pointer;background:none;border:0;padding:3px 0;width:100%}
.tda-sim-title b{color:#238b7b}.tda-sim label{display:flex;gap:8px;align-items:start;padding:7px 0;border-bottom:1px solid var(--edge);cursor:pointer}
.tda-sim input{accent-color:#17695b}.tda-sim small{display:block;font-size:12px;margin:0}
.tda-sim [aria-live]{padding:12px 0}.tda-sim-impact{border-left:3px solid #239780;margin:10px 0 0;padding:6px 9px;background:var(--paper)}
.tda-connect{margin:10px 0;border:1px solid var(--edge);border-radius:10px;padding:12px;background:var(--paper);overflow-wrap:anywhere}
.tda-connect summary{cursor:pointer;font-weight:600}.tda-connect code{user-select:text;display:block;margin:8px 0}
.tda-connect p,.tda-connect small{color:var(--muted);line-height:1.6}
.tda-connect select,.tda-desk-search>*{padding:9px;min-width:0;max-width:100%;font:inherit;background:var(--paper);color:inherit;border:1px solid var(--edge);border-radius:8px}
.tda-desk .tda-home-line h3{margin:0}.tda-desk .tda-home-line small{margin:0;font-size:12px}
.tda-desk-grid{display:grid;grid-template-columns:minmax(212px,32%) minmax(0,1fr);gap:16px;align-items:start}
.tda-desk-grid section{border-radius:16px;border:1px solid var(--edge);background:var(--paper);padding:18px;min-width:0}


.tda-objective,.tda-next{font:inherit;color:inherit;text-align:left;width:100%;background:transparent;border:none;border-bottom:1px solid var(--edge);display:grid;align-items:center;gap:12px;padding:15px 0;cursor:pointer;overflow-wrap:anywhere}
.tda-objective{grid-template-columns:52px minmax(0,1fr);margin-bottom:6px}
.tda-next{grid-template-columns:56px minmax(0,1fr) 30px}.tda-next span{border-left:3px solid;padding-left:8px;font-weight:500;font-size:12px}
.tda-next b{font-size:12px;font-weight:500;color:var(--muted)}.tda-next:hover,.tda-objective:hover{background:var(--soft)}
.tda-next strong,.tda-objective strong{font-size:14px}.tda-desk-grid button small{display:block;font-size:12px;margin:3px 0}
.tda-segments{display:flex;gap:2px;height:5px;border-radius:6px;overflow:hidden;margin-top:8px}
.tda-desk-search{display:grid;grid-template-columns:minmax(0,1fr) minmax(105px,32%);gap:8px}
.tda-stages{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0 20px}
.tda-stages button{display:flex;align-items:center;gap:5px;background:var(--paper);color:inherit;border:1px solid var(--edge);border-radius:20px;padding:6px 9px;cursor:pointer;font:inherit;font-size:12px}
.tda-stages button[aria-pressed=true]{background:#17695b;color:white;border-color:#17695b}
.tda-stages i{width:7px;height:7px;border-radius:50%}
@container(max-width:720px){
.tda-desk-grid{grid-template-columns:minmax(0,1fr);gap:12px}.tda-desk-grid section{padding:13px}
.tda-queue{grid-row:1}.tda-desk-search{display:flex;flex-wrap:wrap}.tda-desk-search>*{flex:1 1 125px}.tda-desk-search input{flex-basis:174px}.tda-objective{padding:9px 0;gap:10px}

.tda-next{gap:5px}.tda-stages{margin-bottom:12px}.tda-stages button{padding:5px 8px}
}
`
