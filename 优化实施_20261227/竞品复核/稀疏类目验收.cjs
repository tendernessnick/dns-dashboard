const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');
const {chromium}=require(path.join(process.env.USERPROFILE,'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const executablePath=path.join(process.env.LOCALAPPDATA,'ms-playwright/chromium-1248/chrome-win64/chrome.exe');
const basedir=path.resolve(process.argv[2]||'发布产物/releases/20261227T004220Z-d0b32d6d6253');
const out=path.resolve(process.argv[3]||'._pipeline/competitor_review/before');fs.mkdirSync(out,{recursive:true});
const url=(p,h='')=>pathToFileURL(path.join(basedir,p+'.html')).href+h;
(async()=>{
 const b=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking','--disable-gpu']});
 const check=[],bad=[];
 function test(key,value){check.push([key,!!value]);if(!value)bad.push(key)}
 try {
  const ctx=await b.newContext({offline:true,viewport:{width:1350,height:910},reducedMotion:'reduce'});
  const p=await ctx.newPage();p.on('pageerror',e=>bad.push(e.message));p.setDefaultTimeout(9000);
  await p.goto(url('marketing','?site=ES&category=bank#work-rivals'));
  await p.locator('.rv-ranked').waitFor();
  const rank=await p.locator('.rv-ranked tbody tr').count();
  // 节点 5520542031 原报共 48 品牌，Sprockly、AOGbdvb、SZCYYLTE 为 0，未当成有效正值。
  test('只展示独立报告中的 45 个正值品牌',rank===45&&await p.locator('.rv-item').count()===0&&
    !(await p.locator('.rv-ranked tbody').innerText()).match(/Sprockly|AOGbdvb|SZCYYLTE/));
  test('不把金额填零',!(await p.locator('.rv-body').innerText()).includes('$0.00')&&!await p.locator('.rv-measure').count());
  await p.screenshot({path:path.join(out,'西班牙充电宝-独立榜单.png')});
  await p.locator('.rv-ranked input').fill('安克');const down=p.waitForEvent('download');
  await p.locator('.rv-ranked button').click();const d=await down, csv=fs.readFileSync(await d.path(),'utf8');await d.delete();
  test('仅导出匹配品牌的独立榜单',csv.includes('12049')&&csv.includes('category_report')&&csv.includes('Anker')&&!csv.includes('INIU')&&!csv.includes('销售额'));
  await p.locator('#daTalk').click();await p.locator('.da-talk textarea').fill('西班牙充电宝 Anker 的销量和销售额？');await p.locator('.da-talk textarea').press('Enter');
  const result=await p.locator('.da-reply').last().innerText();
  test('问答标明来源与缺额',result.includes('12,049')&&result.includes('没有品牌销售额')&&result.includes('独立榜单'));
  await p.keyboard.press('Escape');
  await p.locator('#rv-site').selectOption('FR');await p.locator('#rv-group').selectOption('hub');await p.locator('#rv-sub').selectOption('dock');
  test('少量商品与榜单各自显示',await p.locator('.rv-item').count()>0&&(await p.locator('.rv-independent').innerText()).includes('2,272'));
  await p.setViewportSize({width:340,height:795});await p.locator('#rv-site').selectOption('ES');await p.locator('#rv-group').selectOption('bank');
  test('窄屏独立表可用',await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 }catch(e){bad.push(e.message.slice(0,300))}finally{await b.close();fs.writeFileSync(path.join(out,'稀疏类目核对.json'),JSON.stringify({check,bad},null,2));console.log('检查',check.length,bad);if(bad.length)process.exitCode=1}
})();
