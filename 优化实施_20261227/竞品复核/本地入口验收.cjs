const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');
const {chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const executablePath=path.join(process.env.LOCALAPPDATA,'ms-playwright/chromium-1248/chrome-win64/chrome.exe');
const basedir=path.resolve(process.argv[2]||'发布产物/releases/20261227T004220Z-d0b32d6d6253');
const out=path.resolve(process.argv[3]||'._pipeline/competitor_review/before');fs.mkdirSync(out,{recursive:true});
const url=(p,h='')=>pathToFileURL(path.join(basedir,p+'.html')).href+h;
(async()=>{
const b=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking','--disable-gpu']});
const checks=[],issues=[];
const test=(name,ok,info='')=>{checks.push([name,!!ok,info]);if(!ok)issues.push(name)};
try{
 const ctx=await b.newContext({offline:true,viewport:{width:1440,height:1000},timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>issues.push(e.message));
 await p.goto(url('index'));
 await p.locator('#rv-vs').waitFor();
 test('默认入口双品牌',await p.locator('#rv-vs').inputValue()==='ugreen'&&await p.locator('.rv-title h3').innerText()==='Anker 与 UGREEN');
 test('已切换到核验版本',p.url().includes(process.argv[4]));
 await p.goto(url('index','?department=marketing&site=US&category=hdmi&brand=UGREEN#work-rivals'));
 await p.locator('#rv-sub').waitFor();test('参数经入口完整保留',await p.locator('#rv-sub').inputValue()==='hdmi'&&await p.locator('.rv-body').getAttribute('data-brand')==='ugreen');
 await p.goto(url('index','?department=marketing'));
 await p.locator('#rv-find').waitFor();await p.locator('#rv-find').fill('B0DXJQT19B');
 test('ASIN 真正展开',await p.locator('.rv-item[open]').count()===1);
 await p.locator('.da-close').click();
 await p.locator('#moduleSearch').fill('B0BR3M8XHK');await p.locator('#moduleSearch').press('Enter');
 test('全页检索可直达商品',await p.locator('[data-rv-asin="B0BR3M8XHK"][open]').isVisible());
 await p.locator('.da-close').click();await p.locator('#dnav .dept-entry').click();
 test('目录恢复部门工具',await p.locator('.rv-body').isVisible());
 await p.locator('#rv-find').fill('Anker');await p.locator('.rv-motion>summary').click();
 await p.locator('.rv-motion').evaluate(el=>el.scrollIntoView({block:'center'}));
 await p.waitForTimeout(320);await p.screenshot({path:path.join(out,'同款对照.png')});
 await p.emulateMedia({media:'print'});test('打印有主数值',await p.locator('.rv-detail').isVisible()&&await p.locator('.rv-item').first().isVisible());
 await p.emulateMedia({media:'screen'});await p.locator('[data-dashboard-page="design"]').click();
 await p.locator('.dept-design').waitFor();await p.locator('.dept-design button').first().click();
 const state=await p.locator('[data-prd-focus^="tab:"]').evaluateAll(xs=>xs.map(x=>[x.innerText,x.getAttribute('aria-selected'),x.getAttribute('aria-pressed'),x.className]));
 test('设计页双款对比已选中',state.length>=2&&state[1].slice(1).some(v=>v==='true'||/active|selected|current/.test(v)),state);
 await p.locator('[data-dashboard-page="hr"]').click();await p.locator('#hr-talent').waitFor();
 test('人力原始画像独立',await p.locator('#hr-explorer').count()===1&&!await p.locator('.rv-grid').count());
} catch(e){issues.push(e.message.slice(0,300))}
finally{await b.close();fs.writeFileSync(path.join(out,'正式入口实测.json'),JSON.stringify({checks,issues},null,2));console.log('检查',checks.length,issues);if(issues.length)process.exitCode=1}
})()
