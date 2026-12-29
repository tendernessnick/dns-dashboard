'use strict';
const {chromium,executablePath}=require('./浏览器环境.cjs');
const {pathToFileURL}=require('node:url'),path=require('node:path'),fs=require('node:fs');
const board=path.resolve(process.argv[2]||'看板'),out=path.resolve(process.argv[3]||'._pipeline/qa/market_qa');
fs.mkdirSync(out,{recursive:true});
const findings={passed:[],failed:[],runtime:[],outbound:[],answers:[],measurements:[]};
const check=(ok,what,why='')=>ok?findings.passed.push(what):findings.failed.push([what,why]);
const record=()=>fs.writeFileSync(path.join(out,'audit.json'),JSON.stringify(findings,null,2));
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath,args:['--disable-background-networking']});
 try{
  const ctx=await browser.newContext({offline:true,reducedMotion:'reduce',viewport:{width:1440,height:900},timezoneId:'Asia/Shanghai',locale:'zh-CN'});
  await ctx.route(/^https?:/,route=>{findings.outbound.push(new URL(route.request().url()).hostname);return route.abort()});
  const page=await ctx.newPage();page.setDefaultTimeout(12000);
  page.on('pageerror',e=>findings.runtime.push(e.message));page.on('console',s=>{if(s.type()==='error')findings.runtime.push(s.text().slice(0,150))});
  const open=async(pageId='marketing',hash='#work-five')=>{await page.goto(pathToFileURL(path.join(board,pageId+'.html')).href+hash,{waitUntil:'load',timeout:35000});await page.waitForTimeout(190)};
  const shot=async(id)=>page.screenshot({path:path.join(out,id+'.png'),animations:'disabled'});
  const frame=()=>page.evaluate(()=>{const y=document.querySelector('.fm').getBoundingClientRect().top+scrollY;
    scrollTo({top:Math.max(0,y-Math.max(document.querySelector('.mast').getBoundingClientRect().bottom,innerWidth<1280?document.querySelector('#workspaceNavigation').getBoundingClientRect().bottom:0)-10),behavior:'instant'})});
  const tab=async t=>page.locator('[data-fview="'+t+'"]').click();
  const choose=async key=>page.locator('[data-cat="'+key+'"].fm-choice').click();
  const ask=async s=>{
    const field=page.locator('#daTalkBox textarea'),n=await page.locator('.da-turn').count();
    if(s)await field.fill(s);
    const question=await field.inputValue();
    // 会话只保留最近 25 轮。满额之后验证尾部新问题已经出现。
    const old=await page.locator('.da-turn').last().elementHandle({timeout:250}).catch(()=>null);
    await field.press('Enter');
    await page.waitForFunction(({n,old,question})=>{
      const rows=document.querySelectorAll('.da-turn'),last=rows[rows.length-1];
      return rows.length===Math.min(25,n+1)&&last!==old&&last.querySelector('.da-user')?.textContent.includes(question)&&last.querySelector('.da-reply')?.innerText;
    },{n,old,question});if(old)await old.dispose();
    const a=await page.locator('.da-turn .da-reply').last().innerText();
    findings.answers.push([question,a]);return a;
  };
  await open();await page.locator('.fm').waitFor();await shot('市场入口');
  await frame();await shot('市场分布');
  const verify=await page.evaluate(()=>DDATA._fiveMarkets.observations.map(r=>({site:r.site,cat:r.group,n:r.n,units:r.units,priceOk:r.priceOk,main:r.main})));
  check(verify.length===35,'七个站点各五个品类');
  for(const rec of verify){
    await page.locator('#fm-site').selectOption(rec.site);await choose(rec.cat);
    const st=await page.evaluate(()=>({title:document.querySelector('.fm-plot h3').innerText,body:document.querySelector('.fm-readings').innerText,bins:document.querySelectorAll('.fm-dist button').length,sel:document.querySelector('.fm-dist [aria-pressed=true]').dataset.bin}));
    check(st.body.replace(/,/g,'').includes(String(rec.units))&&st.bins===6&&(rec.main==null?st.title.includes('暂不'):st.sel===String(rec.main)),rec.site+rec.cat+' 当前样本和价带',st);
  }
  await page.locator('#fm-site').selectOption('US');await choose('hub');await tab('price');await frame();
  for(let i=0;i<6;i++){const b=page.locator('[data-bin="'+i+'"]');await b.click();const range=await b.locator(':scope > b').innerText();
    check((await page.locator('.fm-detail h3').innerText()).startsWith(range),'价带证据 '+range)}
  const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('.fm-export').click()]);await dl.saveAs(path.join(out,'价带.csv'));
  check(fs.readFileSync(path.join(out,'价带.csv'),'utf8').trim().split(/\r?\n/).length===7,'价带导出六行');
  // [R2-BLOCKING-2] 聚焦切片/单细类模式下，自选价带、本页导出与单细类第3卡标题须与切片口径一致
  await choose('audio');
  await page.locator('[data-slice="focus"]').click();
  await page.locator('.fm-custom summary').click();
  await page.locator('input[name=low]').fill('0');await page.locator('input[name=high]').fill('40');
  await page.locator('.fm-custom-fields [type=submit]').click();
  const focusBandText=await page.locator('.fm-custom-result').innerText();
  const expectedFocusUnder40=await page.evaluate(()=>{const r=DDATA._fiveMarkets.observations.find(x=>x.site==='US'&&x.group==='audio');const fs=r.focusSlice;const rows=fs.samples.filter(([p])=>p<4000);return {n:rows.length,sum:rows.reduce((a,b)=>a+b[1],0),pricedUnits:fs.pricedUnits,allUnits:r.pricedUnits}});
  check(focusBandText.includes('聚焦 TWS + OWS')&&focusBandText.includes(expectedFocusUnder40.n+' 款')&&focusBandText.replace(/,/g,'').includes(String(expectedFocusUnder40.sum)),'聚焦切片自选价带按切片样本重算且标明口径',focusBandText);
  const [dlFocus]=await Promise.all([page.waitForEvent('download'),page.locator('.fm-export').click()]);await dlFocus.saveAs(path.join(out,'聚焦价带.csv'));
  const focusCsvLines=fs.readFileSync(path.join(out,'聚焦价带.csv'),'utf8').trim().split(/\r?\n/);
  const focusCsvUnits=focusCsvLines.slice(1).reduce((s,line)=>s+Number(String(line.split(',')[7]||'').replace(/"/g,'')),0);
  check(focusCsvLines.length===7&&focusCsvUnits===expectedFocusUnder40.pricedUnits&&focusCsvUnits<expectedFocusUnder40.allUnits,'聚焦切片导出按切片价带而非整类回算',{focusCsvUnits,expectedFocusUnder40});
  await page.locator('#fm-leaf-slice').selectOption('12097478011');
  const leafCard3=await page.locator('.fm-readings .fm-current').nth(2).innerText();
  await page.locator('.fm-custom summary').click();
  await page.locator('input[name=low]').fill('0');await page.locator('input[name=high]').fill('40');
  await page.locator('.fm-custom-fields [type=submit]').click();
  const leafBandText=await page.locator('.fm-custom-result').innerText();
  check(leafCard3.includes('整类前三品牌占比')&&leafBandText.includes('入耳式耳机')&&!leafBandText.includes('聚焦 TWS + OWS'),'单细类模式标明整类前三品牌占比且自选价带隔离',{leafCard3,leafBandText});
  await choose('hub');
  for(const [w,h] of [[1440,900],[1280,720],[1024,768],[820,1040],[768,1024],[390,844],[375,667],[320,670],[844,390]]){
    await page.setViewportSize({width:w,height:h});await page.waitForTimeout(110);
    for(const view of ['price','brands','peer','history']){
      await tab(view);await frame();await page.waitForTimeout(70);
      const info=await page.evaluate(()=>{const wrap=document.querySelector('.fm');
        const title=wrap.querySelector('.fm-h3')?.innerText;
        const cuts=Array.from(wrap.querySelectorAll('button:not(.fm-col),.fm-current strong,.fm-brow > b,.fm-pct,.fm-categories b')).filter(el=>el.offsetWidth&&el.scrollWidth>el.clientWidth+2).map(n=>[n.className,n.innerText.slice(0,30),n.scrollWidth,n.clientWidth]);
        return {size:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,local:wrap.scrollWidth-wrap.clientWidth,cuts,title}});
      findings.measurements.push({view,...info});
      check(info.overflow<=1&&info.local<=1&&info.title&&info.cuts.length===0,w+' '+view+' 无裁切',info);
      if([1440,390,320].includes(w))await shot(view+'-'+w);
    }
  }
  await page.setViewportSize({width:1440,height:900});await tab('price');
  await page.locator('#themeToggle').click();await frame();await shot('暗色价带');await page.locator('#themeToggle').click();
  await page.locator('.fm-filters .fm-ask').click();const a=await ask();
  check(/扩展坞/.test(a)&&/中位/.test(a)&&/单款/.test(a),'从分析页提问保留站点、品类和口径',a);
  const b=await ask('哪些品牌跟我们定位相近？');check(/参照/.test(b)&&/NOVOO/.test(b)&&/件/.test(b),'相近品牌口径与规模',b);
  const f=await ask('那德国呢？');check(f.includes('德国站')&&f.includes('扩展坞')&&f.includes('参照'),'改站保留品类和分析对象',f);
  const g=await ask('五类市场美国无线耳机里的声阔热销款');check(g.includes('Soundcore')&&g.includes('B0'),'区分声阔与安克',g);
  const h=await ask('过去一年趋势呢？');check(/2025-12/.test(h)&&/2026-11/.test(h),'完整十二个月趋势',h);
  const j=await ask('五类市场法国站数据线价格带和单款销售区间');check(/覆盖|缺少正销量/.test(j)&&!j.includes('贡献了'),'低覆盖不推主力价带',j);
  const k=await ask('美国站充电宝价格段每个区间销量呢？');check(k.includes('充电宝')&&k.includes('中位')&&k.includes('件'),'价格段逐项返回',k);
  const t=await ask('这些是店铺实收吗？');check((/订单|结算/.test(t)&&!/\d{1,3},\d{3}/.test(t)),'仅估量不代答实收',t);
  const band=await ask('美国充电宝40到60美元的销量区间？');
  check(/指定价带/.test(band)&&/14 款/.test(band)&&band.includes('214,859')&&band.includes('13,300.5')&&!band.includes('746,650'),'指定价带的数量与分位数',band);
  const currency=await ask('只看25到40欧元的价格带');
  check(/原币范围需要确认/.test(currency)&&!currency.includes('扩展坞'),'跨币种请求不转到默认品类',currency);
  const brandMonth=await ask('2025年12月安克充电宝销量？');
  check(brandMonth.includes('245,640')&&brandMonth.includes('Anker')&&!brandMonth.includes('330,051'),'安克指定月不退回当前榜单',brandMonth);
  const nextMonth=await ask('2026年11月呢？');check(nextMonth.includes('304,132')&&nextMonth.includes('Anker'),'换月保留品牌',nextMonth);
  const during=await ask('2026年12月呢？');check(during.includes('暂不可用')&&!during.includes('件'),'未结束月保护',during);
  const pair=await ask('五大品类中比较充电宝和数据线的市场');
  check(pair.includes('充电宝')&&pair.includes('数据线')&&!pair.includes('耳机'),'指定两个品类分列',pair);
  const others=await ask('其他三个品类呢？');check(others.includes('耳机')&&others.includes('扩展坞')&&others.includes('充电器')&&!others.includes('充电宝'),'多对象追问',others);
  const wrong=await ask('只看有线耳机');check(/未纳入/.test(wrong)&&!wrong.includes('件'),'排除不在范围的商品',wrong);
  const companies=await ask('美国扩展坞同档参照品牌和选品');check(companies.includes('Aibilangose')&&companies.includes('MOGOOD'),'四个同档品牌全部可读',companies);
  const delivered=await ask('他们使用FBA吗？');check(delivered.includes('FBA')&&delivered.includes('MOGOOD')&&delivered.includes('不能代表整个品牌'),'按代表款说明履约',delivered);
  const score=await ask('同档品牌是怎么打分的？');check(score.includes('权重')&&score.includes('30、20、20、15、15'),'匹配分可解释',score);
  const moved=await ask('德国 Aibilangose 的销量呢？');check(moved.includes('Aibilangose')&&/没有|不足/.test(moved)&&!moved.includes('Rytaki'),'应保持所问品牌',moved);
  await ask('五类市场美国充电宝价格段');
  for(const [q,expr]of [
    ['不低于25美元的销量',/66 款.*1,110,750/],
    ['价格不低于30美元且不到50美元呢？',/31 款.*516,768/],
    ['17至37美元的销量？',/63 款.*1,202,665/],
    ['这个价带有多少款？',/63 款.*1,202,665/],
    ['只看价格高于25美元且低于60美元',/60 款.*961,509/],
    ['只看销售件数超过1000件的商品',/按销售件数筛选[\s\S]*98 款.*1,746,994/],
    ['2026年10月和11月安克销量分别多少？',/222,954[\s\S]+304,132/],
    ['2026年13月呢？',/月份无效/],
    ['2026年12月呢？',/暂不可用/],
    ['12月呢？',/确认年份/],
    ['11月同比呢？',/同比基数不足/],
    ['德国充电宝20到40欧元有多少款？',/62 款.*155,739/],
    ['那法国呢？',/52 款.*48,846/],
    ['美国充电宝最新价带各有多少件？',/38,313[\s\S]+597,931[\s\S]+746,650[\s\S]+214,859[\s\S]+94,619[\s\S]+54,622/],
    ['美国充电宝40到60美元区间呢？',/14 款.*214,859/]
  ]){const answer=await ask(q);check(expr.test(answer),'边界回归 '+q,answer)}
  await page.locator('.da-turn').last().locator('.da-reply .da-link').last().click();
  check(await page.locator('.fm-custom[open]').isVisible()&&/214,859/.test(await page.locator('.fm-custom-result').innerText()),'自选价格从回答返回页面');
  await page.locator('input[name=low]').fill('17');await page.locator('input[name=high]').fill('37');
  await page.locator('.fm-custom-fields [type=submit]').click();
  check((await page.locator('.fm-custom-result').innerText()).includes('1,202,665'),'自选价带现场重算');
  await frame();await shot('自选价格');
  for(const width of [320,360,390,480,600,768,1440]){
    await page.setViewportSize({width,height:width>600?900:720});
    const controls=page.locator('.fm-custom-fields');
    await controls.locator('select').last().selectOption('le');
    await controls.locator('input[name=low]').fill('25');
    await controls.locator('input[name=high]').fill('29.99');
    await controls.locator('[type=submit]').click();
    const measured=await controls.evaluate(form=>{
      const ctx=document.createElement('canvas').getContext('2d');
      return [...form.querySelectorAll('input,select')].map(el=>{
        const style=getComputedStyle(el),isSelect=el.tagName==='SELECT';
        ctx.font=[style.fontWeight,style.fontSize,style.fontFamily].join(' ');
        const label=isSelect?el.selectedOptions[0].textContent:el.value;
        const need=ctx.measureText(label).width+parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+(isSelect?18:0);
        return {label,width:el.clientWidth,need,overflow:el.scrollWidth-el.clientWidth};
      });
    });
    check(measured.length===4&&measured.every(x=>x.overflow<=1&&x.width>=x.need)&&/376,798/.test(await page.locator('.fm-custom-result').innerText()),width+' 自选价带数值与比较词完整可读',measured);
    if(width===320||width===390){await controls.evaluate(x=>x.scrollIntoView({block:'center'}));await shot('自选价格-'+width)}
  }
  await page.keyboard.press('Escape');record();
  await open('marketing','#work-five');await page.locator('#daTalk').click();
  const manyMonth=await ask('美国充电宝和充电器，安克2026年11月销量分别多少？');
  check(/充电宝.*Anker.*2026-11.*304,132[\s\S]+充电器.*Anker.*414,762/.test(manyMonth)&&!manyMonth.includes('1,746,994'),'两类同时限定月份和品牌',manyMonth);
  const recorded=page.locator('.da-turn').last().locator('.da-reply>.da-link');
  check(await recorded.count()===2,'月份问答可分别回到两个品类');
  const continued=await ask('那10月呢？');
  check(/充电宝.*Anker.*2026-10.*222,954[\s\S]+充电器.*Anker.*2026-10/.test(continued),'两品类换月保留安克',continued);
  await page.locator('.da-turn').nth(-2).locator('.da-reply>.da-link').last().click();
  check(/2026-11[\s\S]+Anker[\s\S]+414,762/.test(await page.locator('[aria-label="问答月份核对"]').innerText()),'旧回答回到当时的品牌、品类和月份');
  await frame();await shot('品牌月份回看');
  await page.locator('#daTalk').click();
  const allMonths=await ask('五类市场2026年11月的销量');
  check(/1,445,248[\s\S]+2,596,553[\s\S]+1,194,594[\s\S]+359,139[\s\S]+2,765,917/.test(allMonths),'五类汇总使用指定完整月',allMonths);
  const tagGap=await ask('五类市场防丢卡有数据吗？');
  check(/防丢卡/.test(tagGap)&&/517 款/.test(tagGap)&&/337,157/.test(tagGap)&&/采集清单/.test(tagGap),'防丢卡缺口诚实答复与Track A实测',tagGap);
  const tagCross=await ask('德国和美国防丢卡市场怎么样？');
  check(/单个站点|缩小统计范围|不支持跨站/.test(tagCross)&&!/361589011|517 款/.test(tagCross),'防丢卡跨站请求前置护栏拦截',tagCross);
  const tagOutside=await ask('加拿大防丢卡有数据吗？');
  check(/加拿大.*不在.*范围|缩小统计范围/.test(tagOutside)&&!/517 款/.test(tagOutside),'防丢卡非七站请求前置护栏拦截',tagOutside);
  const esOws=await ask('五类市场西班牙站TWS和OWS无线耳机市场怎么样？');
  check(/in_ear|入耳式/.test(esOws)&&/不代表.*完整/.test(esOws),'西班牙站缺失入耳式节点诚实提示',esOws);
  const usTws=await ask('五类市场美国站TWS和OWS无线耳机怎么样？');
  check(/TWS \+ OWS/.test(usTws)&&/1,403,026/.test(usTws)&&/骨传导/.test(usTws),'美国站TWS与OWS聚焦切片与骨传导分列',usTws);
  const topProducts=await ask('美国五大品类里安克和绿联销量最好的产品各是什么？');
  check(['B0CZ9M6X8Q','B0BJQ7F16T','B0DMZWD4JP','B088NRLMPV','B09N94MZG9','B07L32B9C2','B0CD1BHXPZ','B0C8HHV9DK','B0DG93MZCR','Soundcore','没有可核对数据'].every(x=>topProducts.includes(x)),'五品类两品牌分别列商品及缺口',topProducts);
  const under=await ask('美国五类市场，充电宝和充电器低于25美元的销量分别多少？');
  check(/32 款.*636,244[\s\S]+226 款.*1,837,956/.test(under),'两个品类同一价格限制',under);
  const double=await ask('美国五类市场充电宝25至40美元和60至100美元各有多少件？');
  check(/46 款.*746,650[\s\S]+4 款.*94,619[\s\S]+少于 5 款/.test(double),'两段区间及小样本披露',double);
  await page.locator('.da-turn').last().locator('.da-reply>.da-link').last().click();
  check(await page.locator('input[name=low]').inputValue()==='60'&&await page.locator('input[name=high]').inputValue()==='100'&&/94,619/.test(await page.locator('.fm-custom-result').innerText()),'从第二段回答回到第二个价格区间');
  await page.locator('#daTalk').click();const conflict=await ask('美国五类市场充电宝高于29.99美元及以上的销量？');
  check(/确认是否包含/.test(conflict)&&!/733,952/.test(conflict),'等号冲突须确认',conflict);
  const mixed=await ask('美国充电宝和充电器2026年11月的店铺实收是多少？');
  check(/订单|结算/.test(mixed)&&!/1,438,293|1,746,994/.test(mixed),'复合问题不冒充结算',mixed);
  await page.keyboard.press('Escape');record();
  await open('index','');await page.locator('#moduleSearch').fill('五类市场');await page.locator('#moduleSearch').press('Enter');await page.locator('.fm').waitFor();
  check(await page.locator('.fm').isVisible(),'战略顶栏可打开品类专题');
  await open('marketing','?group=audio&site=JP&view=brands#work-five');
  check(await page.locator('#fm-site').inputValue()==='JP'&&await page.locator('[data-cat=audio][aria-pressed=true].fm-choice').count()===1&&await page.locator('[data-fview=brands][aria-pressed=true]').count()===1,'分享链接保留筛选');
  await open('marketing','#module-M131');const topic=page.locator('[data-module-number=M131]');
  check(await topic.isVisible()&&await topic.locator('[data-local-topic] button').count()>=3,'M131 市场物流专题入口');
  await topic.getByText('核对空运',{exact:true}).click();await page.waitForTimeout(300);await shot('机场入口');
  await page.locator('#daTalk').click();const wx=await ask('香港机场历年12月的天气风险？');check(/12 月|12月/.test(wx)&&/香港/.test(wx),'机场气候问答',wx);
  await page.keyboard.press('Escape');
  await open('数据看板-单文件版','');const sub=page.frameLocator('iframe');
  await sub.locator('#moduleSearch').fill('五类市场');await sub.locator('#moduleSearch').press('Enter');await sub.locator('.fm').waitFor();
  check(await sub.locator('.fm').isVisible(),'单文件内可用五类市场');await sub.locator('[data-fview=history]').click();
  check(await sub.locator('.fm-content [aria-label="目录节点"]').count()===1,'单文件内历史可核验');
  // 美站聚焦与业务布局（含欧洲五站预留接口、320px 零溢出、暗色模式、问答联动与单文件版可用）
  await open('marketing','#work-usfocus');await page.locator('.uf').waitFor();
  const ufInit=await page.evaluate(()=>{
    const txt=document.querySelector('.uf').innerText;
    const cards=document.querySelectorAll('.uf-mcard').length;
    const theme=getComputedStyle(document.querySelector('#dns-dash'));
    return {cards,hasTagP0:txt.includes('防丢卡')&&txt.includes('P0'),hasMbest:txt.includes('Mbest-US')&&txt.includes('YISGEN'),hasVoc:txt.includes('VOC 痛点'),bg:theme.getPropertyValue('--bg-page').trim(),accent:theme.getPropertyValue('--accent').trim()};
  });
  check(ufInit.cards===5&&ufInit.hasTagP0&&ufInit.hasMbest&&ufInit.hasVoc&&ufInit.bg==='#f4f2ec'&&ufInit.accent==='#a31d24','美站聚焦首屏5品类决策矩阵、三品牌隔离、VOC与暖色主题完整',ufInit);
  await page.locator('[data-uf-cat="charger"]').click();
  const ufChargerTxt=await page.locator('.uf-drill').innerText();
  check(ufChargerTxt.includes('-13.7%')&&ufChargerTxt.includes('YISGEN')&&ufChargerTxt.includes('74'),'充电器聚焦卡如实披露 station -13.7% 与 NOVOO 74件短板',ufChargerTxt.slice(0,260));
  await page.locator('[data-uf-cat="audio"]').click();
  const ufAudioTxt=await page.locator('.uf-drill').innerText();
  check(ufAudioTxt.includes('+37.4%')&&ufAudioTxt.includes('未披露'),'耳机聚焦卡展示 OWS +37.4% 且 open_ear 退货率标未披露',ufAudioTxt.slice(0,260));
  await page.locator('[data-uf-region="EU"]').click();
  const ufEuTxt=await page.locator('.uf').innerText();
  check(['德国站','英国站','法国站','意大利站','西班牙站','RESERVED','15 积分'].every(s=>ufEuTxt.includes(s))&&!ufEuTxt.includes('日本站'),'欧洲五站预留槽位完整且不含日本站、零伪造图表',ufEuTxt.slice(0,280));
  await page.locator('[data-uf-region="US"]').click();
  for(const [w,h] of [[1440,900],[390,844],[320,670]]){
    await page.setViewportSize({width:w,height:h});await page.waitForTimeout(100);
    const m=await page.evaluate(()=>{const wrap=document.querySelector('.uf');return {overflow:document.documentElement.scrollWidth-innerWidth,local:wrap.scrollWidth-wrap.clientWidth}});
    check(m.overflow<=1&&m.local<=1,'美站聚焦 '+w+'px 零横向溢出',m);
  }
  await page.setViewportSize({width:1440,height:900});
  await page.locator('#themeToggle').click();await page.waitForTimeout(60);
  check(await page.locator('.uf').isVisible(),'美站聚焦暗色模式正常渲染');
  await page.locator('#themeToggle').click();
  await page.locator('#daTalk').click();
  const ufQaBrand=await ask('美站聚焦里 Omars 和 Mbest-US 分别是什么定位？');
  check(/Mbest-US/.test(ufQaBrand)&&/YISGEN/.test(ufQaBrand)&&/非.*消费品牌/.test(ufQaBrand),'美站聚焦三品牌与店铺问答准确',ufQaBrand);
  const ufQaTag=await ask('美站防丢卡业务布局建议是什么？');
  check(/P0/.test(ufQaTag)&&/34 款/.test(ufQaTag)&&/23\.78/.test(ufQaTag),'美站防丢卡布局问答含三层分母与单件均价',ufQaTag);
  const ufQaEu=await ask('欧洲预留接口包含哪些站点？');
  check(/德国站/.test(ufQaEu)&&/西班牙站/.test(ufQaEu)&&/15 点/.test(ufQaEu),'欧洲预留接口问答准确',ufQaEu);
  // [R2-US-BLOCKING-3] 点击问答跳转保留 region=EU 与目标品类 cat=charger 状态
  await page.locator('.da-turn').last().locator('.da-reply .da-link').last().click();
  await page.waitForTimeout(80);
  check(await page.locator('[data-uf-region="EU"][aria-pressed="true"]').count()===1&&!(await page.locator('.uf').innerText()).includes('--category'),'欧洲预留问答点击直达欧洲预留页且无失效--category命令');
  await page.locator('#daTalk').click();
  const ufQaChg=await ask('美站聚焦充电器业务布局建议是什么？');
  check(/-13\.7%/.test(ufQaChg)&&/74/.test(ufQaChg),'美站充电器布局问答准确',ufQaChg);
  await page.locator('.da-turn').last().locator('.da-reply .da-link').last().click();
  await page.waitForTimeout(80);
  check(await page.locator('[data-uf-region="US"][aria-pressed="true"]').count()===1&&await page.locator('[data-uf-cat="charger"][aria-pressed="true"]').count()===1,'充电器布局问答点击直达美站充电器详情');
  await open('数据看板-单文件版','');const subUf=page.frameLocator('iframe');
  await subUf.locator('#moduleSearch').fill('美站聚焦');await subUf.locator('#moduleSearch').press('Enter');await subUf.locator('.uf').waitFor();
  check(await subUf.locator('.uf-mcard').count()===5,'单文件版内可用美站聚焦与业务布局');
 }catch(e){findings.failed.push(['执行异常',e.stack.slice(0,790)])}
 finally{await browser.close();check(!findings.runtime.length,'无前端运行异常',findings.runtime);check(!findings.outbound.length,'不向外部传输',findings.outbound);record()}
 console.log('检查',findings.passed.length,'未通过',findings.failed.length,JSON.stringify(findings.failed.slice(0,3)).slice(0,960));if(findings.failed.length)process.exitCode=1;
})().catch(e=>{console.error(e.message);process.exitCode=1});
