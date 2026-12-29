/* 与界面共用同一份经核验结果。查数不能从榜单或商品估计推出真实店铺经营结果。 */
(function(g){
  'use strict';
  const groups={bank:/充电宝|移动电源|power\s*bank/i,audio:/无线耳机|蓝牙耳机|真无线|TWS|OWS|开放式耳机|开放式|耳夹式|骨传导/i,cable:/数据线|充电线|USB 线/i,hub:/扩展坞|拓展坞|扩充坞|集线器/,charger:/充电器|充电头|墙充/};
  const supported={Anker:/安克|(?:^|[^a-z])anker(?![a-z])/i,UGREEN:/绿联|ugreen/i,Soundcore:/soundcore|声阔/i,NOVOO:/novoo/i};
  const currencyOf=q=>/美元|美金|usd|\$/i.test(q)?'USD':/日[元圆]|jpy|¥/i.test(q)?'JPY':/欧元|eur|€/i.test(q)?'EUR':/英镑|gbp|£/i.test(q)?'GBP':/人民币|元钱|cny|rmb/i.test(q)?'CNY':'';
  function parseBand(input){
    const raw=input.normalize('NFKC').toLowerCase().replace(/[，,](?=\d{3}(?:\D|$))/g,'');
    const currency=currencyOf(raw);
    const currencySet=[/美元|美金|usd|\$/, /日[元圆]|jpy|¥/, /欧元|eur|€/, /英镑|gbp|£/, /人民币|元钱|cny|rmb/].filter(re=>re.test(raw));
    if(currencySet.length>1)return {invalid:'一个问题里有多种币种，请按各站原币分别查询。'};
    const unit=/\d\s*(件|个商品|单\b|套|台|副|条线)|(?:销售件数|单款月销|销量|月销|预估件数|销售量|件数|卖了)(?:量|额)?\s*(?:不|超|高|少|多|低|至|[<>≥≤])/.test(raw)&&!currency;
    const t=raw.replace(/20\d{2}\s*[-年/.]\s*[0-9]{1,2}月?|\d{1,2}\s*个?月/g,'')
      .replace(/美元|美金|英镑|日元|日圆|欧元|usd|jpy|eur|gbp|人民币|[$€£¥]|\s+/g,'').replace(/(\d)(?:件|副|套|台)/g,'$1');
    const kind=unit?'units':'price';
    if(currency&&/\d+\s*(?:件|套|台|副)/.test(raw))return {invalid:'请把价格条件和销售件数条件分两次查询。'};
    if(!currency&&!unit&&!/价|这个段|这个区间|^只看/.test(raw)&&/\d+\s*(?:个月|天|w|kwh|包|款|mah|口|%)/i.test(raw))return null;
    const n='([0-9]+(?:[.][0-9]+)?)';
    // 多个完整区间分别统计，读数不能退成第一个区间。月份已在上面移除。
    const spans=[...t.matchAll(new RegExp(n+'(?:到|至|~|～|—|–|-)'+n,'g'))];
    if(spans.length>1){
      if(spans.length>6||/低于|高于|以上|以下|以内|超过|不到|>=|<=|[<>≥≤]/.test(t))
        return {invalid:'请按不超过六段的明确上下界查询，或把单边条件与双边区间分开问。'};
      if(spans.some(m=>Number(m[2])<=Number(m[1])))return {invalid:'每个价格区间的上界应高于下界。'};
      return {ranges:spans.map(m=>({lo:+m[1],hi:+m[2],includeLo:true,includeHi:false,currency,kind}))};
    }
    if(spans.length===1&&/超过|高于|低于|不到|大于|小于|[<>≥≤]|及以上|及以下/.test(t))
      return {invalid:'区间里还带有额外的上下界条件，请直接写出每个范围，以免造成漏算。'};
    const pair=t.match(new RegExp(n+'(?:到|至|~|～|—|–|-|与|和)'+n));
    if(pair&&(/价格|区间|价位|卖|销量|段|这个|之间|以下|以上/.test(raw)||currency||unit||/^\d/.test(t)))
      return {lo:+pair[1],hi:+pair[2],includeLo:true,includeHi:false,currency,kind};
    // 一个全局表达式先识别完整操作符。“不低于”不能再命中其内部的“低于”。
    const ops=[
      ['不超过|不高于|不大于|不多于|小于等于|小于或等于|低于或等于|最多|至多|<=|≤','max',true],
      ['不少于|不低于|不小于|大于等于|大于或等于|高于或等于|至少|起码|>=|≥','min',true],
      ['不到|小于|低于|低过|少于|便宜于|未满|<','max',false],
      ['超过|大于|高于|贵于|多于|>','min',false]
    ];
    const constraints=[];
    const prefix=new RegExp('('+ops.map(x=>x[0]).join('|')+')'+n,'g');
    for(const m of t.matchAll(prefix)){
      const rule=ops.find(x=>new RegExp('^(?:'+x[0]+')$').test(m[1]));
      if(rule)constraints.push([rule[1],+m[2],rule[2]]);
    }
    for(const m of t.matchAll(new RegExp(n+'(以下|以内|及以下|以上|及以上|起步|起)','g'))){
      constraints.push([/以下|以内/.test(m[2])?'max':'min',+m[1],true]);
    }
    if(!constraints.length)return null;
    if(constraints.some(([k,x,closed])=>constraints.some(([u,y,inc])=>k===u&&x===y&&closed!==inc)))
      return {invalid:'同一个边界同时出现含等号和不含等号的说法。请确认是否包含边界值。'};
    if(constraints.some(([k,x])=>constraints.some(([u,y])=>k===u&&x!==y))&&/分别|各有|各自|和|以及|、/.test(t))
      return {invalid:'识别到多个同方向的边界，请逐段写明起止价格，或分开查询。'};
    if(/或(?:者)?(?!等于)/.test(t)&&constraints.length>1)return {invalid:'两个条件之间的“或”会产生不连续区间，请分开询问。'};
    const b={lo:0,hi:null,includeLo:true,includeHi:false,currency,kind};
    for(const [type,value,closed] of constraints){
      if(type==='min'&&(value>b.lo||value===b.lo&&!closed)){b.lo=value;b.includeLo=closed}
      if(type==='max'&&(b.hi==null||value<b.hi||value===b.hi&&!closed)){b.hi=value;b.includeHi=closed}
    }
    return b;
  }
  function bandStats(r,b){
    const unit=b.kind==='units',scale=unit?1:100;
    const a=r.samples.filter(([price,units])=>{
      const x=unit?units:price,lo=Math.round(b.lo*scale),hi=Math.round(b.hi*scale);
      return (b.includeLo?x>=lo:x>lo)&&(b.hi==null||(b.includeHi?x<=hi:x<hi));
    }).map(p=>p[1]).sort((a,b)=>a-b);
    const q=f=>{const t=(a.length-1)*f,i=Math.floor(t);return a[i]+(t-i)*(a[Math.min(i+1,a.length-1)]-a[i])};
    return {n:a.length,sum:a.reduce((x,y)=>x+y,0),dist:a.length?[q(0),q(.25),q(.5),q(.75),q(1)]:[]};
  }
  function moneyRange(b,c,F){
    const m=x=>b.kind==='units'?F.number(x)+' 件':F.money(x,c);
    return b.hi==null?(b.includeLo?'不低于 ':'高于 ')+m(b.lo):!b.lo?(b.includeHi?'不高于 ':'低于 ')+m(b.hi):m(b.lo)+' 至 '+m(b.hi)+'（'+(b.includeLo?'含':'不含')+'下界，'+(b.includeHi?'含':'不含')+'上界）';
  }
  function requestedMonths(text,p,previous){
    const values=[],present=Number(p.asOf.slice(0,4)),month=Number(p.asOf.slice(5,7));
    let year=/去年/.test(text)?present-1:/今年/.test(text)?present:/明年/.test(text)?present+1:null;
    if(/本月|这个月|当月实际/.test(text))return [p.asOf.slice(0,7)];
    for(const m of text.matchAll(/(?:(20\d\d)[年./-](\d{1,2})(?!\d)月?|(?<![\d.])(\d{1,2})月)/g)){
      if(m[1])year=+m[1];
      const n=+(m[2]||m[3]);
      if(!Number.isInteger(n)||n<1||n>12)return ['invalid'];
      if(!year&&n===month)return ['ambiguous'];
      const code=String(n).padStart(2,'0');
      const v=year?year+'-'+code:p.months.find(s=>s.endsWith('-'+code));
      if(!values.includes(v))values.push(v||'missing');
    }
    if(values.length===2&&/月(?:到|至|[-—~～])/.test(text)){
      const a=p.months.indexOf(values[0]),b=p.months.indexOf(values[1]);
      if(a>=0&&b>a)return p.months.slice(a,b+1);
    }
    if(values.length)return values;
    const count=text.match(/(?:最近|近|过去)\s*(\d{1,2})\s*个月/);
    if(count&&+count[1]!==12)return +count[1]>0&&+count[1]<=12?p.months.slice(-Number(count[1])):['missing'];
    if(/(?:上|下)(?:个|一)?月|前一月|后一月/.test(text)){
      const last=previous?.when?p.months.indexOf(previous.when):p.months.length;
      return [p.months[last+(/下个月|下一月|下月|后一月/.test(text)?1:-1)]||'missing'];
    }
    return [];
  }
  function answer(q,ctx,prior,sites,scope=null){
    const p=ctx.data._fiveMarkets,F=g.DNSFiveMarkets;
    if(!p||!F)return null;
    const {find,label,number,move,money,pc,priceBand,decision}=F;
    // 美站聚焦与业务布局专题问答（仅响应明确提问美站聚焦/业务布局/Omars/Mbest-US/VOC痛点/欧洲预留，绝不劫持既有 232 条 Track A 与 150 条五类市场断言）
    const uf=ctx.data._usFocus;
    if(uf?.regions?.US){
      const trackAGuard=/\bNOVOO?\b.*(?:20\d{2}[-年./]\d{1,2}|同款|环比|榜单份额|份额|前百|预测|回测|销售额|销额)|选型线索|功能线索|标题提到|竞品销售|商品检索/i.test(q);
      const asksUsFocus=/美站聚焦|业务布局|布局建议|优先做哪|三品牌分工|欧洲预留|接口预留|\bOmars\b|Mbest[- ]?US|\bMBEST\b.*(?:品牌|店铺|美站)|VOC\s*痛点|买家痛点/i.test(q)
        ||(/防丢卡|OWS|开放式/.test(q)&&/美站|美国/.test(q)&&/布局|策略|痛点|优先|怎么做|建议/.test(q));
      if(asksUsFocus&&!trackAGuard){
        const us=uf.regions.US,eu=uf.regions.EU;
        if(/欧洲预留|接口预留|欧洲五站/.test(q)){
          const siteText=Object.values(eu.sites).map(s=>s.name+'站('+s.site+')单类试点 '+s.activationSpec.estimatedCredits.singleCategoryPilot+' 点'+(s.activationSpec.missingNodeDiscovery.length?'，待先发现 '+s.activationSpec.missingNodeDiscovery.map(m=>m.category+'/'+m.leaf).join('、'):'')).join('；');
          return {title:'欧洲五站 · 同构接口预留（0 欧洲积分）',facts:[eu.note,siteText+'。'],refs:['美站聚焦决策.json · '+uf.version],localTopic:true,context:{group:'five',five:prior?.five||{site:'US',group:'bank',tab:'price'},usfocus:{region:'EU',cat:'tag'}},action:['market','usfocus','打开美站聚焦与欧洲预留']};
        }
        if(/\bOmars\b|Mbest[- ]?US|\bMBEST\b|三品牌分工/i.test(q)){
          const own=us.ownBrandMatrix,conf=own.confirmedOwnStore,pend=own.pendingVerifyStore;
          const facts=[
            'MBEST 实测并非美国站消费品牌（brand/keyword 检索 0 命中），而是我司美站主店铺 Mbest-US，承载 '+conf.skuCount+' 款在售 BuyBox（'+number(conf.totalMonthlyUnits)+' 件/月，其中扩展坞基盘占 '+pc(conf.legacyHubSharePct)+'，五大聚焦占 '+pc(conf.focus5SharePct)+'）。',
            'NOVOO：10 款在售于 Mbest-US（Hub 877 件 + 3 款 4.4–4.6★ GaN 仅 74 件 + 2 款 Tag 73 件，其中卡片 B0FLQ5CR1L $16.99 仅 14 件），另有 5 款旧防丢产品断货（4 款卡片 + 1 款标签，其中 4 款 3.7–3.9★、1 款 4.1★）。',
            'Omars：B07QJFWQJT 扩展坞（87 件/月）确认在 Mbest-US 售卖；另有 2 款新品（3-in-1 无线站 B0HDYX1FS5 20 件/月、磁吸线 B0HGG1TWVX）由香港店铺 YISGEN 销售，已单列待核实归属，未并入已确认自有销量。'
          ];
          return {title:'美站聚焦 · NOVOO / Omars / Mbest-US 实测与分工',facts,refs:['Sorftime product_search (US) · 2026-12-29','美站聚焦决策.json · '+uf.version],localTopic:true,context:{group:'five',five:prior?.five||{site:'US',group:'bank',tab:'price'},usfocus:{region:'US',cat:'tag'}},action:['market','usfocus','查看三品牌战场']};
        }
        const catHit=/防丢卡|防丢|tracker/i.test(q)?'tag':/充电器|墙充|充电站|GaN/i.test(q)?'charger':/充电宝|移动电源/i.test(q)?'bank':/耳机|OWS|TWS|耳夹/i.test(q)?'audio':/数据线|雷电|USB4/i.test(q)?'cable':'';
        if(catHit&&us.categories[catHit]){
          const c=us.categories[catHit],d=c.layoutDecision,den=c.denominators,pr=c.pricing,env=c.environment;
          const facts=[
            c.label+'定级【'+d.priorityLabel+'】：'+d.verdict,
            '市场环境（快照 '+c.asOf.snapshot+' / 趋势退货 '+c.asOf.trendAndReport+'）：'+d.marketInference,
            '剪枝与价位口径：完整聚焦分母 '+den.pureFocusRows+' 款 / '+number(den.pureFocusUnits)+' 件（去季节化常态约 '+number(env.seasonality.deSeasonalizedPureUnits)+' 件），包装 wASP $'+pr.packageWeightedAsp+' / 单件折算 $'+pr.perUnitWeightedAsp+'；剪枝核心 '+den.prunedCoreBrandCount+' 品牌留存 '+pc(den.unitRetentionPct)+' 销量。',
            '我司短板与切入：'+d.ownGapDiagnosis,
            'VOC 证据（'+c.vocPainPoints.vocSampleLabel+'）：'+(c.vocPainPoints.topPainPoints.slice(0,3).map(x=>x.brand+' '+x.asin+' '+(x.topicZh||x.topic)+' 负评 '+pc(x.negRatePct)).join('；')||'详见代表款 AI 买家摘要。')
          ];
          return {title:'美站聚焦 · '+c.label+'业务布局',facts,refs:['美站聚焦决策.json · '+uf.version,'2026-12-29 美站专项归档（295 点）'],localTopic:true,context:{group:'five',five:{site:'US',group:catHit==='tag'?'bank':catHit,tab:'price'},usfocus:{region:'US',cat:catHit}},action:['market','usfocus','打开美站聚焦决策页']};
        }
        const summaryFacts=us.focusCategories.map(k=>{
          const c=us.categories[k],d=c.layoutDecision;
          return '【'+d.priorityTier+'】'+c.label+'：'+d.verdict+'（包装 wASP $'+c.pricing.packageWeightedAsp+' / 单件 $'+c.pricing.perUnitWeightedAsp+'）';
        });
        summaryFacts.push('欧洲五站（DE/GB/FR/IT/ES）已按同构接口预留，当前 0 欧洲积分消耗，单国单类试点仅需 15 点即可激活。');
        return {title:'美国站五大聚焦品类 · 业务布局优先级总览',facts:summaryFacts,refs:['美站聚焦决策.json · '+uf.version,'2026-12-29 专项采集 295 积分（仅美站）'],localTopic:true,context:{group:'five',five:prior?.five||{site:'US',group:'bank',tab:'price'},usfocus:{region:'US',cat:'tag'}},action:['market','usfocus','打开美站聚焦与业务布局']};
      }
    }
    if(!/五类市场|五大品类/.test(q)&&/自有品牌|\bNOVOO?\b|NOVOO?|\b(?:WIE|Mbest)\b|USB\s*集线器|笔记本扩展坞|入耳式耳机|贴耳式耳机|开放式耳机|笔记本电源|笔记本充电|充电站|笔电适配器|雷电线|Lightning|平板充电/i.test(q))return null;
    // 防丢卡/防丢器路由护栏：不劫持 Track A（NOVOO、榜单份额、同款环比、选型线索、单品竞品），仅响应五类视角或防丢卡专题询问
    const asksTrackerCard=/防丢卡|防丢器|防丢|定位器|物品查找器|tracker\s*card/i.test(q);
    if(asksTrackerCard){
      const trackAGuard=/\bNOVOO?\b|同款|环比|榜单份额|份额|前百|预测|回测|销售额|销额|选型线索|功能线索|标题提到|竞品销售|商品检索|20\d{2}[-年./]\d{1,2}/i.test(q);
      if(trackAGuard)return null;
      if(/五类|五大|防丢卡|卡片形态|缺口|补采|聚焦/.test(q)||prior?.five){
        // [R2-BLOCKING-5] 先执行跨站与非七站范围护栏，避免静默丢弃第二站点或忽略加拿大等非七站国家
        const outsideSite=q.match(/(?:加拿大|澳洲|澳大利亚|印度站?|巴西站?|墨西哥|新加坡|中东|东南亚|北美)/);
        if(outsideSite)return {title:'需要缩小统计范围',facts:[outsideSite[0]+'不在当前七站研究范围内。当前五类市场覆盖美、英、德、法、意、西、日七站；Track A 防丢卡覆盖美、英、德、法、意、日六站（缺西班牙），不代答未覆盖国家。'],refs:[],stop:true,localTopic:true,context:prior};
        if(sites.length>1||/(?:欧洲|欧盟|全球|全站合计|所有站点?|跨站汇总|跨站)/.test(q))return {title:'需要缩小统计范围',facts:['请按单个站点核对防丢卡与五类市场。美、英、德、法、意、日六站币种与节点独立（西班牙站缺节点），不支持跨站合并；如需查看六站覆盖总览，可单独询问“五类市场防丢卡有数据吗”。'],refs:[],stop:true,localTopic:true,context:prior};
        const gap=p.focusGaps?.tag;
        if(!gap)return {title:'防丢卡 · 数据缺口',facts:['五类市场暂未纳入防丢卡（tag）畅销榜快照，且未找到可核对的 Track A 物品查找器数据。'],refs:[],stop:true,localTopic:true,context:prior};
        const targetSite=sites[0]||'';
        const tot=gap.totals,facts=[];
        facts.push('防丢卡属于公司五大聚焦品类之一，但五类市场（'+p.asOf+'）暂缺 7 站 Top100 榜单快照、西班牙站节点及 US 12 月历史面板（未伪造补数，补采清单见 '+gap.collectionSpecFile+'）。');
        if(targetSite==='ES'){
          facts.push('西班牙站（ES）当前在五类市场和 Track A 竞品销售均缺少物品查找器节点，需先执行阶段 1 目录节点发现后补采。');
        }else if(targetSite&&gap.bySite?.[targetSite]){
          const d=gap.bySite[targetSite];
          facts.push('已核验的 Track A（'+gap.trackAAsOf+'，'+p.sites[targetSite][0]+'站物品查找器节点 '+d.nodeId+'）收录 '+number(d.rows)+' 款 / '+number(d.units)+' 件，其中纯卡片形态防丢卡 '+number(d.cardRows)+' 款（'+pc(d.cardShareRowsPct)+'）/ '+number(d.cardUnits)+' 件（'+pc(d.cardShareUnitsPct)+'）。');
          if(d.topCards?.length)facts.push('该站头部防丢卡样例：'+d.topCards.map(x=>x.brand+' '+x.asin+'（'+number(x.units)+' 件）').join('、')+'。');
        }else{
          facts.push('可核对的 Track A（'+gap.trackAAsOf+'，竞品销售 6 站：'+gap.coveredSites.join('/')+'，缺 '+gap.missingSites.join('/')+'）物品查找器共 '+number(tot.rows)+' 款 / '+number(tot.units)+' 件，其中纯卡片形态防丢卡 '+number(tot.cardRows)+' 款（'+pc(tot.cardShareRowsPct)+'）/ '+number(tot.cardUnits)+' 件（'+pc(tot.cardShareUnitsPct)+'），另有 NOVOO 自有防丢卡 '+number(tot.novooTagItems)+' 款。');
        }
        facts.push('不同采集日与口径（12-27 商品检索 vs 12-28 榜单快照）分开列示，不合并计算。');
        return {title:(targetSite?p.sites[targetSite][0]+'站 · ':'')+'防丢卡 · 覆盖缺口与 Track A 实测',facts,refs:['Track A 竞品销售.json · '+gap.trackAAsOf,'补采清单 · '+gap.collectionSpecFile],localTopic:true,context:{group:'five',five:{site:targetSite||'US',group:'bank',tab:'price'}},action:['market','rivals','查看物品查找器样本']};
      }
      return null;
    }
    const previous=prior?.five,site=sites[0]||previous?.site||ctx.state.five?.site||ctx.state.market?.site||'US';
    const cats=scope?[scope.category]:Object.keys(groups).filter(k=>groups[k].test(q));
    const months=requestedMonths(q,p,previous),when=months.at(-1)||'';
    let band=scope?scope.band:parseBand(q);
    if(!scope&&!band&&!when&&previous?.band&&(!cats.length||cats[0]===previous.group)&&
      (sites.length||/这个价带|该价带|这个区间|这一段|相同区间|同一价|有多少款|这个范围|上面这段|同样价位|同一范围|同一区间|这个价格|刚才这段|多少商品/.test(q))&&
      !/年度|一年|走势|所有价|各价|各有|分别|每段|最新|整体|全部|品牌|同档|主力|安克|绿联|声阔|Anker|UGREEN/i.test(q)){
        band={...previous.band};
    }
    const special=/五[类大]|5大品类|同档|同定位|同量级|相似品牌|跟.{0,9}(?:类似|相像)|定位相近|和我们.{0,3}像|商品池规模|销量区间|销售区间|月内上榜|单款分布|单款中位|价格段|价带结构|类目概况|宏观市场|市场概况|头部选品|头部品牌热销|选品建议|同级品牌|市场画像|分段价格/.test(q);
    const inquiry=/市场|大盘|一年走势|近一年|近12个月|价格带|价位带|畅销款|畅销的|卖得最好|主力价位|怎么选品|头部品牌|品牌动向|选品方向/.test(q);
    const follow=previous&&q.length<100&&
      (sites.length||cats.length||band||when||/加拿大|澳大利亚|巴西|墨西哥|印度站|东南亚|所有站|全站|跨站|欧洲|FBA|发货方式|这几家|这四家|同类|走势|详细|季节|这个|头部|品牌|月销|定价|价位|销量|区间|样本|销售额|充电|排第|对手|选品|接近|供货|怎么选|哪款|代表款|热销|证据|来源|回看|中位|分位|用什么方式|FBA|安克|绿联|Anker|UGREEN|NOVOO|过去|今年|去年|20\d\d/i.test(q));
    if(!scope&&!special&&!(cats.length&&(inquiry||band||when&&(cats.length>1||/品牌|安克|绿联|[a-z]{4,}/i.test(q))))&&!follow&&!(previous&&/有线耳机|澳洲|这四家|其他三|剩下|另外三|哪个月的|发货|月呢|计分|打分|[€£$¥]|美元|日元|欧元|英镑|同档|这些品牌/.test(q)))return null;
    if(!special&&/选型线索|功能线索|标题提到|功能宣称|自带线|磁吸.{0,5}占比|标题里的|哪些规格|标题证据/.test(q))return null;
    if(/B0[A-Z0-9]{8}/i.test(q)||/(?:财报|净利润|营收|股价|佣金|期货|汇率|铜价|运输|天气|公报|招聘|薪资|岗位|预测|回测|气象|台风|海运|空运|原油|雷电线|历史JD|(?:^|[^A-Za-z0-9])[PM]\d+\b)/i.test(q))return null;
    if(!scope&&!previous&&!special&&(/榜单前|前百|前100|对比图|回测|同款|销售额|份额|上架|只看|筛选|销量与|样本中|NOVOO|竞品销售/i.test(q)||prior?.rivalBrands))return null;
    const refusal=(message,title='需要缩小统计范围')=>({title,facts:[message],refs:[],stop:true,localTopic:true,rivalFollow:true,context:prior});
    if(band?.invalid)return refusal(band.invalid);
    if(when==='invalid')return refusal('月份必须是 1 至 12，请同时写明年份。','月份无效');
    if(when==='ambiguous')return refusal('当前的 '+p.asOf.slice(0,7)+' 尚未结束。如果指的是上一个完整年度中的同月，请明确写出 '+p.months[0]+'。','请确认年份');
    if(/同比|去年同月|上年同期|较去年同期/.test(q))return refusal('当前窗口只有连续十二个完整月，缺少对应的上年同月。不能将相邻月份当作同比。','同比基数不足');
    if(/有线耳机|有线耳麦|手表|玩具|游戏机|音箱|手机壳|户外电源|耳放|显示器|冰箱|制冰机|电动牙刷|路由器|移动硬盘|非五类/.test(q))return refusal('该产品不在本次五类研究范围。可以查看充电宝、无线耳机、数据线、扩展坞、充电器（及防丢卡缺口实测）。','未纳入研究范围');
    if(sites.length>1||/(?:欧洲|欧盟|全球|全站合计|所有站点|跨站汇总|中东|加拿大|澳洲|澳大利亚|印度站|巴西站|墨西哥|新加坡)/.test(q))return refusal('请按单个站点核对五类市场。美、英、德、法、意、西、日的类目、币种与样本覆盖不同。');
    if(!cats.length&&!previous&&!/五类|五大品类|5大品类/.test(q))return null;
    if(!scope){
      const rest=!cats.length&&previous?.compare&&/其他.{0,4}(?:品类|类目|三类)|剩下|另外[三两二四]/.test(q);
      const all=!cats.length&&(!previous||/五类市场|五大品类|5大品类|全部五类|这五类/.test(q));
      const resume=!cats.length&&!all&&previous?.compare?.length>1;
      const chosen=rest?F.keys.filter(k=>!previous.compare.includes(k)):all?F.keys:cats.length?cats:resume?previous.compare:[previous?.group].filter(Boolean);
      const explicitRanges=band?.ranges;
      const reuseRanges=!band&&!when&&previous?.ranges?.length&&!/全部|主力|整体|最新|各段|各价带|走势|一年|同档/.test(q)&&
        (!cats.length||cats.every(k=>previous.compare?.includes(k)))&&(sites.length||/这两段|这几段|这两个区间|同样区间|各有多少款/.test(q));
      const ranges=explicitRanges||(reuseRanges?previous.ranges:[band]);
      if(!chosen.length)return refusal('当前没有其余可比较的品类，请指定一个品类。');
      if(chosen.length>1||ranges.length>1){
        if(chosen.length*ranges.length>10)return refusal('请减少一次对比的品类或区间，每次最多列出十组独立读数。');
        if(chosen.length>1&&ranges.length>1&&/分别|各自/.test(q))return refusal('同时提到了多个品类和多个区间，请明确每个品类对应哪个价格段，或分成两次提问。');
        const facts=[],references=new Set(),targets=[],parts=[];
        const past=resume||rest?previous:null;
        const saved=previous?.compare&&previous.compare.length>1&&!cats.length&&!all;
        const selectedNames=Object.keys(supported).filter(k=>supported[k].test(q));
        const plain=!when&&!band&&!reuseRanges&&!past?.when&&!past?.brandKeys?.length&&!selectedNames.length&&
          !/华为|小米|索尼|苹果|飞利浦|全网|全市场|真实|实际|所有商品|上架|份额|全行业|成交|出货|利润|订单|月报|全部价格|原币|季度|上周|本周|今年|去年|时段|历史|时间|日期|多少钱|排名/.test(q)&&
          !/品牌|销售额|金额|实收|同比|退款|毛利|全站总量|销售区间|哪个月|走势|预测|年度|一年|季度|历年|月内上榜|20\d\d|(?:\d+\s*(?:欧元|美元|日元|英镑))|热销|选品|同档|参照|对标|价带|价位|商品|价格段|履约|FBA|声阔|自有|[a-z]{3,}/i.test(q);
        if(plain){
          for(const k of chosen){
            const v=find(p,site,k);
            if(!v)return refusal('该站点没有所需品类的筛选结果，未采用其他站点的资料。');
            facts.push(p.groups[k]+'　'+(v.priceOk?number(v.n)+' 款，预估 '+number(v.units)+' 件，价格中位 '+money(v.prices[2],p.sites[site][1])+'。':'样本覆盖不足，不作比较。'));
            targets.push({label:p.groups[k],state:{site,group:k,tab:'price'}});
          }
          references.add('Sorftime · '+p.asOf+' · 按品类去重的畅销榜');
        }else{
          // 每一组都执行单品类的校验，包括缺月、币种、历史品牌和小样本保护。
          for(const k of chosen)for(const limit of ranges){
            const inherit=past?{group:'five',five:{...past,group:k,compare:null,ranges:null}}:null;
            const item=answer(q,ctx,inherit,[site],{category:k,band:limit});
            if(!item)return refusal('当前资料无法同时核验所选条件，请按站点、品类和区间分别查询。');
            parts.push(item);
            const caption=p.groups[k]+(ranges.length>1?' · '+moneyRange(limit,p.sites[site][1],F):'');
            if(item.stop){
              facts.push(caption+'　'+item.facts.join(' '));continue;
            }
            const info=item.facts.filter(t=>!t.startsWith('样本为第三方预估月销量')&&!t.startsWith('选样会随月份更替')&&
                    !(when&&t.startsWith('可用月份中'))&&!/ 的月内上榜样本近三月较此前三月 /.test(t));
            facts.push(p.groups[k]+'　'+info.join('\n'));
            for(const ref of item.refs)references.add(p.groups[k]+' · '+ref);
            targets.push({label:caption,state:item.context.five});
          }
          if(parts.every(item=>item.stop)){
            const reason=[...new Set(parts.map(item=>item.facts.join(' ')))];
            return refusal(reason.length===1?reason[0]:facts.join('\n'),parts[0].title);
          }
        }
        const first=targets[0].state;
        const state={...first,compare:[...chosen],ranges:ranges.length>1?ranges.map(r=>({...r,currency:p.sites[site][1]})):null};
        if(ranges.length>1)state.band=null;
        if(saved&&!selectedNames.length&&past?.brandKeys?.length&&first.brandKeys?.length)state.brandKeys=first.brandKeys.slice();
        facts.push((chosen.length>1?'不同品类按各自节点分列，不能直接加总。':'')+(ranges.length>1?'各段独立筛选，重叠部分不可累加。':'')+'销量为 Sorftime 样本预估，不代表全站或店铺实收。');
        return {title:p.sites[site][0]+'站 · '+(chosen.length===F.keys.length?'五类市场':chosen.length>1?'分品类查看':p.groups[chosen[0]]+' · 分区间查看'),
          facts,refs:[...references],localTopic:true,context:{group:'five',five:state},fiveTargets:targets,action:['market','five','查看分项依据']};
      }
    }
    const category=cats[0]||previous?.group;
    if(!category)return refusal('请先选充电宝、无线耳机、数据线、扩展坞或充电器中的一类。');
    const r=find(p,site,category),c=p.sites[site][1];
    if(!r)return refusal('没有该站点和品类的合格样本。');
    if((/全网|市场总量|全站总量|整个亚马逊|真实市占|所有商品的|全市场销量|全行业|净额|毛利|亚马逊自有|全品类|市场总规模|全市场份额/.test(q)))return refusal('现有资料是可复核的商品样本，不能据此推算全站总量、全品类销量、真实份额或企业利润。','样本范围有限');
    if(/销售额|销额|收入|金额|订单量|回款|实际卖出|实绩|真实销量/.test(q))return refusal('五类市场只提供价格和销量分布。若要查第三方样本金额，请在“竞品销售”中选同一站点和细类。实收仍需订单和结算资料。','所需口径不同');
    const askPeer=/同档|参照|同定位|同级品牌|同规模|相近|类似|相像|相似|对标|和我们.{0,3}像|可比品牌/.test(q);
    const askBrand=/头部|品牌|哪款|选品方向|卖得最好|代表款|畅销|热销|安克|绿联|声阔|UGREEN|Anker|NOVOO|Soundcore/i.test(q);
    const askHistory=/走势|一年|个月|月内上榜|旺季|淡季|较此前|环比|趋势|季节|历年|20\d\d/.test(q);
    const askPrice=/价格段|价位|价格带|区间|中位|价带|价钱|定价|价格|分布/.test(q);
    const inventory=[...r.brands,...r.extras,...r.peer.rows,...(r.peer.own?[r.peer.own]:[])];
    const named=Object.keys(supported).filter(k=>supported[k].test(q));
    for(const v of inventory)if(v.label.length>1&&q.toLowerCase().includes(v.label.toLowerCase())&&!named.includes(v.label))named.push(v.label);
    const scopeKeys=previous?.brandKeys||[];
    const previousRec=previous&&find(p,previous.site,previous.group);
    if(previousRec){
      for(const v of [...previousRec.peer.rows,...previousRec.brands,...previousRec.extras]){
        if(v.label.length>1&&q.toLowerCase().includes(v.label.toLowerCase())&&!named.some(s=>s.toLowerCase()===v.label.toLowerCase()))named.push(v.label);
      }
    }
    const wantsAll=/各品牌|所有品牌|头部品牌|整个品类|整个市场|换回品类|品类整体|市场概况|全部品牌|同类市场|大盘/.test(q);
    const carry=previous&&!wantsAll&&!askPeer&&!band&&!/全类|不看品牌|换个话题/.test(q);
    const explicitFive=/五类市场|五大品类/.test(q);
    const names=named.length?named:carry&&!explicitFive&&(!cats.length||category===previous.group)?scopeKeys:[];
    const month=when||(!askHistory&&!askPrice&&!askPeer&&!wantsAll&&!band&&!explicitFive&&previous?.when&&(!cats.length||category===previous.group)?previous.when:'');
    const hasFulfillment=/FBA|FBM|配送方式|发货方式|亚马逊配送|卖家配送|谁发货|谁配送|自行发货|自发货|履约方式/i.test(q);
    const isCandidate=names.length&&r.peer.rows.some(v=>names.some(n=>n.toLowerCase()===v.label.toLowerCase()));
    const scoreQuestion=/怎么(打|计|评)分|评分依据|权重|怎么算|为什么相似|相近分|如何判断|按什么选|怎么挑/.test(q);
    const mode=month?'history':band?'price':askPeer||isCandidate||((hasFulfillment||scoreQuestion||/这几家|这四家|这几款/.test(q))&&previous?.tab==='peer')?'peer':askHistory?'history':askBrand||named.length?'brands':askPrice?'price':previous?.tab||'price';
    const facts=[],refs=['Sorftime · '+p.asOf+' · '+p.sites[site][0]+'站 · '+p.groups[category]+' · 节点 '+r.nodes.map(x=>x.id).join('、')];
    const note='样本为第三方预估月销量，不代表整个站点或店铺经营实绩。';
    const context={site,group:category,tab:mode,brandKeys:names,when:month,months:months.length?months:(month?[month]:[]),band:band?{...band,currency:c}:null};
    const report=title=>({title:label(p,r)+' · '+title,facts:[...facts,note],refs,localTopic:true,context:{group:'five',five:context},action:['market','five','回到对应分析']});
    if(/哪个月的|哪天的|什么日期|资料日期|数据日|哪天采|几号采|数据时间|数据是几月|样本是哪/.test(q)){
      facts.push('当期榜单采集日 '+p.asOf+'，同档参照来自 '+r.peer.asOf+' 的'+r.peer.pool+'。完整月窗口为 '+p.months[0]+' 至 '+p.months.at(-1)+'，不能把榜单的近月估量当作当月结算。');return report('日期与口径');
    }
    const currency=/美元|美金|usd|\$/i.test(q)?'USD':/日[元圆]|jpy|¥/i.test(q)?'JPY':/欧元|eur|€/i.test(q)?'EUR':/英镑|gbp|£/i.test(q)?'GBP':/人民币|cny/i.test(q)?'CNY':'';
    if((band?.currency&&band.kind!=='units'&&band.currency!==c)||(currency&&currency!==c)){
      return refusal(p.sites[site][0]+'站价格标记为 '+c+'。不能把其他币种的区间直接套入。请给出本站原币价格范围。','原币范围需要确认');
    }
    const unknownToken=(q.replace(/\b(?:US|JP|DE|ES|IT|FR|GB|UK|AMAZON|SORFTIME|FBA|FBM|USD|JPY|GBP|EUR|TWS|ASIN|USB|HDMI|Google)\b/ig,'').match(/[a-z][a-z0-9-]{2,}/ig)||[]).filter(s=>!names.some(v=>v.toLowerCase().includes(s.toLowerCase())));
    if(unknownToken.length&&!/\b(?:power bank|earbuds|charger|apple|headphones?)\b/i.test(q)&&/销量|趋势|热销|月销|哪款|品牌|参照|只看|发货|配货|销售/.test(q))return refusal('当前摘要没有确认 '+unknownToken.join('、')+' 的同站商品。请到竞品销售核对该品牌或商品。','无法确认指定品牌');
    if(/海能|奥海|小米|华为|苹果|三星|佳禾|飞利浦|索尼|戴尔|西数|其他品牌|某品牌|虚构品牌/.test(q)&&!named.length)return refusal('五类摘要目前不能确定该指定品牌的可比记录。请从竞品销售按品牌核对。');
    if(/今年全年|去年全年|全年合计|近两年|今年以来|去年同期|去年全|季度|20\d{2}年(?:度|全年|的|合计)|最近一周|上周|本周/.test(q)&&!when)return refusal('当前支持完整自然月和单次榜单样本，不能拿当期榜单代替所问的年度、季度或周。');
    if(months.some(x=>!p.months.includes(x))||month&&!p.months.includes(month))return refusal('完整月窗口为 '+p.months[0]+' 至 '+p.months.at(-1)+'。当前月尚未结束，超出窗口的月份不以其他时段代替。','指定月份暂不可用');
    if(month&&/哪款|哪一款|最好的产品|热销款|代表款|卖得最好|销量最高的产品|哪个型号|ASIN/i.test(q))
      return refusal('该月只保留可核对的品类及品牌汇总，不能把当期走量款当成该月畅销款。请改查该月品牌销量或当期代表款。','缺少当月单款排名');
    if(month&&(hasFulfillment||scoreQuestion||askPeer))return refusal('指定月份缺少逐款履约与同档对照资料。可以先查当月品牌销量，再查当期商品。','缺少所问月份的资料');
    if(month&&(band||askPrice||/定价|多少钱|什么价格/.test(q)))return refusal('历史榜单仅按月计算销量。当前页面价不能替代指定月份的成交价，暂不提供历史价带。');
    if(band){
      if(band.kind==='units'&&r.n!==r.priceN)return refusal('这一组有缺价商品，现有逐款分布仅覆盖有价样本。请核对完整商品表后再按销量件数筛选。','件数筛选证据不足');
      if(!(band.lo>=0&&Number.isFinite(band.lo)&&(band.hi==null||band.hi>band.lo)))return refusal('价格上界应高于下界，请用站点原币指定价格范围。');
      if(named.length||/单品|这个品牌|该品牌|他们|这几家|同档|定位相近|相似品牌/.test(q))return refusal('自定义价带基于本站整个品类的可用商品，无法在这个价带内重新拆分指定品牌。');
      if(!r.samples?.length)return refusal('当前资料缺少逐款有效价格和销量，无法计算指定区间。');
      const v=bandStats(r,band),text=(band.kind==='units'?'单款预估月销量':'')+moneyRange(band,c,F),range=v.dist.map(number);
      const bandTitle=band.kind==='units'?'按销售件数筛选':'指定价带';
      if(!v.n){facts.push(text+' 没有合格的有价样本，不能由此判定没有需求。');return report(bandTitle)}
      facts.push(text+' 有 '+v.n+' 款，预估 '+number(v.sum)+' 件，占 '+number(r.pricedUnits)+' 件有价样本的 '+pc(v.sum/r.pricedUnits*100)+'。');
      facts.push('单款月销量最少 '+range[0]+' 件，最多 '+range[4]+' 件，中位 '+range[2]+' 件。中间一半在 '+range[1]+' 至 '+range[3]+' 件。');
      if(v.n<p.quality.minBin||!r.priceOk)facts.push((v.n<p.quality.minBin?'少于 '+p.quality.minBin+' 款。':'')+'覆盖或款数不足，只适合逐款核实。');
      refs.push(band.kind==='units'?'在本站同类有正销量的商品中按件数筛选。':'按原币最小单位重新筛选，销量分位数使用线性插值。');
      return report(bandTitle);
    }
    if(!month&&!named.length&&/([0-9]+(?:\.[0-9]+)?)(美元|美金|欧元|英镑|日元)|[€£$¥]\s*\d/i.test(q))return refusal('请说明价格上下界，例如“40 到 60 美元”或“低于 25 美元”。不会用最畅销价格段代答。');
    if(scoreQuestion){
      facts.push('通过形态检查后，再比较销量、在样本里的款数、价格中位、细类结构和第三方卖家占比。权重分别为 '+['volume','range','price','mix','route'].map(k=>p.weights[k]).join('、')+'。');
      facts.push('前三项比较较小值与较大值的比例。细类比较各细类款数占比的重合度，销售方式比较已知卖家中第三方占比差。缺失维度不补值，归一后乘以 0.5 加可用权重比例的一半。');
      facts.push(r.peer.rows.map(v=>v.label+' '+v.score+' 分（可用权重 '+v.weight+'%）').join('、')+'。');
      context.tab='peer';return report('相近分依据');
    }
    if(hasFulfillment){
      const chosen=names.length?names.map(v=>inventory.find(o=>o.label.toLowerCase()===v.toLowerCase())).filter(Boolean):previous?.tab==='peer'?r.peer.rows:r.brands.slice(0,3);
      if(!chosen.length)return refusal('当前样本没有所指品牌的商品履约依据。');
      for(const b of chosen){
        const t=b.products[0],x=t.check;
        const v=x?.fba===true?'购物车卖家使用 FBA':x?.fba===false?'购物车卖家未标记为 FBA':'没有 FBA 证据';
        facts.push(b.label+'　'+t.asin+' · '+v+'。'+(x?x.date+' 复核，销售方为 '+x.store+'。':''));
        if(x)refs.push('商品详情 · '+t.asin+' · '+x.ref);
      }
      facts.push('只对应所列单品的当次购物车卖家，不能代表整个品牌的发货方式。');return report('履约证据');
    }
    if(mode==='history'&&names.length){
      if(!r.history)return refusal(p.sites[site][0]+'站只有类目节点的月度趋势，不能替代 '+names.join('、')+' 的品牌月销量。','缺少品牌月度证据');
      for(const name of names){
        const k=name.toLowerCase();
        const flow=r.brands.find(b=>b.label.toLowerCase()===k)?.trend||r.history.brands?.[k];
        const index=month?p.months.indexOf(month):p.months.length-1;
        if(!flow){facts.push(name+' 在本次摘要没有可核的逐月品牌样本。');continue}
        for(const selected of (months.length?months:[p.months[index]])){
          const value=flow[p.months.indexOf(selected)];
          facts.push(name+' · '+selected+'　'+(value==null?'没有有效的同品牌上榜正值，不能记为零。':'月内上榜商品预估 '+number(value)+' 件。'));
        }
        if(!month)facts.push(p.months[0]+' 至 '+p.months.at(-1)+' 逐月为 '+flow.map(v=>v==null?'缺':number(v)).join(' / ')+' 件。');
      }
      refs.push('category_products · 按完整月、站点、品牌和品类重新取样，不补零');return report('品牌月度销量');
    }
    if(mode==='peer'){
      const a=r.peer;facts.push(F.basisText[a.basis]+'。使用 '+a.asOf+' 的'+a.pool+'。');
      if(a.ref)facts.push('比较基准为 '+number(a.ref.n)+' 款、'+number(a.ref.units)+' 件。'+(a.basis==='same'?'基准来自 NOVOO 在本细分市场的记录。':'仅供初筛，不能据此认定企业规模相当。'));
      const chosen=names.length?a.rows.filter(v=>names.some(k=>k.toLowerCase()===v.label.toLowerCase())):a.rows;
      if(names.length&&!chosen.length)return refusal('同档参照中没有 '+names.join('、')+' 在当前站点的可用记录。','指定品牌无可比证据');
      for(const v of chosen){
        const t=v.products[0];facts.push(v.label+'　'+number(v.n)+' 款、'+number(v.units)+' 件，相近分 '+number(v.score)+'。代表款 '+t.asin+'，'+F.shape(t)+'，预估 '+number(t.units)+' 件。');
      }
      if(!a.rows.length)facts.push('样本不足，暂无可列的同档品牌。');
      refs.push('按同站可用的销量、款数、价格、细类、第三方卖家比例核对。未计分项见同档参照页。');
      return report('同档参照');
    }
    if(mode==='brands'){
      const ask=[...names];
      if(/更合适|外销|应该做什么|建议开发|做哪款|适合我们|适合我司/.test(q)){
        facts.push(decision(p,r));facts.push('下面列出可供拆样的商品。缺少本厂成本、起订量和实际售后资料，无法单凭畅销榜确认哪个型号有利润。');
      }
      const known=[...r.brands,...r.extras,...(r.peer.own?[r.peer.own]:[])];
      for(const v of known)if(v.label.length>1&&q.toLowerCase().includes(v.label.toLowerCase())&&!ask.includes(v.label))ask.push(v.label);
      if(!ask.length&&/(?:小米|苹果|海能|奥海|佳禾|华为|三星|飞利浦|戴尔|小熊|某品牌|未知品牌|不存在品牌|[A-Za-z]{3,})/i.test(q.replace(/Sorftime|Amazon|ASIN|FBA/ig,'')))return refusal('当前五类摘要无法确认指定品牌。请到竞品销售中按商品或品牌核实，避免用头部榜单代替指定对象。');
      const brands=ask.length?ask:r.brands.slice(0,3).map(x=>x.label);
      for(const n of brands){
        const b=known.find(v=>v.label.toLowerCase()===n.toLowerCase());
        if(!b){facts.push(n+' 在这份摘要中没有可核对数据，不能按零计算。');continue}
        const t=b.products[0],where=b.rank?'榜单样本 '+p.asOf:'独立商品检索 '+r.peer.refDate;
        facts.push(n+' · '+where+'　'+b.n+' 款，预估 '+number(b.units)+' 件。走量款 '+t.asin+'，'+F.shape(t)+'，'+number(t.units)+' 件'+(t.price!=null?'，'+money(t.price,c):'，价格待核')+'。');
        if(b.change!=null)facts.push(n+' 的月内上榜样本近三月较此前三月 '+move(b.change)+'。');
        refs.push(n+' · '+where+' · '+t.evidence+' · 行 '+t.row);
      }
      if(ask.includes('Anker')&&category==='audio')facts.push('Soundcore 按其页面品牌单列，不与 Anker 合并。');
      return report('头部与走量款');
    }
    if(mode==='history'){
      const h=r.history,target=month;
      if(target&&!p.months.includes(target))return refusal('只展示 '+p.months[0]+' 至 '+p.months.at(-1)+' 的完整月份。当前月不参与趋势比较。');
      if(months.length>1){
        if(!h)return refusal('本站只有分节点的前百趋势。请指定单一月份核对，不能直接合并不同节点。');
        for(const m of months){const row=h.rows[p.months.indexOf(m)];facts.push(m+'　'+row[2]+' 款，'+(row[1]==null?'缺少合格读数。':'月内上榜预估 '+number(row[1])+' 件。'))}
        refs.push('category_products · 每月重新筛选，按同一站点和品类去重。');return report('按月分列');
      }
      if(!h){
        facts.push('本站没有覆盖所有细类的月内上榜明细。以下为各节点的前百样本，分开列示。');
        for(const node of r.nodes){const i=target?p.months.indexOf(target):p.months.length-1;facts.push(p.labels[node.leaf]+' · '+p.months[i]+'　'+(node.curve[i]!=null?number(node.curve[i])+' 件':'缺有效值')+'。')}
        if(category==='audio')facts.push('耳机节点可能含有线产品，不能当作纯无线销量。');
      }else{
        const positive=h.rows.filter(z=>z[1]>0),peak=[...positive].sort((a,b)=>b[1]-a[1])[0];
        const m=target?h.rows.find(m=>m[0]===target):h.rows.at(-1);
        facts.push(p.months[0]+' 到 '+p.months.at(-1)+'，逐月取当月曾上榜的合格商品。'+m[0]+' '+m[2]+' 款，'+(m[1]==null?'销量证据不足。':number(m[1])+' 件。'));
        if(peak)facts.push('可用月份中 '+peak[0]+' 最高，为 '+number(peak[1])+' 件。近三月合计较此前三月 '+move(h.change)+'。');
        facts.push('选样会随月份更替。只有一个年度窗口，不能由此认定每年都会出现同样旺季。');
      }
      refs.push('完整月 · '+p.months[0]+' 至 '+p.months.at(-1)+' · '+(h?'category_products 区间查询':'category_trend 各自节点'));
      return report('近十二个完整月');
    }
    if(!r.priceOk||r.main==null){const miss=r.state['缺销量']||0;facts.push('当前 '+r.raw+' 行中，'+miss+' 行缺少正销量。清洗后正销量覆盖 '+pc(r.n/(r.n+miss||1)*100)+'，有价款覆盖 '+pc(r.priceN/(r.n||1)*100)+'。样本未达到稳定判别主力价带的条件。');return report('样本覆盖待核')}
    const wantsAudioFocus=category==='audio'&&r.focusSlice&&/\b(?:tws|ows)\b|真无线|开放式|耳夹/i.test(q)&&!/全类|全部耳机|头戴|贴耳/.test(q);
    if(wantsAudioFocus){
      const fs=r.focusSlice;
      if(fs.incomplete&&fs.incompleteNote)facts.push(fs.incompleteNote);
      facts.push(fs.label+'：纳入 '+fs.n+' 款（占本类 '+pc(fs.shareOfGroupN)+'），预估 '+number(fs.units)+' 件（占本类 '+pc(fs.shareOfGroupUnits)+'）。');
      if(fs.prices)facts.push('等权中位价 '+money(fs.prices[2],c)+'，量权均价 '+money(fs.weightedAsp,c)+'，量权中位价 '+money(fs.weightedMedianPrice,c)+'（原币整套包装价）。');
      if(fs.priceOk&&fs.main!=null){
        const fb=fs.bands[fs.main];
        facts.push('聚焦主力价带为 '+priceBand(fb,c)+'（'+fb.n+' 款，占聚焦有价销量 '+pc(fb.share)+'，单款中位 '+number(fb.range[2])+' 件）。');
      }else facts.push('聚焦切片样本或价格覆盖有限，暂不单独判定主力价位。');
      if(fs.boneConduction)facts.push('骨传导单独列示：'+fs.boneConduction.n+' 款 / '+number(fs.boneConduction.units)+' 件（占本类 '+pc(fs.boneConduction.shareOfGroupUnits)+'），未混入上述 TWS+OWS 读数。');
      refs.push('细分形态聚焦切片 · 按标题与节点隔离头戴/贴耳、颈挂与睡眠耳机。');
      return report('聚焦 TWS/OWS');
    }
    const b=r.bands[r.main];
    facts.push('本次纳入 '+r.n+' 款，预估 '+number(r.units)+' 件。有价 '+r.priceN+' 款，等权中位价 '+money(r.prices[2],c)+(r.weightedAsp!=null?'（量权均价 '+money(r.weightedAsp,c)+'，量权中位 '+money(r.weightedMedianPrice,c)+'）':'')+'。');
    facts.push(F.priceText(r,p)+'，该段有 '+b.n+' 款。单款月销量中位 '+number(b.range[2])+' 件，中间一半在 '+number(b.range[1])+' 至 '+number(b.range[3])+' 件。');
    if(r.qualityScorecard&&r.qualityScorecard.purityFocusPctUnits<95){
      const extraNote=r.focusSlice?.incomplete&&r.focusSlice?.incompleteNote?' '+r.focusSlice.incompleteNote:'';
      facts.push('纯度提示：聚焦形态占本类销量 '+pc(r.qualityScorecard.purityFocusPctUnits)+'（按款 '+pc(r.qualityScorecard.purityFocusPctN)+'）。'+extraNote);
    }
    if(/各段|各价|各有|各多少|每段|每档|各档|各个|分别|所有价|每个|详细|全部|分段|逐段/.test(q))for(const a of r.bands)facts.push(priceBand(a,c)+'　'+a.n+' 款，'+number(a.units)+' 件'+(a.n?'，单款中位 '+number(a.range[2])+' 件':'')+'。');
    facts.push(decision(p,r));refs.push('有价样本 '+number(r.pricedUnits)+' 件。价格段含下界、不含上界，按整条刊登包装计算。');
    return report('市场与价带');
  }
  g.DNSFiveLookup=Object.freeze({answer,parseBand,bandStats,moneyRange,requestedMonths});
})(window);
