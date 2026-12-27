const fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');
const {chromium,executablePath}=require('../浏览器环境.cjs');
const root=path.resolve(__dirname,'../..');
const basedir=path.resolve(process.argv[2]||process.env.DNS_BOARD_DIR||path.join(root,'看板'));
const out=path.resolve(process.argv[3]||path.join(root,'._pipeline/qa',path.basename(basedir),'五部门验收'));fs.mkdirSync(out,{recursive:true});
const url=(p,h='')=>pathToFileURL(path.join(basedir,p+'.html')).href+h;
const checks=[],issues=[],exceptions=[],network=[];
const verify=(name,condition,note='')=>{
 const record={name,pass:!!condition};if(note)record.detail=note;
 checks.push(record);if(!condition){issues.push(record);console.error('未通过',name,note)}
};
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const saved=(name,x)=>fs.writeFileSync(path.join(out,name+'.json'),JSON.stringify(x,null,2));
const shot=(p,name)=>p.screenshot({path:path.join(out,name+'.png')});
const get=(f,key)=>f.locator(key);
const click=async(f,s)=>{
 const target=f.locator(s).first();
 // 工作台切换会在下一帧调整焦点。等待两帧再把简报按钮移到视口中间，保留真实命中检查。
 if(s.startsWith('[data-set-mode=')){
   await f.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok))));
   await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 }
 await target.click({timeout:10000});
};
const top=async(f,s)=>{await f.locator(s).first().evaluate(e=>e.scrollIntoView({block:'start',behavior:'instant'}));await wait(90)};
const body=async(f,s)=>f.locator(s).first().innerText();
const item=(f,id)=>f.locator('[data-rv-asin="'+id+'"]');
async function tool(f,key){
 const t=f.locator('[data-da-tool="'+key+'"]');
 if(await t.getAttribute('aria-expanded')==='true')return;
 if(!await t.isVisible()){
  if(key==='ledger')await tool(f,'forecast');
  else if(!await f.locator('.da-more').getAttribute('open'))await f.locator('.da-more>summary').click();
 }
 await t.click();await wait(120);
}
async function main(){
 const b=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking','--disable-gpu']});
 try{
 for(const single of [false,true]){
 const tag=single?'单文件':'分页面',ctx=await b.newContext({viewport:{width:1440,height:970},reducedMotion:'reduce',timezoneId:'Asia/Shanghai',offline:true,acceptDownloads:true});
 await ctx.route('**/*',r=>{if(/^https?:/.test(r.request().url())){network.push(r.request().url().slice(0,130));return r.abort()}return r.continue()});
 const p=await ctx.newPage();p.setDefaultTimeout(5500);
 p.on('pageerror',e=>exceptions.push([tag,e.message.slice(0,220)]));p.on('console',m=>{if(m.type()==='error')exceptions.push([tag,m.text().slice(0,175)])});
 const step=async(name,fn)=>{try{await fn()}catch(e){verify(tag+' · '+name,false,String(e.message).slice(0,450))}};
 let f;
 async function load(n,h=''){
   await p.goto(single?url('数据看板-单文件版','#page='+(n==='index'?'strategy':n)):url(n,h),{waitUntil:'load',timeout:25000});
   if(single){
     const pid=n==='index'?'strategy':n;
     await p.waitForFunction(id=>{
       const doc=document.querySelector('iframe')?.contentWindow;
       return doc?.PAGE_INFO?.id===id&&doc.document.readyState==='complete'&&
         doc.document.querySelector('#dns-workbench[data-ready="1"]');
     },pid,{timeout:20000});
     f=p.frames().find(x=>x.parentFrame()===p.mainFrame());
   }else f=p;
   await f.waitForSelector('#daTalk');await wait(160);
   verify(tag+' · '+n+' 部门准确',await f.evaluate(()=>PAGE_INFO.id)===(n==='index'?'strategy':n));
   verify(tag+' · '+n+' 部门有独立工作台',await f.locator('#dns-workbench[data-ready="1"]').count()===1);
   const audits=await f.evaluate(()=>{
    const numbers=Array.from(document.querySelectorAll('.d-main [data-module-number]'),e=>e.dataset.moduleNumber);
    return {same:numbers.length===new Set(numbers).size,n:numbers.length,road:document.querySelectorAll('.roadmap-overview-panel').length,
      jobs:!!JSON.parse(document.querySelector('#da-data').textContent).jobs,rt:!!document.querySelector('#hr-talent-data'),
      one:document.querySelectorAll('.dept-digest').length,visible:document.documentElement.scrollWidth<=innerWidth+2};
   });
   verify(tag+' · '+n+' 模块无重复且保留原模块',audits.same&&audits.n===({index:112,marketing:53,product:31,design:16,hr:12}[n]),audits);
   verify(tag+' · '+n+' 招聘原始数据仅限人力',audits.jobs===(n==='hr')&&audits.rt===(n==='hr'));
   verify(tag+' · '+n+' 导读合并、无横向溢出',audits.one===1&&audits.road===0&&audits.visible);
 }
 await step('战略双品牌',async()=>{
  await load('index');await shot(p,tag+'-战略');
  const v=await body(f,'.rv-detail');
  verify(tag+' · 同类双品牌独立销量及金额',v.includes('68,346')&&v.includes('26,540')&&v.includes('3,686,560.40')&&v.includes('1,176,636.47')&&v.includes('41,806')&&v.includes('22 / 23'));
  verify(tag+' · 商品看板两张旧预留已接实值',await f.locator('.da-replaced .da-inline').count()===2);
  await click(f,'[data-module-number="M044"] .da-inline button');await wait(80);
  verify(tag+' · NOVOO 与同细类核对',await get(f,'#rv-vs').inputValue()==='novoo'&&(await body(f,'.rv-detail')).includes('520'));
  await click(f,'[data-module-number="M043"] .da-inline tbody tr:nth-child(2) button');
  verify(tag+' · 底部速查回到指定细类',await get(f,'#rv-sub').inputValue()==='bank');
  await click(f,'[data-set-mode="briefing"]');
  verify(tag+' · 简报不混入完整销售区',await get(f,'.studio-briefing').isVisible()&&!await get(f,'#dns-workbench').isVisible());
  await click(f,'[data-set-mode="full"]');
  verify(tag+' · 回到原筛选',await get(f,'#rv-sub').isVisible()&&await get(f,'#rv-sub').inputValue()==='bank');
 });
 await step('市场量价及导出',async()=>{
  await load('marketing');if(!single)await shot(p,'市场首屏');
  verify(tag+' · 走量款和销售额冠军分列',(await body(f,'.rv-observation')).includes('18,417')&&(await body(f,'.rv-observation')).includes('507,317.72'));
  await click(f,'.rv-motion>summary');
  const same=await body(f,'.rv-motion');
  verify(tag+' · 同款量额各自配对',same.includes('47,634')&&same.includes('65,740')&&same.includes('3,160,306.24')&&same.includes('12 款')&&same.includes('14 款'));
  await click(f,'.rv-motion>summary');
  await click(f,'[data-rv-asin="B0DXJQT19B"]>summary');
  let text=await item(f,'B0DXJQT19B').innerText();
  verify(tag+' · 逐款两次原值',text.includes('11,049')&&text.includes('478,657.83')&&text.includes('242,967.51')&&text.includes('2026-11-18'));
  await top(f,'.rv-detail');if(!single)await shot(p,'商品原始依据');
  await click(f,'[data-rv-rank="money"]');
  verify(tag+' · 按销售额重排商品',await f.locator('.rv-item').first().getAttribute('data-rv-asin')==='B0FCLC1RMM');
  await click(f,'[data-rv-rank="qty"]');
  await click(f,'[data-rival="ugreen"]');
  verify(tag+' · 切品牌不串数',(await body(f,'.rv-detail')).includes('26,540')&&!(await body(f,'.rv-detail')).includes('68,346'));
  const down=p.waitForEvent('download');await click(f,'#rv-export');const file=await down;
  const buff=fs.readFileSync(await file.path(),'utf8'),lines=buff.trim().split(/\r?\n/);
  verify(tag+' · CSV 导出全品牌非当前页',lines.length===27&&lines[1].includes('B0BR3M8XHK')&&lines[1].includes('187541.28')&&lines.slice(1).every(r=>r.includes('"UGREEN"')),lines.length);
  await file.delete();
  await get(f,'#rv-vs').selectOption('anker');
  verify(tag+' · 双品牌明细共 49 款',(await body(f,'.rv-actions')).includes('49'));
  await click(f,'[aria-label="商品下一页"]');
  verify(tag+' · 商品翻页',(await body(f,'.rv-detail .rv-pager')).includes('2 / 9'));
  await get(f,'#rv-vs').selectOption('');
  await get(f,'#rv-filter').selectOption('match');
  verify(tag+' · 同款筛选按品牌独立生效',(await body(f,'.rv-actions')).includes('21'));
  await get(f,'#rv-sort').selectOption('change');
  verify(tag+' · 同款变化可核',await f.locator('.rv-delta').count()>0);
  await f.locator('#rv-find').fill('B0DXJQT19B');
  verify(tag+' · 精确 ASIN 直达商品',await item(f,'B0DXJQT19B').getAttribute('open')!==null);
  await get(f,'#rv-find').fill('绿联');await get(f,'#rv-sort').selectOption('qty');
  verify(tag+' · 中文品牌检索',await get(f,'.rv-body').getAttribute('data-brand')==='ugreen');
  await click(f,'.rv-profile>summary');
  await f.locator('.rv-profile button').filter({hasText:'HDMI 视频线'}).click();
  verify(tag+' · 同品牌换细类与旧批标注',await get(f,'#rv-sub').inputValue()==='hdmi'&&(await body(f,'.rv-meta')).includes('2026-11-18')&&(await body(f,'.rv-detail')).includes('17,759'));
  await get(f,'#rv-find').fill('无此样品XYZ000');verify(tag+' · 空结果不复用上一品牌',await f.locator('.rv-item').count()===0&&await get(f,'.rv-empty').isVisible());
  await get(f,'#rv-find').fill('');await get(f,'#rv-site').selectOption('JP');
  verify(tag+' · 跨站切换缺细类有提示',(await body(f,'.rv-shell')).includes('没有原细类'));
  await get(f,'#rv-group').selectOption('bank');await get(f,'#rv-find').fill('Anker');
  verify(tag+' · 日本站异常额隔离、不标美元',(await body(f,'.rv-meta')).includes('币种待核')&&!(await body(f,'.rv-detail')).includes('$')&&(await body(f,'.rv-tname')).includes('3 / 11'));
  await get(f,'#rv-site').selectOption('ES');
  verify(tag+' · 缺量保留空状态',await f.locator('.rv-detail').count()===0&&await get(f,'.rv-empty').isVisible());
  verify(tag+' · 空样本独立报告不补金额',(await body(f,'.rv-empty')).includes('13,818')&&(await body(f,'.rv-empty')).includes('不能用于补齐'));
  await f.locator('.rv-ranked input').fill('安克');
  verify(tag+' · 独立报告可按品牌查找',await f.locator('.rv-ranked tbody tr').count()===1&&(await body(f,'.rv-ranked')).includes('12,049'));
  await get(f,'#rv-site').selectOption('DE');
  verify(tag+' · 德国扩展池独立币种',(await body(f,'.rv-body')).includes('EUR'));
  await click(f,'[data-market-view="brand"]');
  verify(tag+' · 榜单和商品分母分开',(await body(f,'#da-area-market')).includes('前 100'));
  await click(f,'.rv-rank-report>summary');
  verify(tag+' · 完整榜单品牌可查',await f.locator('.rv-ranked tbody tr').count()>5);
  await click(f,'[data-market-view="opportunity"]');verify(tag+' · 选型视图',await get(f,'.da-opp').isVisible());
  await click(f,'[data-market-view="portfolio"]');verify(tag+' · NOVOO 月度留存',(await body(f,'#da-area-market')).includes('2026-11'));
  await click(f,'[data-market-view="own"]');verify(tag+' · NOVOO 单品入口可用',await get(f,'#da-site').isVisible());
 });

 await step('工作台、部门和招聘',async()=>{
  await load('product');
  verify(tag+' · 产品页默认墙充',await get(f,'#rv-sub').inputValue()==='wall');
  await click(f,'[data-module-number="M113"] .dept-observation button');
  verify(tag+' · 同款量价跳到原始商品',await f.locator('.rv-item[open]').count()===1&&(await body(f,'.rv-item[open]')).includes('2026-11-18'));
  await click(f,'[data-module-number="M114"] .dept-observation button:last-child');
  verify(tag+' · 产品需求跳转回测',(await get(f,'#da-area-market').getAttribute('data-view'))==='forecast');
  await tool(f,'ledger');verify(tag+' · 复盘档案展开',await get(f,'#da-area-ledger').isVisible()&&(await body(f,'#da-area-ledger')).length>100);
  await click(f,'.da-forecast-switch button');await click(f,'[data-market-view="private"]');
  verify(tag+' · 自有回测未丢失',await get(f,'#da-area-market').getAttribute('data-view')==='private');
  for(const key of ['product','review','operations','reports','marine']){
    await tool(f,key);
    const sel=key==='product'?'#dnsProductMount':key==='review'?'#dnsReviewMount':'#da-area-'+key;
    verify(tag+' · '+key+' 原功能可达',await f.locator(sel).isVisible()&&(await body(f,sel)).length>85&&!(await body(f,sel)).includes('暂时无法显示'));
  }
  await click(f,'.dept-digest>summary');verify(tag+' · 合并导读可展开',await get(f,'#deptLens').isVisible()&&await get(f,'.focus-section').isVisible());
  await get(f,'#moduleSearch').fill('M053');await wait(100);await get(f,'#moduleSearch').press('Enter');await wait(250);
  verify(tag+' · 原卡检索可展开评论缺口',await f.locator('.dept-restricted[open]').count()===1);
  await load('design');
  await click(f,'.dept-design button');await wait(140);
  verify(tag+' · 设计入口直达双款',await get(f,'#dnsProductMount').isVisible()&&(await body(f,'#dnsProductMount')).includes('对比'));
  await click(f,'[data-module-number="M115"] .dept-observation button');
  verify(tag+' · 设计样品直达同号商品',await item(f,'B0874M3KW4').isVisible()&&await item(f,'B0874M3KW4').getAttribute('open')!==null);
  await load('hr');
  verify(tag+' · 人力不默认展开销售',!await f.locator('.rv-shell').count()&&await get(f,'#hr-overview').isVisible());
  verify(tag+' · 人力三个原规划区已有实际核对',await f.locator('.dept-observation').count()===3&&(await body(f,'#hr1')).includes('1,935')&&(await body(f,'#hr1')).includes('1,931'));
  await click(f,'[data-module-number="M118"] .dept-observation button:last-child');
  verify(tag+' · 智联正文隔离',await f.locator('#dns-dash').getAttribute('data-hr-channel')==='zhaopin'&&!await get(f,'#hr-talent').isVisible()&&!await get(f,'.da-more').isVisible());
  await click(f,'#da-zl-entity button:nth-child(2)');
  verify(tag+' · 智联关联法人另列',await f.locator('#dns-dash').getAttribute('data-zl-entity')==='affiliate'&&(await body(f,'#dns-hr-other')).includes('控股公司'));
  await click(f,'#dns-hr-channel .da-channel-top .da-hroptions button');
  verify(tag+' · 返回 BOSS',await get(f,'#hr-talent').isVisible()&&!await get(f,'#dns-hr-other').isVisible());
 });
 await step('竞品问答与定位',async()=>{
  await load('marketing');
  await click(f,'#daTalk');
  async function ask(q){const input=f.locator('.da-talk textarea');await input.fill(q);await f.locator('.da-talk button[type=submit]').click();await wait(60);return await f.locator('.da-turn .da-reply').last().innerText()}
  let a=await ask('美国扩展坞 Anker 和 UGREEN 的销量与销售额？');
  verify(tag+' · 看板问答返回量价和覆盖数',a.includes('68,346')&&a.includes('1,176,636.47')&&a.includes('B0FCLC1RMM'),a.slice(0,135));
  await f.locator('.da-turn .da-reply').last().locator('button.da-link').click();
  verify(tag+' · 问答可返回双品牌',await get(f,'#rv-vs').inputValue()==='ugreen');
  await click(f,'#daTalk');a=await ask('美国 Anker 扩展坞哪款销售额最高？');
  verify(tag+' · 单品牌查询',a.includes('507,317.72'));
  a=await ask('绿联呢？');verify(tag+' · 追问换品牌',a.includes('26,540')&&!a.includes('68,346'));
  a=await ask('美国充电宝哪个品牌卖得最好');verify(tag+' · 新问题不继承品牌',a.includes('387,750')&&a.includes('INIU'));
  a=await ask('未知牌子的手机充电器月销量');verify(tag+' · 不给未知牌子回填大盘',!a.includes('387,750')&&!a.includes('1,593,553')&&!a.includes('Anker'));
  a=await ask('B0DXJQT19B 的月销量和销售额');verify(tag+' · ASIN 量价问答',a.includes('478,657.83')&&a.includes('18,417'));
  await f.locator('.da-turn .da-reply').last().locator('button.da-link').click();
  verify(tag+' · 问答回到单款',await item(f,'B0DXJQT19B').getAttribute('open')!==null);
 });
 await step('深浅色与窄屏',async()=>{
  await load('marketing');
  await click(f,'#themeToggle');await wait(200);
  verify(tag+' · 暗色切换',await get(f,'#dns-dash').getAttribute('data-theme')==='dark');
  await shot(p,tag+'-暗色');
  for(const w of [1280,1024,768,390,320]){
    await p.setViewportSize({width:w,height:865});await wait(120);
    const size=await f.evaluate(()=>[innerWidth,document.documentElement.scrollWidth,document.querySelector('.rv-detail').getBoundingClientRect().right]);
    verify(tag+' · 无横向溢出 '+w,size[1]<=size[0]+1&&size[2]<=size[0]+1,size);
    if(w===390){await top(f,'.rv-detail');await shot(p,tag+'-手机');await click(f,'.rv-item summary');await wait(110);await shot(p,tag+'-手机展开')}
  }
  await f.locator('#rv-vs').selectOption('ugreen');
  verify(tag+' · 窄屏双品牌',await get(f,'.rv-pair').isVisible()&&await f.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await p.setViewportSize({width:1440,height:970});await click(f,'#themeToggle');
 });
 if(!single){
 await step('全类目切换与重算',async()=>{
  await load('marketing');
  const audit=await f.evaluate(()=>{
    const errors=[],results=[],all=DDATA._rivals.nodes;
    const set=(sel,v)=>{const e=document.querySelector(sel);if(e.value===v)return;e.value=v;e.dispatchEvent(new Event('change',{bubbles:true}))};
    for(const z of all){
      set('#rv-site',z.site);set('#rv-group',z.group);set('#rv-sub',z.sub);
      const c=document.querySelector('.rv-shell'),d=c.querySelector('.rv-body'),selected=d.dataset.brand;
      const rows=z.rows.filter(r=>r[2].toLowerCase()===selected);
      const units=rows.reduce((s,r)=>s+r[4],0),amount=rows.reduce((s,r)=>s+(r[5]||0),0);
      const values=[...d.querySelectorAll('.rv-measure strong')].map(e=>Number(e.textContent.replace(/[^.\d]/g,'')));
      if(c.dataset.node!==z.site+'/'+z.sub||z.rows.length&&(!rows.length||values[0]!==units||Math.abs(values[1]-amount/100)>.009)||!z.rows.length&&!d.querySelector('.rv-empty'))errors.push([z.site,z.sub,selected,values,units,amount]);
      results.push([z.site,z.sub,selected,rows.length,units,amount]);
    }
    return {errors,results};
  });
  saved('全类目逐一切换',audit);verify('99 个站点细类的可见数值全部对齐',audit.results.length===99&&!audit.errors.length,audit.errors.slice(0,8));
 });
 await step('直达参数与导出历史',async()=>{
  await load('marketing','?site=US&category=hdmi&brand=UGREEN#work-rivals');
  verify('历史节点链接',await get(f,'#rv-sub').inputValue()==='hdmi'&&(await body(f,'.rv-detail')).includes('17,759'));
  await load('marketing','?site=US&category=dock&brand=Anker&asin=B0FCLC1RMM#work-rivals');
  verify('走量/销额具体链接',await item(f,'B0FCLC1RMM').getAttribute('open')!==null);
  await load('marketing','?site=US&category=dock&brand=Anker&compare=UGREEN#work-rivals');
  verify('并排链接',await get(f,'#rv-vs').inputValue()==='ugreen');
 });
 }
 await ctx.close();
 }
 verify('离线无外发请求',network.length===0,network.slice(0,4));
 verify('无 JS 与控制台错误',exceptions.length===0,exceptions.slice(0,8));
 }finally{await b.close();saved('五部门验收',{checks,issues,exceptions,network});console.log('检查',checks.length,'问题',issues.length,'运行异常',exceptions.length,'联网',network.length);if(issues.length)process.exitCode=1}
}
main().catch(e=>{console.error(e);process.exitCode=1});
