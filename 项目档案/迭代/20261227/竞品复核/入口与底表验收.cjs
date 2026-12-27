const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');
const {chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const executablePath=path.join(process.env.LOCALAPPDATA,'ms-playwright/chromium-1248/chrome-win64/chrome.exe');
const basedir=path.resolve(process.argv[2]||'发布产物/releases/20261227T004220Z-d0b32d6d6253');
const out=path.resolve(process.argv[3]||'._pipeline/competitor_review/before');fs.mkdirSync(out,{recursive:true});
const url=(p,h='')=>pathToFileURL(path.join(basedir,p+'.html')).href+h;
(async()=>{
const b=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking','--disable-gpu']});
const checks=[],errors=[],network=[];
const verify=(label,ok,msg='')=>{checks.push([label,!!ok]);if(!ok)errors.push([label,msg])};
try{
 const c=await b.newContext({offline:true,viewport:{width:1420,height:970},timezoneId:'Asia/Shanghai',reducedMotion:'reduce',acceptDownloads:true});
 const p=await c.newPage();p.setDefaultTimeout(9500);
 p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url().slice(0,90))});
 const file=url('经营晨读');
 await p.goto(file);
 const links=await p.locator('a').evaluateAll(a=>a.map(m=>m.href));
 verify('晨读链接都指向同包文件',links.length>=20&&links.every(x=>x.startsWith('file:///')&&fs.existsSync(require('url').fileURLToPath(x))));
 for(const width of [1420,1024,768,390,320]){
  await p.setViewportSize({width,height:950});
  const info=await p.evaluate(()=>[document.documentElement.scrollWidth,document.body.scrollWidth,innerWidth]);
  verify('晨读宽度 '+width,info[0]<=width+1&&info[1]<=width+1,info);
  verify('竞品表格在容器内完整可读 '+width,await p.locator('.rvt').evaluate(x=>x.scrollWidth<=x.clientWidth+1));
  if([1420,390].includes(width))await p.screenshot({path:path.join(out,'晨读-'+width+'.png')});
  for(const k of ['GB','DE','FR','IT','ES','JP','US']){
    await p.locator('[data-choose="'+k+'"]').click();verify('晨读七站 '+width+' '+k,await p.locator('[data-choose="'+k+'"]').getAttribute('aria-pressed')==='true');
  }
  await p.evaluate(()=>window.scrollTo(0,0));
 }
 await p.setViewportSize({width:1420,height:950});
 const unique=Array.from(new Set(links.filter(h=>h.includes('dashboard/'))));
 for(const l of unique){
   const a=new URL(l);await p.goto(l);await p.waitForSelector('#daTalk');
   const key=a.hash.slice(6);
   const state=await p.evaluate(()=>[document.querySelector('#dns-workbench')?.dataset.tool,document.querySelector('#da-area-market')?.dataset.view,
   document.querySelector('.rv-body')?.dataset.brand,document.querySelector('.rv-body')?.dataset.compare,document.querySelector('.rv-item[open]')?.dataset.rvAsin,
   document.querySelector('#dns-dash')?.dataset.hrChannel,document.querySelector('#dns-dash')?.dataset.zlEntity,document.querySelector('#rv-sub')?.value||document.querySelector('#da-sub')?.value]);
   const target=({market:'market',rivals:'market',brand:'market',portfolio:'market',own:'market',opportunity:'market',staff:'reports',fx:'operations',people:'operations',orders:'operations',private:'forecast'})[key]||key;
   if(a.hash.includes('#work-')){
    verify('工具链接 '+key+' '+a.search,state[0]===target,state);
    if(key==='rivals'){
      verify('品牌参数 '+a.search,state[2]===a.searchParams.get('brand')?.toLowerCase()&&state[3]===(a.searchParams.get('compare')||'').toLowerCase()&&(state[4]||'')===(a.searchParams.get('asin')||''),state);
    }
    if(a.searchParams.has('category')&&key!=='own')verify('类目参数 '+a.search,state[7]===a.searchParams.get('category'),state);
   }
   if(a.hash.includes('jobs-zhaopin'))verify('平台链接 '+a.hash,state[5]==='zhaopin'&&(!a.hash.includes('affiliate')||state[6]==='affiliate'),state);
 }
 await p.goto(url('核对底表/打开底表索引'));
 const data=await p.locator('a[download]').evaluateAll(els=>els.map(e=>e.href));
 verify('15 张底表全部可用',data.length===15&&data.every(h=>fs.existsSync(require('url').fileURLToPath(h))));
 verify('核对底表顺序先展示竞品',decodeURIComponent(data[0]).includes('竞品品牌'));
 await p.screenshot({path:path.join(out,'底表索引.png')});
 verify('页面无外发请求',network.length===0,network.slice(0,4));
} catch(e){errors.push(e.message.slice(0,460))}
finally{await b.close();fs.writeFileSync(path.join(out,'入口与底表验收.json'),JSON.stringify({checks,errors,network},null,2));console.log('检查',checks.length,'错误',errors.length,errors.slice(0,7));if(errors.length)process.exitCode=1}
})()
