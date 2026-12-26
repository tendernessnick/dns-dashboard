// Wave 3 additions. The original 77 Wave 2 checks and thresholds remain intact.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');
async function stable(p){await p.evaluate(async()=>{await document.fonts.ready;const a=document.getAnimations().filter(x=>x.effect?.getComputedTiming().iterations!==Infinity);await Promise.all(a.map(x=>x.finished.catch(()=>{})));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});}
async function theme(p,skin){if(await p.locator('#dns-dash').getAttribute('data-theme')!==skin)await p.locator('#themeToggle').click();await p.waitForTimeout(250);await stable(p);}
async function contrast(p){return p.evaluate(()=>{
 const rgb=s=>{const m=(s||'').match(/[\d.]+/g);return m&&m.length>=3?[+m[0],+m[1],+m[2],m.length>3?+m[3]:1]:null;};
 const over=(a,b)=>a.slice(0,3).map((v,i)=>v*a[3]+b[i]*(1-a[3])).concat(1);
 const rgbaOver=(a,b)=>{const alpha=a[3]+b[3]*(1-a[3]);return a.slice(0,3).map((v,i)=>alpha?(v*a[3]+b[i]*b[3]*(1-a[3]))/alpha:0).concat(alpha);};
 const lum=c=>c.slice(0,3).map(v=>(v/=255)<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
 const rows=[];for(const n of document.querySelectorAll('#dns-dash *')){
  if(![...n.childNodes].some(x=>x.nodeType===3&&x.textContent.trim())||!n.getClientRects().length)continue;
  const s=getComputedStyle(n),r=n.getBoundingClientRect();if(!r.width||!r.height||s.visibility==='hidden'||s.display==='none')continue;
  let opacity=1,bg=[255,255,255,1],layers=[];for(let x=n;x;x=x.parentElement){const cs=getComputedStyle(x);opacity*=Number(cs.opacity);const c=rgb(cs.backgroundColor);if(c)layers.push(c);}if(opacity===0)continue;
  for(const c of layers.reverse())bg=over(c,bg);
  const svg=n.namespaceURI==='http://www.w3.org/2000/svg';let backgroundSource='CSS ancestor composite',svgPaint=null;
  // SVG badges paint a sibling rect behind the text, not a CSS background.
  // Measure that actual paint; treating transparent SVG as white is incorrect.
  if(svg&&n.classList.contains('chiptext')){const rect=n.parentElement.querySelector('rect.chiprect');if(rect){const fill=getComputedStyle(rect).fill;if(/^rgba?\(/.test(fill)){const paint=rgb(fill);if(paint){svgPaint=paint;bg=over(paint,bg);backgroundSource='SVG sibling rect fill '+fill;}}else if(fill.startsWith('url(')){const id=fill.match(/#([^"\)]+)/)?.[1],pattern=id&&n.ownerSVGElement.querySelector('[id="'+id+'"]');const paint=pattern&&pattern.querySelector('rect');if(paint){const c=rgb(getComputedStyle(paint).fill);if(c){svgPaint=c;bg=over(c,bg);backgroundSource='SVG pattern base rect '+getComputedStyle(paint).fill;}}}}}
  let fg=rgb(svg?s.fill:s.color);if(!fg)continue;
  if(svg)fg[3]*=Number(s.fillOpacity||1);
  if(opacity<1){let f=svgPaint?rgbaOver(fg,svgPaint):fg.slice(),g=svgPaint?svgPaint.slice():[0,0,0,0];for(let x=n;x;x=x.parentElement){const cs=getComputedStyle(x),surface=rgb(cs.backgroundColor)||[0,0,0,0],o=Number(cs.opacity);f=rgbaOver(f,surface);g=rgbaOver(g,surface);f[3]*=o;g[3]*=o;}fg=rgbaOver(f,[255,255,255,1]);bg=rgbaOver(g,[255,255,255,1]);backgroundSource+='; nested group opacity composited';}else fg=over(fg,bg);
  const a=lum(fg),b=lum(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05),size=parseFloat(s.fontSize),required=size>=24||size>=18.66&&+s.fontWeight>=700?3:4.5;
  rows.push({text:n.textContent.trim().slice(0,110),tag:n.tagName,class:String(n.className?.baseVal??n.className),group:n.closest('#deptLens')?'deptLens':n.closest('.focus-grid')?'focus':n.closest('.peer-matrix-card')?'peer':n.closest('.fx-cost-panel')?'fx':n.closest('.sla-health-matrix,.sla-table')?'sla':n.closest('.studio-briefing')?'briefing':'other',foreground:svg?s.fill:s.color,effectiveForeground:fg,opacity,inactiveControl:!!n.closest(':disabled'),background:bg,backgroundSource,ratio,required});
 }return rows;
});}
module.exports=async({context,board,output,views,check})=>{
 const p=await context.newPage();p.setDefaultTimeout(12000);
 const load=async view=>{await p.emulateMedia({media:'screen'});await p.goto(pathToFileURL(path.join(board,view.文件)).href);await p.waitForFunction(()=>window.__provOK===true&&window.DNSStudio&&window.DNSAnalytics);await stable(p);};
 try{
  for(const id of ['strategy','product']){
   await p.setViewportSize({width:1440,height:1000});await load(views.find(v=>v.ID===id));
   await check('w3-cost-blocked-'+id,async()=>{const r=await p.evaluate(()=>({metric:DDATA._analytics.metrics['MOVE.P36.close'],cost:DNSStudio.computeCostLens()}));assert.equal(r.metric.value,null);assert.equal(r.metric.quality_flag,'blocked');assert.deepEqual(r.cost.map(x=>x.pid),['P26','P21']);await p.evaluate(()=>DNSStudio.setMode('briefing'));await stable(p);assert.match(await p.locator('.br-cost-blocked-note').innerText(),/P36.*超期/);assert.equal(await p.locator('.br-cost-cell').count(),2);await p.screenshot({path:path.join(output,'w3-cost-'+id+'.png')});return r;});
   await check('w3-cover-blocked-'+id,async()=>{await p.evaluate(()=>DNSStudio.openPresent());const dialog=p.locator('.present-dialog');assert.ok(await dialog.isVisible());const labels=await dialog.locator('.pr-kpi-lbl').allTextContents();assert.equal(labels.length,2);assert.ok(labels.every(x=>!x.includes('布伦特')&&!x.includes('P36')));assert.ok(!/87\.47|原油报价回落/.test(await dialog.innerText()));await p.screenshot({path:path.join(output,'w3-cover-'+id+'.png')});await dialog.locator('[data-pr-close]').click();return labels;});
  }
  for(const skin of ['light','dark'])for(const width of [320,390,768,1440])for(const view of views){
   await p.setViewportSize({width,height:1000});await load(view);await theme(p,skin);
   await check('w3-nav-'+skin+'-'+width+'-'+view.ID,async()=>{const r=await p.locator('.department-link').evaluateAll(nodes=>nodes.map(n=>{const a=n.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(n);const t=range.getBoundingClientRect();return{label:n.textContent.trim(),box:{x:a.x,y:a.y,right:a.right,bottom:a.bottom,width:a.width,height:a.height},text:{x:t.x,y:t.y,right:t.right,bottom:t.bottom}};}));assert.equal(r.length,5);for(const n of r){assert.ok(n.text.x>=n.box.x-1&&n.text.right<=n.box.right+1&&n.text.y>=n.box.y-1&&n.text.bottom<=n.box.bottom+1,JSON.stringify(n));if(width===320)assert.ok(n.box.height>=44,JSON.stringify(n));}for(let i=0;i<r.length;i++)for(let j=i+1;j<r.length;j++){const a=r[i].text,b=r[j].text;assert.ok(Math.min(a.right,b.right)<=Math.max(a.x,b.x)||Math.min(a.bottom,b.bottom)<=Math.max(a.y,b.y),'overlapping navigation text');}assert.ok(await p.evaluate(w=>document.documentElement.scrollWidth<=w+1,width));if(width===320)await p.screenshot({path:path.join(output,'w3-nav-'+skin+'-'+view.ID+'.png')});return r;});
  }
  const summaries=[];
  for(const skin of ['light','dark'])for(const view of views){
   await p.setViewportSize({width:1440,height:1000});await load(view);await theme(p,skin);await p.evaluate(()=>DNSStudio.setMode('full'));await p.emulateMedia({media:'print'});await p.waitForTimeout(250);await stable(p);
   await check('w3-print-full-'+skin+'-'+view.ID,async()=>{const rows=await contrast(p);assert.ok(rows.length>100);fs.writeFileSync(path.join(output,'w3-contrast-'+skin+'-'+view.ID+'.json'),JSON.stringify(rows,null,2));const bad=rows.filter(x=>x.ratio<x.required);const detail={skin,page:view.ID,n:rows.length,min:Math.min(...rows.map(x=>x.ratio)),failed:bad.length,groups:Object.fromEntries([...new Set(rows.map(x=>x.group))].map(k=>[k,rows.filter(x=>x.group===k).length]))};summaries.push(detail);await p.screenshot({path:path.join(output,'w3-print-'+skin+'-'+view.ID+'.png')});await p.pdf({path:path.join(output,'w3-print-'+skin+'-'+view.ID+'.pdf'),format:'A4',printBackground:true});assert.deepEqual(bad,[],JSON.stringify(detail)+' first='+JSON.stringify(bad.slice(0,5)));return detail;});
  }
  fs.writeFileSync(path.join(output,'w3-print-summary.json'),JSON.stringify(summaries,null,2));
 }finally{await p.close();}
};
