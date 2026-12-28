'use strict';
/* 可在维护电脑离线重跑。对照页与真实发布目录核对，不向外取数。 */
const {chromium,executablePath}=require('./浏览器环境.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL,fileURLToPath}=require('node:url');
const root=path.resolve(__dirname,'..'),dest=path.resolve(process.argv[2]||'._pipeline/qa/history');
const book=pathToFileURL(path.join(root,'本地交付/历史回看.html')).href;
fs.mkdirSync(dest,{recursive:true});
(async()=>{
 const b=await chromium.launch({headless:true,executablePath});
 const ctx=await b.newContext({offline:true,reducedMotion:'reduce',viewport:{width:1440,height:960},locale:'zh-CN',timezoneId:'Asia/Shanghai'});
 const p=await ctx.newPage(),audit={errors:[],connections:[]};p.setDefaultTimeout(10500);
 p.on('pageerror',e=>audit.errors.push(e.message));
 await ctx.route(/^https?:/,r=>{audit.connections.push(new URL(r.request().url()).hostname);return r.abort()});
 try{
  await p.goto(book);await p.locator('#metric option').first().waitFor({state:'attached'});
  const state=await p.evaluate(()=>JSON.parse(document.getElementById('records').textContent));
  audit.versions=state.versions.length;audit.distinctMetrics=Object.keys(state.labels).length;
  audit.last=state.versions[0].build_id;
  audit.modules=Object.keys(state.cards).length;
  audit.appearances=Object.values(state.modules).flatMap(m=>Object.values(m).map(v=>v[0].length)).reduce((x,y)=>x+y,0);
  const saved=async name=>p.screenshot({path:path.join(dest,name+'.png'),animations:'disabled'});
  const links=await p.locator('a').evaluateAll(a=>a.map(e=>e.href));audit.links=links.length;assert(links.every(l=>fs.existsSync(fileURLToPath(l))));
  for(const version of state.versions){
    const directory=path.join(root,'发布产物/releases',version.build_id),manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json'),'utf8'));
    assert.equal(manifest.build_id,version.build_id);
    assert.equal(manifest.counts.loaded_csv_series_count,version.series);
    assert.equal(version.modules,Object.keys(state.modules[version.build_id]).length);
    const paths=new Set(Object.values(state.modules[version.build_id]).flatMap(m=>m[0]));
    for(const page of paths)assert.ok(fs.existsSync(path.join(directory,page+'.html')));
  }
  const result=await p.evaluate(()=>{
    const $=id=>document.getElementById(id),defects=[];
    let metrics=0,modules=0,markets=0,missing=0;
    const pick=(name,value)=>{$(name).value=value;$(name).dispatchEvent(new Event('change',{bubbles:true}))};
    const D=JSON.parse($('records').textContent),fault=/undefined|NaN|\[object Object\]/;
    for(const version of [...$('new').options]){
      const tag=version.value;pick('new',tag);
      for(const option of [...$('metric').options]){
        const pid=option.value;
        // 每个指标都经过实际换页事件；日期列表在选取具体日期时另验。
        pick('metric',pid);
        const block=$('pair').lastElementChild;
        if(!block.querySelector('strong')||fault.test(block.textContent))defects.push([tag,pid]);
        if(!D.metrics[tag]?.[pid]){missing++;if(!block.textContent.includes('本版无此序列'))defects.push([tag,pid,'未留空'])}
        metrics++;
      }
    }
    pick('mode','module');
    for(const version of [...$('new').options]){
      const tag=version.value;pick('new',tag);
      for(const item of [...$('mid').options]){
        const id=item.value;pick('mid',id);
        const m=D.modules[tag]?.[id],block=$('pair').lastElementChild;
        if(m){
          const a=Array.from(block.querySelectorAll('a[href*="releases/"]'));
          if(!block.innerText.includes(id)||a.length!==m[0].length||a.some(n=>!n.href.includes(tag)))defects.push([tag,id,'部门链接']);
        }else if(!block.textContent.includes('该版没有此模块'))defects.push([tag,id,'缺卡']);
        modules++;
      }
    }
    pick('mode','market');
    for(const v of D.versions){
      pick('new',v.build_id);
      const market=D.market[D.topics[v.build_id]];
      if(!market){
        if(!$('pair').lastElementChild.innerText.includes('没有这组'))defects.push([v.build_id,'旧版借用资料']);continue;
      }
      for(const [id,z] of Object.entries(market.groups)){
        const [site,group]=id.split('/');pick('site',site);pick('category',group);
        const block=$('pair').lastElementChild;
        if(!block.innerText.includes(z.units.toLocaleString('zh-CN')+' 件')||!block.innerText.includes(z.n+' 款')||fault.test(block.textContent))defects.push([v.build_id,id,'五类对照']);
        markets++;
      }
    }
    return {metrics,modules,markets,missing,defects}
  });
  audit.coverage=result;assert.deepEqual(result.defects,[]);
  await p.goto(book+'#P22');await p.reload();
  const opt=p.locator('#when option');assert.ok(await opt.count()>1);
  const when=await opt.nth(1).getAttribute('value');await p.locator('#when').selectOption(when);
  assert.ok((await p.locator('#pair').innerText()).includes(when));audit.observation=when;
  await saved('历史指标');
  await p.locator('#metric').selectOption('P66');assert.match(await p.locator('#pair').innerText(),/快照/);
  await p.locator('#mode').selectOption('module');await p.locator('#lookup').fill('P22');
  assert(await p.locator('#mid option[value=M018]').count()===1);await p.locator('#mid').selectOption('M018');
  await p.locator('#pair>div:last-child a[href="#P22"]').click();assert.equal(await p.locator('#metric').inputValue(),'P22');
  await p.locator('#mode').selectOption('module');await p.locator('#lookup').fill('海空运');await p.locator('#mid').selectOption('M131');
  await saved('历史模块');
  const href=await p.locator('#pair>div:last-child a').first().getAttribute('href');
  assert.match(href,/marketing\.html#module-M131/);
  const jump=await ctx.newPage();await jump.goto(new URL(href,book).href);
  await jump.locator('[data-module-number="M131"].workspace-highlight').waitFor();await jump.close();
  await p.locator('#mode').selectOption('market');await p.locator('#site').selectOption('US');await p.locator('#category').selectOption('hub');
  const latest=p.locator('#pair>div:last-child');await latest.locator('summary').filter({hasText:'二次核对'}).click();
  assert.ok((await latest.innerText()).includes('来源'));await saved('五类回看');
  for(const w of [375,320,800]){
    await p.setViewportSize({width:w,height:800});
    for(const value of ['series','module','market']){
      await p.locator('#mode').selectOption(value);
      assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),w+' '+value+' 页面越界');
    }
    if(w===375)await saved('手机回看');
  }
  assert.deepEqual(audit.errors,[]);assert.deepEqual(audit.connections,[]);audit.passed=true;
  console.log('历史回看通过',JSON.stringify(audit));
 }finally{fs.writeFileSync(path.join(dest,'历史验收.json'),JSON.stringify(audit,null,2));await b.close()}
})().catch(e=>{console.error(e.stack?.slice(0,700));process.exitCode=1});

