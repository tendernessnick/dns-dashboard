/* 从受控快照检索和计算。语言模型只读有明确来源的证据句，不能接触用户在工具中输入的业务值。 */
(function(global){
  'use strict';
  const U=global.DNSWorkbenchUI,F=global.DNSForecast;
  const {num,med,pct}=U;
  const HR={安克创新:'P83',奥海科技:'P266',佳禾智能:'P267',海能实业:'P268',绿联科技:'P269'};
  const comp=Object.keys(HR);
  const unsupportedMarkets=[];
  if(typeof Intl.DisplayNames==='function'){
    const regionName=new Intl.DisplayNames(['zh-CN'],{type:'region',fallback:'none'});
    for(let i=0;i<676;i++){
      const id=String.fromCharCode(65+Math.floor(i/26),65+i%26);
      if(['US','GB','DE','FR','IT','ES','JP','EU','CN','UN','ZZ','XA','XB','EZ'].includes(id))continue;
      try{const title=regionName.of(id);if(title&&title.length>=2&&!/地区|联合国/.test(title)&&!['英国','法国','美国','德国','意大利','西班牙','日本','欧洲联盟'].includes(title))unsupportedMarkets.push(title)}catch{}
    }
  }
  const pct2=v=>num(v,2,'%'),money=v=>num(v/1e8,2,' 亿元'),units=v=>num(v,0,' 件');
  function result(title,facts,refs=[],extra={}){
    return {title,facts:facts.filter(Boolean),refs:refs.filter(Boolean),...extra};
  }
  const stop=(why,next,action)=>result('需要补充依据',[why,next],[],{stop:true,action});
  const clean=s=>String(s||'').replace(/[\x00-\x1f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,230);
  // 对名称不明的提问先做范围确认。不能因为不认识某个品牌或公司就回退到整类或五家总量。
  function unresolved(q,kind){
    let s=q.toLowerCase().normalize('NFKC');
    if(kind==='market'){
      for(const r of Object.values(countries))s=s.replace(new RegExp(r.source,'gi'),' ');
      for(const [r] of subkeys)s=s.replace(new RegExp(r.source,'gi'),' ');
      s=s.replace(/笔记本|便携式?|手机|无线|有线|蓝牙|充电|平板|物品|兼容|适配器|快充|消费电子|产品|配件|亚马逊|市场|份额|市场占有率|占有率|销量|销售|占比|占了|估量|销售额|销额|出货量|出货|类目|品类|细分|大类|子类|全站|站点|各站|整站|七站|美洲|北美|欧洲|欧盟|海外|对标|在榜|榜单|月度|月销|件数|估计|估算|相对|回升|下滑|涨跌|旺季|淡季|趋势|走势图|走势|增长|变化|变动|环比|同比|涨幅|降幅|头部|领先|品牌|龙头|排名|集中度|分布|近月|完整|自然|公开|前百|第几|节点|分母|分页|扩展|商品|长尾|周度|品牌|历史|样本|父体|合并|去重|覆盖率|覆盖|缺失|均价|平均|单价|原币|美元|英镑|欧元|日元|人民币|美金|份额|售价|金额|下跌|下降|涨了|持平|基线|保守|乐观|误差|偏差|预测|提前|下月|预计|估计|预估|推算|回测|区间|置信|未来|模型|试算|参考量|留出|验证|效果|建议|原因|目标|比较|对比|对照|哪个|哪些|结果|波动|是否|超过|有效|数据|样本|最新|数量|总数|日均|今年|去年|明年|同期|本期|上期|当前|这个|那个|现在|最近|跨站|靠前|前五|前十|前三|第一|分别|多少钱|排名|环比|销售量|多少件|上月|正值|近几|低于|详细|分析|差异|一共|合计|占多少|价格带|指数|公开|市场|月报|商品池|头戴|入耳|开放式|耳夹|降噪|包耳式|便携|数据|耳塞|壁式|查找器|主流|最好|排行|多大|有没有|多少|哪里|平均|总计|未来|最强|说明|一下|对比|对照|能不能|同一|从前|几个|单位/g,' ');
    }else{
      s=s.replace(/上市公司|半年度报告|年度报告|半年报|年度|季度报告|半年|年报|中报|财报|报表|业绩|报告|分部|产品|营收|营业收入|收入|成本|经营|运营|业务|营业|利润|毛利率|毛利|净利率|净利|归母|扣非|销售|研发|财务|费用率?|营业|管理|现金流量|现金流|现金|净额|人效|人均|效率|员工|在职|期末|学历|教育|技术|人员|人数|总数|结构|占比|比例|合并|主营|报告期|年末|同比|上年同期|对比|比较|各家|五家|同业|同行|这家|公司|企业|增长|下降|变化|情况|趋势|分别|最高|最低|表现|排行|排名|第一|资金|主要|来源|贡献|原因|解释|如何|多少|哪个|哪些|最好|指标|分析|增加|减少|这份|前者|后者|是否|百分点|含义|举例|列出|逐项|逐家|明细|同时|营业额|以及|全部|产品线|各项|详细|看板|最新|按年|期间|科目|盈利|情况|速度|人数|对照|构成|为什么|最近|摘要/g,' ');
    }
    s=s.replace(/帮我|给我|我想|想看|请问|查看|看看|看下|请看|一下|查询|可否|告诉我|还要|能否|可以|怎么|怎样|如何|支持|回答|解释|什么|哪家|是多少|是多少|整理|查找|总结|请列|需要|显示|是不是|合计|数据|依据|范围|区别|咨询|想了解|了解|我想知道/g,' ');
    return s.replace(/[\d年月日周天一二三四五六七八九十百千万亿的与和或比及在是到从看按为个家算占约为各多高低少前后般量额总最有几次款件产品类数年本近上下对这你我它请了那呢吗吧啊么时点值站区能会只来]/g,' ').match(/[\u4e00-\u9fff]{2,}/)?.[0];
  }
  const lower=s=>String(s||'').normalize('NFKC').trim().toLowerCase().replace(/[\s·，。、（）()？?!！\-_/]+/g,'');
  const heading=(s,n)=>s.length>n?s.slice(0,n)+'…':s;
  const hit=(s,t)=>lower(s).includes(lower(t));
  function calendarWords(value){
    const months=['','一','二','三','四','五','六','七','八','九','十','十一','十二'];
    const yearDigits='〇一二三四五六七八九';
    return value.replace(/(?:前一月|上一月|往前一月|往前推一月|再前一个月)/g,'上个月').replace(/(?:后一月|下一月|往后一月)/g,'下个月')
      .replace(/[二][〇零][一二三四五六七八九〇零]{2}(?=年)/g,s=>Array.from(s,c=>c==='零'?'0':String(yearDigits.indexOf(c))).join(''))
      .replace(/(?<![一二三四五六七八九十百\d])(?:十二|十一|十|一|二|三|四|五|六|七|八|九)(?=月)/g,s=>String(months.indexOf(s)))
      .replace(/往前(?:推)?一个月|前移一个月|再往前一月|上一月份|上一个月/g,'上个月')
      .replace(/往后(?:推)?一个月|后移一个月|下一月份/g,'下个月');
  }
  const subkeys=[
    [/雷电线|雷电连接线|thunderbolt.{0,3}(cable|线)/i,'thunderbolt'],[/lightning|苹果线/i,'lightning'],[/多设备充电站|充电站/,'station'],
    [/笔记本.{0,3}(电源|充电)|电脑充电/,'laptop'],[/平板.{0,3}(电源|充电)/,'tablet'],[/移动电源|充电宝|power\s*bank/i,'bank'],
    [/集线器|\bhubs?\b|usb\s*hub/i,'usb_hub'],[/拓展坞|扩展坞|扩充坞|dock(?:ing)?/i,'dock'],[/墙充|充电头|充电器|氮化镓|charger/i,'wall'],
    [/数据线|充电线|线材|usb.?cable/i,'usb'],[/开放式|骨传导|耳夹式/,'open_ear'],[/入耳式|耳塞|真无线|tws/i,'in_ear'],
    [/头戴|包耳式/,'over_ear'],[/贴耳/,'on_ear'],[/降噪耳机/,'anc'],[/蓝牙耳机/,'bluetooth'],[/耳机|earbuds?|headphone/i,'in_ear'],[/防丢|查找器|定位标签|tracker/i,'tag']
  ];
  const countries={US:/美国|美站|美区|美亚|美版|\bUS\b/i,GB:/英国|英站|英区|英亚|\b(?:GB|UK)\b/i,DE:/德国|德站|德亚|德区|\bDE\b/i,FR:/法国|法站|法亚|法区|\bFR\b/i,IT:/意大利|意站|意亚|\bIT\b/i,ES:/西班牙|西站|西亚马逊|\bES\b/i,JP:/日本|日区|日站|日亚|\bJP\b/i};
  function getCompanies(q){return comp.filter(x=>q.includes(x.slice(0,2)))}
  function getSites(q){return Object.entries(countries).filter(([,r])=>r.test(q)).map(([c])=>c)}
  function recentQuestion(s){return /预测|预估|下月|下个月|下一个|下一完整月|未来|回测|误差|展望|下季|走势|趋势|预计|将会/.test(s)}
  function seriesLabel(ctx,pid){
    const m=ctx.payload.directory.series[pid];return (m?m[0]:pid);
  }
  function infer(q,scope,ctx,prior){
    if(scope!=='all'&&scope!=='page')return scope;
    if(/招聘|岗位|职位|挂牌|BOSS|薪酬|薪资|月薪|薪数|智联|猎聘|在招|职缺|校招|候选人|求职者|(?:历史|本批|这条|职务)\s*JD|JD\s*(?:职责|摘要|详情|内容)/i.test(q))return 'hr';
    if(/海运公报|天气|海浪|气象|风力|台风|封港|航路|浪高|海况|纽约港|洛杉矶港|海区|目的港预警|港口预报|海运预报|公报到几|横滨海区|(?:纽约|旧金山|洛杉矶|长滩|横滨).{0,4}海运/.test(q))return 'weather';
    if(/销量|销售额|销额|品牌份额|市占率|亚马逊|sorftime|softtime|novoo?|各站|榜单估量|B0[A-Z0-9]{8}|价格带|价格分布|功能线索|功能宣称|近半年上架|新品份额|选型线索|挂牌价指数|同款环比|同款变化|同父同款/i.test(q)&&!/下单|订单|锁单|出货量/.test(q))return 'market';
    if(/人均(?:产值|产出|利润|营收)|人效计算/.test(q)&&!getCompanies(q).length&&!/同业|年报|哪家|五家/.test(q))return 'tools';
    if(/财报|年报|中报|半年报|半年|净利|归母|经营现金|利润|在职员工|员工人数|技术人员|人效|研发人员|人员结构|学历占比|营业收入|营收|毛利|费用率|研发费|销售费|财务费用|管理费用/.test(q)&&!/(销量|新品|订单|实收)/.test(q))return 'reports';
    if(/锁单|下单|交期|提交单|货期|订单|利润测算|人均产值|汇率换算|多少人民币|在途|库存|库存周转天数|备货|补货|签收率/.test(q))return 'tools';
    if(/存储芯片|DRAM|NAND|DDR[45]|欧元区零售|航空货运需求|腕戴设备出货/i.test(q))return 'metrics';
    if(/\b[PpMm]\d{1,4}\b|汇率|人民币|美金|美元指数|美指|DXY|DINIW|Qi2|美元中间价|(?:USD|EUR|GBP)\s*\/?\s*(?:CNY|CNH)|欧元区.{0,3}零售|欧元兑|英镑兑|沪金|黄金|沪银|白银|铜价|锡价|伦铜|沪铜|LME铜|铝价|PVC|拉丝级|原油|运价|SCFI|制造业|CPI|PMI|通胀|利率|关税|宏观|出货量/i.test(q))return 'metrics';
    if(/竞品销售|热销款|走量款|卖多少|哪款卖|主力款|销量|月销|销售额|卖了多少件|卖出多少件/i.test(q))return 'market';
    if(/评测|拆解|设计|用户反馈|标准|法规|新闻|公告|新品|众筹|产品验证|评论|差评|口碑|投诉/.test(q))return 'content';
    if(subkeys.some(([test])=>test.test(q))||/销量|市场份额|市占|品类|NOVO|销量额|Anker|UGREEN|亚马逊|品牌|热销|销售额|销额|榜单|Sorftime/i.test(q))return 'market';
    if(prior?.group&&(/呢|相比|上次|再说|继续|还有|换成|那|这些|它|误差|风险|为什么|来源|哪个|对比/.test(q)||/^(?:改成|改为|换成|换到|再看|换|上个月|上月|下个月|下月|\d{1,2}月$)/.test(q)))return prior.group;
    if(recentQuestion(q))return 'market';
    return 'content';
  }
  // 订单成交、卖家结算、退款后净额和样本估计必须分开。此判断早于续问和默认榜单。
  function needsShopRecords(query){
    const s=query.replace(/\s+/g,'');
    if(/实收资本|实缴资本|实收股本/.test(s)&&!/店铺|门店|商家|电商|卖家/.test(s))return false;
    const receipt=/实收|实付|实际到账|到账|到手(?:金额|收入|多少|款)|回款|货款|收款|打款|结算(?:单|金额|款|净额|收入|数据|到手)|卖家后台|店铺后台|平台后台|净收入|出库实绩|实绩|实销|真实订单|净(?:销|件数|订单|出货|成交|收益|回款|入账)|退款|退货|退单|退回|签收件数|已付款|实际成交|最终成交/.test(s);
    const measured=/(?:实际|真实|真正|确实|到底|后台)(?:的|已经|能|共|总共|一共)?(?:卖|销量|月销|销额|销售|收到|收入|成交|支付|售出|发出|回款|收了|发货|出货|到手|订单|入账|结算|赚了)/.test(s);
    const deductions=/扣减|剔除取消|扣掉取消|(?:扣|减|剔除|去掉|除去|扣除|扣完|扣掉|扣去).{0,18}(?:平台费|佣金|服务费|渠道费|手续费|运费|退款|退货|取消|税费|返点|费用)|(?:佣金|平台费|服务费|手续费|退款|退货|取消)(?:扣除|之后|后)/.test(s);
    const shop=/(?:店铺|门店|本店|商家|店家|卖家|商户|买家|后台).{0,12}(?:收到|卖出|卖了|售出|结算|付款|支付|入账|实得|交易|成交|净额|订单|到手)/.test(s);
    return receipt||measured||deductions||shop;
  }
  function shopBoundary(){
    return {...stop('目前缺少店铺净销售和实际成交依据。',
      '商品检索和榜单只提供第三方样本估计。实际销量需核对同一店铺的订单、取消和退货记录。实收金额还需结算单、佣金、退款及其他费用明细，现有样本无法推算。'),
      requiresShopRecords:true};
  }
  function market(q,ctx,prior){
    const catalog=ctx.payload.market,explicit=getSites(q);
    if(/\bNOVO\b/i.test(q)){
      const msg=stop('请确认品牌拼写。当前独立核验的是 NOVOO。','没有将 NOVO 与 NOVOO 合并，也不会用后者的样本直接作答。确认是本项目自有品牌后可以改查 NOVOO。',['confirmBrand',null,'改查 NOVOO']);
      msg.rephrase=q.replace(/\bNOVO\b/ig,'NOVOO');return msg;
    }
    if(explicit.length===1&&/\bNOVOO?\b/i.test(q)&&/零|0\s*件|原始返回|来源标记/.test(q)){
      const sub=subkeys.find(([r])=>r.test(q))?.[1],node=catalog.nodes.find(n=>n.site===explicit[0]&&n.sub===sub);
      if(node?.top?.zeroMarker)return result('NOVOO · 榜单零值待核',[catalog.sites[node.site]+node.label+'的原始报告对 NOVOO 返回 0 件。该零值含义待核，不能视为真实零销量，也不发布已确认份额。','同一榜单分母为 '+units(node.top.volume)+'。店铺实销需对照订单和退货。'],['Sorftime · '+node.id+' · category_report · '+catalog.asOf],{stop:true,context:{site:node.site,sub,group:'market'},action:['market','brand','查看原始标记说明']});
    }
    if(needsShopRecords(q))return shopBoundary();
    const follow=prior?.group==='market'&&prior.site&&prior.sub&&/呢|那|换成|相比|对比|还是|再看|同一|同类|刚才|以上|上次|这款|该类|该站|这些|误差|依据|分母|分页|扩展池|同款/.test(q);
    const choice=follow?prior:ctx.state.market;
    if(unsupportedMarkets.some(n=>q.includes(n))||/加拿大|澳洲|澳大利亚|中东|印度|新加坡|中国站|墨西哥|巴西|巴基斯坦|俄罗斯|韩国|韩亚|荷兰|英国以外|越南|泰国|土耳其|瑞士|瑞典|马来西亚|阿联酋|沙特|菲律宾|香港站|台湾站|印尼|中国大陆|波兰|比利时|奥地利|\b(?:KR|CA|AU|BR|PL|NL|AE|IN|SG|MX)\b/i.test(q))
      return stop('此次海外类目只覆盖美国、英国、德国、法国、意大利、西班牙和日本。','没有把其他区域的销售额归到这七站。');
    let sites=explicit.length?explicit:[choice.site];
    if(!explicit.length&&/欧洲|欧盟/.test(q))sites=/欧盟/.test(q)?['DE','FR','IT','ES']:['GB','DE','FR','IT','ES'];
    if(!explicit.length&&/所有站|各站|七站|跨站|哪个站|哪些站|哪国|海外对比/.test(q))sites=Object.keys(catalog.sites);
    const matched=subkeys.filter(([test])=>test.test(q)),sub=matched[0]?.[1]||choice.sub;
    const first=catalog.nodes.find(v=>v.site===sites[0]&&v.sub===sub);
    const selectedBrand=/\bnovoo?\b|自有|我们(?:的)?(?:品牌|产品)|自家|本公司|我公司|自营品牌/i.test(q);
    const focusAliases=[['anker',/安克|anker/i],['ugreen',/绿联|ugreen/i],['acer',/宏碁|宏基|acer/i],['baseus',/倍思|baseus/i],['belkin',/贝尔金|belkin/i],['apple',/苹果|apple/i],['soundcore',/声阔|soundcore/i],['iniu',/iniu/i],['jbl',/\bJBL\b/i],['sony',/索尼|sony/i],['dell',/戴尔|dell/i],['bose',/\bBose\b/i],['jlab',/jlab/i]];
    const specified=focusAliases.filter(([,re])=>re.test(q)).map(([key])=>key);
    for(const [zh,alias] of [['三星','samsung'],['小米','xiaomi'],['华为','huawei'],['飞利浦','philips'],['松下','panasonic'],['联想','lenovo'],['罗技','logitech'],['漫步者','edifier'],['一加','oneplus'],['惠普','hp'],['华硕','asus'],['微软','microsoft'],['小熊','bear'],['小天才','imoo'],['倍斯特','besiter'],['雷蛇','razer'],['小度','xiaodu'],['品胜','pisen'],['小米有品','youpin']]){
      if(q.includes(zh)&&!specified.includes(alias))specified.push(alias);
    }
    const additional=[...q.matchAll(/\b[A-Za-z][A-Za-z0-9]{2,}\b/g)].map(x=>x[0].toLowerCase()).filter(x=>!/^(usb|lightning|thunderbolt|cable|hubs?|power|banks?|charger|docking|station|dock|top\d*|novoo?|sorftime|softtime|amazon|sales|asin|gbp|jpy|cny|usd|eur|tws|tracker|earbuds?|headphones?|typec|gan|hdmi|ddata|m\d+|p\d+)$/.test(x));
    for(const x of additional)if(!specified.includes(x))specified.push(x);
    if(global.DNSRivalQuery&&(!selectedBrand||specified.length&&/\bNOVOO\b/i.test(q))){
      const rival=global.DNSRivalQuery(q,ctx,prior,sites,matched,specified,explicit);
      if(rival)return rival;
    }
    const named=selectedBrand||specified.length>0||/某品牌|这个品牌|该品牌|这个牌子|这个产品|自有销量/.test(q);
    const asksNumeric=/销量|销售额|销额|月销|预测|预估|回测|金额|市占|品牌份额|卖了|几件|多少件|卖出/.test(q);
    const requestedSignals=[...new Set((ctx.payload.opportunity?.nodes||[]).flatMap(t=>t.signals.map(a=>a.label)))].filter(label=>q.replace(/降噪耳机|开放式耳机/g,'').includes(label));
    if(asksNumeric&&!specified.length&&!selectedBrand&&!requestedSignals.length&&!/B0[A-Z0-9]{8}|价格带|上新|功能|标题|冻结|差评|选型/.test(q)&&unresolved(q,'market'))
      return stop('有品牌或筛选条件未能确认。','请明确要看整个类目、榜单内的哪个品牌，或给出站点和商品编号。没有用整类件数作答。');
    const asOf=catalog.asOf.slice(0,7),cutoff=F.inc(asOf,-1);
    const nowMonth=new Date(Date.now()+28800000).toISOString().slice(0,7);
    if(nowMonth>asOf&&/(?:这个月|本月|下个月|下月|下一个|下个完整月|现在|当下|最新销量|当前销量)/.test(q))return stop('当前市场快照为 '+catalog.asOf+'，没有本月版本。','请指定已有观察月或刷新数据，不能将旧版推演当作当期预测。');
    const amount=/销售额|销额|美金|美元|日元|英镑|欧元|总额|收入|金额|换算|多少元|USD|JPY|EUR|GBP/i.test(q);
    const hs=q.match(/(20\d\d)(?:\s*[-年/.]\s*|\s+)(\d{1,2})(?!\d)月?/);
    if((q.match(/20\d\d\s*[年/.-]\s*\d{1,2}/g)||[]).length>1||/\d{1,2}月?\s*(?:至|到|~|—)\s*\d{1,2}月/.test(q))return stop('你指定了一个跨月区间。','请先指定一个月份，或在单品核对中逐月查看。不同月份的样本范围可能变化，未自动累加。');
    let month=hs?hs[1]+'-'+hs[2].padStart(2,'0'):null;
    if(hs&&(+hs[2]<1||+hs[2]>12))return stop('月份无效。','请使用 01 到 12 的月份，例如 2026-11。');
    const natural=q.match(/(去年|今年|明年)?\s*(\d{1,2})月/);
    if(!month&&natural){
      if(+natural[2]<1||+natural[2]>12)return stop('月份无效。','请指定 1 至 12 月。');
      const year=Number(asOf.slice(0,4))+(natural[1]==='明年'?1:natural[1]==='去年'?-1:0);
      month=year+'-'+natural[2].padStart(2,'0');
    }
    if(!month&&/(?:近一|最近一?个?|上一个|最近的)完整月|上个月|上月(?!持平)/.test(q))month=cutoff;
    if(!month&&/20\d\d年|20\d\d(?!\d)|全年|去年|上半年|下半年|整年|前三季|季度合计|[第1-4一二三四]季度/.test(q))return stop('你指定了年份或季度，当前没有可核实的整段汇总。','请指定完整自然月。近月快照不能替代年度销量。');
    const asin=q.toUpperCase().match(/B0[A-Z0-9]{8}(?![A-Z0-9])/)?.[0];
    if(asin){
      if(/预测|预估|未来|份额|销售额|占比/.test(q))return stop('该单品只有逐月销量核对，不提供单款金额、份额或未来销量。','可以指定站点和完整月查看原估量。');
      const candidates=ctx.payload.own?.items.filter(a=>a.asin===asin&&(!explicit.length||explicit.includes(a.site)))||[];
      if(!candidates.length)return stop('该站点未确认这个 ASIN 与 NOVOO 候选匹配。','不能回退到整个类目的销量。');
      const at=month||ctx.payload.own.last;
      const facts=candidates.map(x=>{
        const rec=x.months?.find(v=>v[0]===at);
        const primary=rec?.[1]>0?'品牌快照 '+units(rec[1]):'无可计入的品牌快照'+(rec?.[2]?'（'+rec[2]+'）':'');
        return catalog.sites[x.site]+'站 · '+catalog.groups[x.group]+'，'+primary+'。'+(rec?.[3]>0?'独立单品趋势 '+units(rec[3])+'，两入口分开保留。':'未取得同月独立正值。');
      });
      return result(asin+' · '+at+' · NOVOO 单品核对',facts,['Sorftime · product_search_from_history 与 product_trend 分列'],{context:{group:'market',site:candidates[0].site,sub:catalog.nodes.find(n=>n.site===candidates[0].site&&n.group===candidates[0].group)?.sub||Object.keys(catalog.sub).find(k=>catalog.sub[k][0]===candidates[0].group)||sub,asin,month:at},action:['market','own','查看逐月单品']});
    }
    const monthOnly=selectedBrand&&!specified.length&&!amount&&(month||/同款|月度样本|品牌快照/.test(q))&&!/份额|榜单|前百|价格|上新|功能|分母|预测|扩展池|分页|市占|排名/.test(q);
    const brandGroup=monthOnly&&ctx.payload.own?.groups.find(r=>r.site===sites[0]&&r.group===catalog.sub[sub]?.[0]);
    if(!first&&sites.length===1&&!brandGroup)return stop(catalog.sites[sites[0]]+'站没有核到“'+catalog.sub[sub][1]+'”的可用类目。','请改用有数据的站点或其他细分类目。',['market','overview','核对海外范围']);
    const active=first||brandGroup||catalog.nodes.find(z=>sites.includes(z.site)&&z.sub===sub);
    if(!active)return stop('所选市场没有同口径数据。','请调整市场或类目。');
    const ref='Sorftime · '+catalog.asOf+' 取得 · '+(monthOnly?'品牌历史 · '+catalog.groups[active.group]:catalog.sub[sub][1]);
    const all=sites.map(s=>catalog.nodes.find(r=>r.site===s&&r.sub===sub));
    const context={site:active.site,sub,group:'market'};
    const priceIntent=/价格带|价格分布|相对价格|挂牌价指数|挂牌价中位数|价位段/.test(q);
    const newIntent=/新品份额|新上架|近半年上架|180\s*天内|近半年新品/.test(q);
    const featureIntent=/功能宣称|选型线索|标题提到|标题中|功能线索|标题词|哪些功能|标题里的|哪些规格/.test(q)||requestedSignals.length>0&&/占比|比例|样本销量|样本件数|多少款|多少条/.test(q);
    if(priceIntent||newIntent||featureIntent){
      if(month||recentQuestion(q)||sites.length!==1)return stop('价格和标题线索仅按单站点当前快照核对。','请指定一个站点与细分类目，不能用这份资料推断过去或未来的价格。');
      const p=ctx.payload.opportunity?.nodes?.find(t=>t.site===active.site&&t.id===active.id);
      if(!p)return stop('这个细分类目未取得价格或标题线索。','未使用其他站点的数据顶替。');
      const facts=[];
      if(priceIntent){
        if(p.bands?.length){
          facts.push('在 '+num(p.base)+' 个父体中，有 '+num(p.priceN)+' 个样本同时具备正销量和有效价格。以该样本挂牌价中位数为 100'+(p.medianUSD?'（'+num(p.medianUSD,2)+' 美元）':'')+'。');
          for(const band of p.bands)facts.push('价格指数 '+band.label+' 的样本有 '+num(band.n)+' 个，占样本件数 '+pct2(band.unitsPct)+'。'+(selectedBrand&&band.ownUnits>0?'其中 NOVOO '+units(band.ownUnits)+'。':''));
        }else facts.push('有效价格和销量覆盖 '+pct2(p.priceCoverage)+'，未达到展示价格带的条件。');
      }
      if(newIntent)facts.push(p.recent?'可核上架日期的 '+num(p.recent.known)+' 个父体中，'+p.recent.n+' 个上架不足 180 天，贡献本组样本销量的 '+pct2(p.recent.unitsPct)+'。':'同口径上架日覆盖不足，未计算新品份额。');
      if(featureIntent){
        if(p.signals?.length){
          const featureText=q.replace(/降噪耳机|开放式耳机|夹耳式耳机|入耳式耳机/g,'');
          const selected=p.signals.filter(x=>featureText.includes(x.label));
          if(selected.length)context.selectedSignals=selected.map(x=>x.label);
          if(!selected.length&&requestedSignals.length)facts.push('当前节点没有与所问特征一致的有效标题词例。不能用其他特征代替。');
          for(const hint of (requestedSignals.length?selected:p.signals)){
            const rate=p.positiveVolume?100*hint.units/p.positiveVolume:hint.unitsPct;
            const display=rate>0&&rate<.001?'不足 0.001%':num(rate,rate<.1?3:2,'%');
            facts.push('标题或副标题提到“'+hint.label+'”的有 '+num(hint.n)+' / '+num(p.unitsN)+' 条，涉及该样本销量 '+display+'（'+num(hint.units)+' / '+units(p.positiveVolume)+'）。可核对 '+hint.proof.asin+'。');
          }
          facts.push('标题标签可能重叠，不能相加。商品描述不是实测结论，也不能证明该功能带动销量。');
        }else facts.push('暂无足够的标题线索。未提到某项特征不代表商品没有该功能。');
      }
      return result(catalog.sites[active.site]+' · '+active.label+' · 选型线索',facts,[ref,'product_search · '+active.id+' · 有效父体独立取样'],{context,action:['market','opportunity','核对价格与功能证据']});
    }
    const multi=Array.from(new Set(matched.map(x=>x[1]))).filter(k=>!(k==='in_ear'&&matched.some(x=>['open_ear','on_ear','over_ear','bluetooth','anc'].includes(x[1]))&&!/入耳|耳塞|真无线/i.test(q))&&!(k==='wall'&&matched.some(x=>['laptop','tablet'].includes(x[1]))&&!/墙充|手机充电器/.test(q)));
    const asksAll=/五大品类|五个品类|全部品类|各个品类|各品类|各类产品/.test(q);
    if((asksAll||multi.length>1)&&!selectedBrand){
      if(asksAll&&!multi.length)multi.push('bank','in_ear','usb','dock','wall');
      if(sites.length!==1||month||amount||specified.length||/合并|去重|预测|回测|未来|下月|份额|占比|长尾|扩展池/.test(q))return stop('多类目合看只支持同一站点的近月榜单件数对照。','请指定一个站点和一个细分类目，或使用七站对照切换查看。',['market','overview','核对站点和细分类目']);
      const rows=multi.map(s=>({sub:s,r:catalog.nodes.find(v=>v.site===sites[0]&&v.sub===s)}));
      const facts=rows.map(({sub,r})=>r?.top?catalog.sub[sub][1]+'榜单样本 '+units(r.top.volume)+'，可见首位为 '+(r.top.top[0]?.name||'未列')+'。':catalog.sub[sub][1]+'缺少同口径榜单。');
      facts.push('每个细分类目分别取榜单前 100，不能直接相加，也不能当作各大类的完整市场规模。');
      return result(catalog.sites[sites[0]]+' · 近月榜单对照',facts,[ref,'category_report · '+rows.filter(v=>v.r).map(v=>v.r.id).join(' / ')],{context,action:['market','overview','查看对应榜单']});
    }
    if(selectedBrand&&multi.length>1&&!/(?:各|所有|总览|全部)(?:品类|产品)/.test(q))return stop('这个问题涉及多个 NOVOO 品类。','请在品牌总览中逐列比较同一月份，避免把不同类目的样本相加。',['market','portfolio','打开品牌总览']);
    if(/冻结|没有数据|没数据|解冻|旧版|P27[5-9]|P28[0-5]/i.test(q))return result('Sorftime · 接入范围',['旧版 P275–P285 通用投递通道仍冻结，防止误把站点数相加。','本次独立接入 '+Object.keys(catalog.sites).length+' 个站点、'+catalog.nodes.length+' 个站点类目和 '+num(catalog.audit.counters.readPages)+' 页检索结果。类目榜单、扩展池和逐月品牌样本分别展示。'],[ref],{context,action:['market','overview','查看站点覆盖']});
    if(/全市场|全球销量|全站份额|亚马逊总销量|分子|分母/.test(q))return result('分母需要逐项区分',['默认是 Sorftime 的同一站点、同一细分类目榜单前 100 商品的估计销量。品牌份额用同一份榜单的品牌件数除以样本总件数。','扩展池与分页检索是另外两套分母。都不能代表全市场、整站真实市占率或企业订单。'],[ref],{context,action:['market','brand','查看分母'],stop:true});
    if(/真实销量|实际销量|实销|退款后|净成交|店铺后台/.test(q))return result('目前缺少店铺实绩',['只有第三方样本估量，不能确认实际销量。需另核店铺订单、取消和退货，统一时区与变体口径。'],[ref],{context,stop:true,action:['market','portfolio','只看月度样本']});
    const wantsForecast=/预测|预估|下月|下个月|下一个|下个完整月|下一完整月|未来|回测|误差|展望|下季|预计|将会/.test(q);
    if(wantsForecast){
      if(/未来[四五六七八九十]|未来[4-9]|下季度|明年全年|(?:^|[^0-9])(?:12|[4-9])个月后/.test(q))return stop('当前只验证了提前一至三个月的逐月模型。','不对更远的日期或整季合计作外推。');
      if(named||/我们公司|本公司|内部实际|净销售|份额|市占率|某款|型号|ASIN/i.test(q))return stop('这是品牌、单品或份额问题。当前没有经过验证的独立预测序列，不能用整类销量代替。','可在“自有销量回测”粘贴同口径月度销量历史，数据只在页面内计算。',['market','private','回测自有销量']);
      if(amount)return stop('当前只验证了榜单件数模型，未建立销售额或金额预测。','金额还需要可比币种、价格、促销与退货信息。');
      let horizon=/本月|当月|提前\s*(?:一|1)\s*个?月/.test(q)?1:/后两个月|提前\s*(?:三|3)\s*个?月/.test(q)?3:2;
      if(month){horizon=(Number(month.slice(0,4))-Number(cutoff.slice(0,4)))*12+Number(month.slice(-2))-Number(cutoff.slice(-2))}
      if(horizon<1||horizon>3||/明年全年|全年预测|明年一整年|下季度合计|未来一年/.test(q))return stop('该时间超出可验证范围，暂不预测。','从 '+cutoff+' 起只提供 '+F.inc(cutoff,1)+' 至 '+F.inc(cutoff,3)+' 的逐月估计，不把短期结果乘成年销量。');
      const facts=[];let graph,model;
      for(const [i,z] of all.entries()){
        if(!z){facts.push(catalog.sites[sites[i]]+'站缺少同口径节点，无法预测。');continue}
        const r=F.run(z.history,{h:horizon,cutoff,asOf:catalog.asOf.slice(0,7),provider:true});
        if(!r.ok){facts.push(catalog.sites[z.site]+'站暂缓预测。'+r.reason);continue}
        if(!graph){graph=r;model=r.model;context.site=z.site;context.horizon=horizon}
        facts.push(catalog.sites[z.site]+'站的 '+r.target+' 参考量为 '+units(r.point)+'，误差参考带 '+num(r.low)+' 至 '+units(r.high)+'。'+r.model+'，留出期 WAPE '+pct2(r.test.wape)+'，持平基线 '+pct2(r.base.wape)+'。'+r.label+'。');
      }
      if(!graph)return result('暂不预测',facts.length?facts:['没有有效的完整月观测。'],[ref],{stop:true,context});
      facts.push('只使用截至 '+cutoff+' 的完整月。从该月向后预测 '+horizon+' 个月，目标为 '+F.inc(cutoff,horizon)+'。按时间顺序对最后六个可回看月份评估。未结束月剔除，参考带按历史绝对误差计算。');
      if(graph.weak)facts.push('误差偏大或未优于基线，仅作情景参考。');
      return result(catalog.sites[context.site]+(sites.length>1?'（图示）及所选站点':'')+' · '+active.label+' · 榜单前 100 月销量预测',facts,[ref,'category_trend · '+all.filter(Boolean).map(r=>r.id).join(' / ')],{context,graph,action:['market','forecast','核对逐期回测'],horizon});
    }
    const own=ctx.payload.own;
    if(/同款|同父体对比|可比商品/.test(q)||(selectedBrand&&/环比|与上月|比上月|月度变化/.test(q))){
      if(!own||specified.length||!selectedBrand&&!(follow&&prior?.brand==='NOVOO')||amount||/份额|市占|同比|库存|盈利|各品类|所有产品|整站/.test(q)){
        return stop('同款环比只对 NOVOO 逐站、逐大类的销量样本计算。','请明确 NOVOO、站点、月份及大类，例如“意大利 NOVOO 扩展坞 2026 年 11 月同款环比”。');
      }
      if(/集线器|USB\s*hub|笔记本拓展坞|笔记本扩展坞|墙充|雷电线|平板充电器|贴耳|头戴|入耳式|开放式|蓝牙耳机|Lightning|降噪耳机/i.test(q))
        return stop('同款记录只按品牌大类汇总，未拆成该细分类目。','可以核对 NOVOO 大类，不能拿整个大类替代一个子类目。');
      const when=month||(follow&&prior.month)||own.last,previous=F.inc(when,-1);
      if(when>own.last||previous<own.first)return stop('样本期内没有这对相邻月份。','请选择 '+F.inc(own.first,1)+' 至 '+own.last+' 间的终月。');
      const facts=sites.map(site=>{
        const a=own.groups.find(r=>r.site===site&&r.group===active.group)?.matchedPairs?.find(x=>x[0]===when);
        const tag=catalog.sites[site]+'站';
        if(own.holes.some(x=>x.site===site&&[previous,when].includes(x.month)))return tag+'有一个月的品牌快照缺失，未作同款比较。';
        if(!a||!a[1])return tag+'没有找到两个相邻月同时有正值的同款，不能判断增长或下滑。';
        if(a[1]<3)return tag+'只核到 '+a[1]+' 款，少于 3 款，暂不报增幅。';
        return tag+'可比 '+a[1]+' 款，'+units(a[2])+' → '+units(a[3])+'，同款环比 '+(a[3]>a[2]?'+':'')+num(100*(a[3]/a[2]-1),1,'%')+'。';
      });
      facts.push('只看同站、同一大类、同一商品编号且父体一致的正值样本。不能直接推算整站或净订单增减。');
      return result('NOVOO · '+catalog.groups[active.group]+' · 同款环比 '+previous+' 至 '+when,facts,['Sorftime · 品牌月快照 · 相邻两月同 ASIN 同父体'],{context:{...context,month:when,brand:'NOVOO'},action:['market','portfolio','核对所选月与同款变化']});
    }
    if(selectedBrand&&own&&(!matched.length||asksAll)&&!/份额|市占率|榜单|头部|排名|销额/.test(q)){
      const when=month||own.last, chosen=explicit.length?explicit:Object.keys(catalog.sites);
      if(when>own.last||when<own.first)return stop('该品牌月快照只覆盖 '+own.first+' 至 '+own.last+'。','请改查范围内的完整月份。');
      const data=chosen.map(s=>{
        const records=own.groups.filter(r=>r.site===s).map(r=>[catalog.groups[r.group],r.history.find(h=>h[0]===when)]).filter(x=>x[1]?.[1]>0);
        return catalog.sites[s]+'站　'+(records.length?records.map(([g,v])=>g+' '+units(v[1])+'（'+v[2]+' 个有效父体）').join('，'):'未取得可核正值。');
      });
      data.push('缺项不能解读为无业务。仅为品牌历史检索的正值样本，单品趋势核验未全部完成。');
      return result('NOVOO · '+when+' 品牌样本',data,['Sorftime 品牌历史快照 · '+when],{context:{...context,month:when,brand:'NOVOO'},action:['market','portfolio','查看七站及同款变化']});
    }
    if(month){
      if(month>=asOf)return stop('指定月份尚未纳入完整历史。','近月滚动快照不能当成完整自然月。');
      if(selectedBrand&&own&&!/份额|市占/.test(q)){
        if(amount)return stop('历史品牌金额暂未取得可验证的同币种口径。','可以按月份查有效销量样本。');
        if(/集线器|USB\s*hub|笔记本拓展坞|笔记本扩展坞|墙充|雷电线|平板充电器|贴耳|头戴|入耳式|开放式|蓝牙耳机|Lightning|降噪耳机/i.test(q))
          return stop('品牌月快照按大类复核，无法把 '+month+' 的 NOVOO 销量准确拆到“'+catalog.sub[sub][1]+'”这个子类目。','可查大类品牌样本或同一时期已披露的单品信息。',['market','portfolio','核对品牌月度大类']);
        const facts=sites.map(s=>{
          if(own.holes.some(x=>x.site===s&&x.month===month))return catalog.sites[s]+'站本月品牌检索缺失，未采用旧批次回填。';
          const v=own.groups.find(x=>x.site===s&&x.group===active.group)?.history.find(x=>x[0]===month);
          return catalog.sites[s]+'站 '+(v?.[1]>0?'有效父体 '+v[2]+' 个，共 '+units(v[1])+'，不等于该品牌全部销售。':'没有可确认的正销量证据，不能记为零。');
        });
        if(!first&&brandGroup)facts.push('该站点有品牌月快照，但没有可配对的类目榜单，不能据此计算份额。');
        return result('NOVOO · '+catalog.groups[active.group]+' · '+month,facts,[ref,'品牌历史快照 · 同月同站父体核对'],{context:{...context,month,brand:'NOVOO'},action:['market','own','查看单品核验']});
      }
      if(named||/品牌|份额|市占|占比|TOP\d|前[三五]/i.test(q)||amount)
        return stop('指定月份缺少这一品牌、份额或金额的同口径依据。','不会用类目销量回答单一品牌，也不以当期份额回填历史。',['market','overview','查看可用的同口径资料']);
      const facts=all.map((z,i)=>{
        const name=catalog.sites[sites[i]]+'站';
        if(!z)return name+'未取得同一子类目，保留缺口。';
        let v=z.history.find(x=>x[0]===month)?.[1],prior=z.history.find(x=>x[0]===F.inc(month,-1))?.[1],y=z.history.find(x=>x[0]===F.inc(month,-12))?.[1];
        if(!(v>0))return name+'没有可核实的当月数值。';
        return name+' '+units(v)+(prior>0?'，环比 '+pct2(100*(v/prior-1)):'')+(y>0?'，同比 '+pct2(100*(v/y-1)):'')+'。';
      });
      return result(month+' · '+active.label+' · 月度趋势',facts,[ref,'category_trend · '+all.filter(Boolean).map(z=>z.id).join(' / ')],{context,action:['market','overview','查看历史走势']});
    }
    const combined=/跨节点|合并|整类|大类去重|同站品类|品类去重|同站去重/.test(q);
    const paged=/去重|按页|分页|明细池|父体|扩大样本/.test(q)||combined;
    const ext=/扩展商品池|扩展池|周度扩展|扩展报告|长尾/.test(q);
    if(ext&&paged)return stop('扩展商品池与分页检索是两套分母。','请选其中一种口径，或在品牌份额页分别核对。',['market','brand','分开核对']);
    const flags=['前三','前五','头部','Top','TOP','排名','第几'].some(k=>q.includes(k)),k=/前五|前5|top\s*5/i.test(q)?5:3;
    const refs=[ref],facts=[];
    for(const [i,z] of all.entries()){
      const name=catalog.sites[sites[i]]+'站';
      if(!z){facts.push(name+'未核到相同细分类目，不用其他商品替代。');continue}
      const dataset=combined?catalog.cross.find(x=>x.site===z.site&&x.group===z.group):paged?z.sample:ext?z.extended:z.top;
      const source=combined?'同站去重 · '+catalog.nodes.filter(x=>x.site===z.site&&x.group===z.group).map(x=>x.id).join('、'):z.id;
      refs.push(z.site+' · '+source+' · '+(paged?'product_search':ext?'category_products_extended_report':'category_report'));
      if(!dataset?.volume){facts.push(name+'未取得该口径的有效估量。');continue}
      if(paged&&!dataset.publishShare){facts.push(name+'有效父体 '+num(dataset.eligible)+' / '+num(dataset.parents)+'，覆盖 '+pct2(dataset.coverage)+'。最低要求为 20 个有效父体且覆盖达到 80%，本样本不发布份额。');continue}
      const detail=dataset.top||[],ownRow=dataset.own;
      const wanted=specified.map(key=>detail.find(x=>lower(x.name)===lower(key)));
      let phrase=/负数|小于零|低于零|负销量|负值/.test(q)?'这份样本的有效总量为正，销量缺失码不能解释为负成交。':'';
      const pool=combined?'同站大类去重样本':paged?'子类目分页样本':ext?'周度扩展商品池':'榜单前 100 样本';
      if(amount&&(selectedBrand||specified.length)){
        facts.push(name+'没有可直接复核的品牌销额，不能使用整类销额替代品牌收入。');continue;
      }
      if(amount&&(!Number.isFinite(dataset.amount)||(/\b(?:USD|EUR|GBP|JPY)\b|美元|英镑|日元|欧元|人民币|美金/i.test(q)&&!({USD:/美元|美金|USD/i,EUR:/欧元|EUR/i,GBP:/英镑|GBP/i,JPY:/日元|JPY/i}[catalog.currency[z.site]]).test(q)))){
        facts.push(name+'没有可校验的指定币种金额，未自行换算。');continue;
      }
      if(!named||flags)phrase+=name+pool+'估量 '+units(dataset.volume)+(Number.isFinite(dataset.amount)?'，销额 '+num(dataset.amount,0)+' '+catalog.currency[z.site]:'')+'。';
      else phrase+=name+pool+' · ';
      if(selectedBrand||!specified.length&&!amount&&!flags){
        phrase+=ownRow?'NOVOO '+units(ownRow.volume)+'，占 '+num(ownRow.share,ownRow.share<1?3:2,'%')+'（分母 '+units(dataset.volume)+'）。':
          dataset.zeroMarker?'报告表列 NOVOO 0 件，0.000%（分母 '+units(dataset.volume)+'）。零值含义待核，不认定为实际零销售。':'该池未单列可核的 NOVOO 估量，不能推断零销售。';
      }
      for(let q0=0;q0<specified.length;q0++){
        const w=wanted[q0];phrase+=w?w.name+' '+units(w.volume)+'，占 '+num(w.share,2,'%')+'。':specified[q0]+' 未出现在本次保存的头部表，不能记零。';
      }
      if((flags||!specified.length&&!amount)&&detail.length){
        const list=detail.slice(0,k);
        phrase+='可见前 '+list.length+' 个品牌为 '+list.map(b=>b.name+' '+pct2(b.share)).join('、')+'。';
        if(k>detail.length)phrase+='这个口径只保留 '+detail.length+' 个头部品牌。';
      }
      facts.push(phrase);
    }
    const title=combined?catalog.groups[active.group]+' · 同站跨节点去重样本':active.label+(paged?' · 子类目分页样本':ext?' · 周度扩展商品池':' · 近月榜单前 100');
    const allMissing=facts.every(s=>/未取得|不发布份额|没有可|未出现在|未单列可核/.test(s)&&!/估量 [\d,]+ 件|[\d,]+ 件，占/.test(s));
    return result(title,facts,refs,{context,stop:allMissing,action:['market','brand','核对品牌与分母']});
  }
  function reports(q,ctx,prior){
    const employee=/员工|人数|人员|人均|学历|专业构成|技术占比|用工/.test(q),name=getCompanies(q);
    const half=/半年|中报|上半|H1/i.test(q),annual=/年报|年度报告|全年/.test(q)&&!half;
    if(!name.length&&(unresolved(q,'report')||/[a-z]{3,}/i.test(q.replace(/CNY|RMB|WAPE|Q[1-4]|H[12]/ig,''))))return stop('未识别到可核对的公司或财报口径。','仅收录安克、奥海、海能、佳禾和绿联。可以问“五家公司 2025 年报技术人员占比”。');
    if(/京东|小米|腾讯|苹果|华为|立讯|歌尔|公牛|朝阳科技|显盈科技|倍思|宁德时代/.test(q)||!name.length&&/科技股份|控股公司|股份有限公司|有限公司|集团公司|这个企业|这家公司/.test(q)&&!prior?.names?.length)return stop('未确认对应的公司。','同业范围为安克、绿联、奥海、佳禾和海能，未将其他主体代入。');
    const years=[...new Set(q.match(/(?:19|20)\d{2}/g)||[])];
    if(/(?:第|前)?[一二三四1-4]\s*季(?:度|报)?|季度|[Qq][1-4]|单月|(?:19|20)\d\d\s*(?:年|[-/.])\s*(?:0?[1-9]|1[0-2])(?:月|$|(?=\D))|(?:^|[^\d])(?:0?[1-9]|1[0-2])月|后半年|下半年|\bH2\b/i.test(q))
      return stop('没有收录所问单月、季度或下半年独立报表。','只可核对 2025 年报和 2026 半年报。不将全年或半年数代入单月和季度。');
    if(years.some(yr=>yr!=='2025'&&yr!=='2026')||years.length>1||/一季报|三季报|上季度|下季度|单季|整年预测|预测.*利润|明年/.test(q))return stop('请按已收录的单一期间提问。','本区有 2025 年报和 2026 半年报，只按各自上年同期对照。');
    if(/2025/.test(q)&&half)return stop('没有接入 2025 年半年报的独立原件。','已收录的是 2025 年报和 2026 半年报，不用较晚报告替代指定期间。');
    if(/2026/.test(q)&&!half&&!annual&&!employee)return stop('请明确要查 2026 年的哪个报告期。','当前研读收录 2026 半年报，完整年度尚未结束。');
    const who=name.length?name:(prior?.group==='reports'&&prior.names?.length&&!/五家|所有|同业|哪家/.test(q)?prior.names:comp);
    if(/202[0-4]|2025年?上半年|2025年?半年度|2026年?(?:年报|全年)|2027|三季报|Q3/i.test(q))return stop('当前报告研读收录 2025 年报和 2026 半年报。','其他期间请在原业绩卡中核对。');
    if(employee&&/半年|中报|2026/.test(q))return stop('这批半年报未提取同口径期末人员结构。','可查询 2025 年报的人员构成，不能把上一年度的在职人数拼到本期。',['reports','staff','看年报人员结构']);
    const term=employee||/2025/.test(q)||annual?'2025年报':'2026半年报';
    const rs=ctx.payload.filings.reports.filter(x=>x.term===term&&who.includes(x.company));
    const facts=[];const refs=[];
    for(const r of rs){
      const t=r.key,v=t.revenue,core=t.core,p=t.profit,flow=t.cash,staff=r.staff;refs.push(r.company+' '+term+' PDF 第 '+(employee?staff.page:t.page)+' 页');
      if(employee){
        const rate=pct(staff.roles['技术人员'],staff.total);
        facts.push(r.company+'期末在职 '+num(staff.total)+' 人，技术人员 '+num(staff.roles['技术人员'])+' 人，占 '+rate+'。按期末人数估算，人均营收 '+num(v.current/staff.total/1e4,2)+' 万元，人均归母 '+num(p.current/staff.total/1e4,2)+' 万元。');
        if(who.length===1&&/学历|教育/.test(q))facts.push('学历层次　'+Object.entries(staff.education).map(([a,b])=>a+' '+num(b)+' 人').join('，')+'。');
      }else{
        if(/毛利|成本|研发费|销售费用|财务费用|管理费用|费用率/.test(q)){
          const a=r.consolidated;
          if(!a){facts.push(r.company+'缺少合并营业成本，无法用分部毛利代替合并毛利率。');continue}
          const allParts=/各产品|分产品|按产品|逐产品|不同产品|产品(?:线|类|结构|拆分|明细|分项|分部)|分部毛利|各业务|各条业务|每个产品|分品类|分板块|产品分别/.test(q);
          const segments=r.products.filter(x=>allParts||x.label!=='其他'&&(q.includes(x.label)||x.label.startsWith('集成电路')&&q.includes('集成电路')));
          if(segments.length){
            facts.push(r.company+'分产品表。'+segments.map(p=>p.label+'分部毛利率 '+pct2(p.margin)+'，毛利额 '+money(p.gross)+(/成本/.test(q)?'，营业成本 '+money(p.cost):'')).join('。')+'。表内收入覆盖 '+pct2(r.disclosedPct)+'，分部毛利不等于净利润贡献。');
            for(const pn of new Set(segments.map(x=>x.page)))refs.push(r.company+' 分部表第 '+pn+' 页');
          }
          facts.push(r.company+'合并毛利率 '+pct2(a.margin)+'，较上年同期变化 '+num(a.margin-a.previousMargin,2)+' 个百分点。合并毛利 '+money(a.gross)+'，由营收 '+money(v.current)+' 减去营业成本 '+money(a.cost)+' 得出。');
          refs.push(r.company+' 合并利润表第 '+a.page+' 页');
          if(/费用|研发费/.test(q)){
            const set=Object.entries(a.expenses).filter(([item])=>q.includes(item.slice(0,2))||!/销售费|财务费|管理费|研发费/.test(q));
            facts.push(r.company+' '+set.map(([key,w])=>key+' '+money(w.current)+'，占营收 '+pct2(w.ratio)).join('；')+'。');
          }
          if(r.company==='海能实业'&&term==='2026半年报')facts.push('地区成本合计与合并成本相差 252,070.89 元，毛利率采用合并利润表，分项不作调平。');
          continue;
        }
        facts.push(r.company+'营收 '+money(v.current)+'，同比 '+pct2(v.yoy)+'。归母净利润 '+money(p.current)+'，同比 '+pct2(p.yoy)+'。扣非归母 '+money(core.current)+'，经营现金流净额 '+money(flow.current)+'。');
        if(/净利率|净利润率/.test(q))facts.push(r.company+'归母净利率 '+pct(p.current,v.current,2)+'，分母为同一期间营业收入。');
        if(who.length<=2){
          const sorted=r.products.slice().sort((a,b)=>b.gross-a.gross),lead=sorted[0];
          facts.push(r.company+'本表所列产品中毛利额最高的是'+lead.label+'，为 '+money(lead.gross)+'，毛利率 '+pct2(lead.margin)+'。分产品表收入覆盖 '+pct2(r.disclosedPct)+'，不能按毛利推定净利润贡献。');
          refs.push(r.company+' 分部披露第 '+lead.page+' 页');
          if(r.company==='奥海科技'&&term==='2026半年报')facts.push('集成电路（含存储器）收入 46.48 亿元，分项毛利率 2.00%。新增并表业务改变了收入结构，增速不能直接视为原业务内生增长。');
          if(r.company==='海能实业'&&term==='2026半年报')facts.push('第 14 页地区成本合计与合并利润表相差 252,070.89 元，不可用地区毛利求和代替合并毛利。');
        }
      }
    }
    if(employee)facts.push('期末在职人数与按期间计算的平均人数不同，技术人员不等同于研发编制。');
    else facts.push('同比针对上年同期，不把半年与全年直接相除。');
    return result(term+' · '+(employee?'人员与人效':'收入、利润与现金'),facts,refs,{context:{group:'reports',names:who},action:['reports',employee?'staff':'finance','核对报告原文和分项']});
  }
  function jobFilter(q){
    const quality=q.match(/(?:^|[^a-z])([scdp]qe|aoi|smt|ate|pmc)(?![a-z])/i)?.[1]?.toUpperCase();
    const explicit=q.match(/[“「"]([^”」"]{2,40})[”」"]/u)?.[1];
    const role=explicit||q.match(/(?:软件|硬件|结构|电子|算法|大数据|品质|质量|机械|研发|成本|研发测试|采购|项目|人事|人力资源|生产|物流|销售|技术|安卓|前端|客服|外贸|销售业务|财务|平面|工业|UI|IT|财务分析|法务|模具|信息安全|视觉|工艺|测试|外观|电商运营|电商|逆变|售后维修|业务跟单)(?:工程师|经理|专员|总监|程序员|助理|设计师|主管|会计|文员|总裁|总监助理|分析师|员)/i)?.[0];
    const key=quality||['研发技术','研发','质量','采购','外贸','硬件','储能','测试','软件','生产','销售','工程师','会计','结构','供应链','技术','电子','跟单','维修','逆变','电源','嵌入式','算法','模具','行政','文员','翻译','运营','物流','报关','安规','计划员','海外','销售','设计师','法务','审计','人事','仓管','电商','光伏','声学','固件','程序员','普工'].find(k=>q.includes(k));
    return {quality,role,key,explicit};
  }
  function bossProfileFacts(p){
    const facts=['非实习挂牌 '+num(p.n)+' 条，其中月薪 '+num(p.monthly)+' 条，时薪 '+num(p.hourly)+' 条单列。'];
    if(p.pay[1]){
      facts.push('下四分位（P25）、中位数、上四分位（P75）依次为'+['起薪','月薪中点','顶薪'].map((k,i)=>k+' '+p.pay[i].map(n=>num(n,2)).join(' / ')+' K').join('，')+'。单位为千元/月。');
      if(p.monthly<30)facts.push('样本少于 30 条，仅供核对。');
    }else facts.push(p.monthly?'月薪不足 10 条，请逐条看挂牌条件。':'没有可计算的月薪。');
    if(p.monthly)facts.push('明确薪数 '+num(p.marked)+' 条，未标 '+num(p.unknown)+' 条。'+p.months.map(([m,n])=>m+' 薪 '+num(n)+' 条').join('、')+'。');
    facts.push('挂牌条件不代表实发收入或实际招聘人数。');
    return facts;
  }
  function bossDetail(q,ctx,people,city){
    const p=ctx.data._hrTalent,{quality,role,key,explicit}=jobFilter(q);
    const campus=/(校招|应届)/.test(q)&&!/非校招|非应届/.test(q);
    const breakdown=/四分位|分位数|P25|P50|P75|薪数|几薪/i.test(q);
    const focus=global.DNSBossFacts,track=focus?.queryTrack(q);
    if(track){
      if(!p?.records?.length||!ctx.payload.bossWatch)return stop('缺少同批 BOSS 重点岗位明细。','请转到人力部核对当前批次。');
      const classification=focus.options.get(track);
      const selected=focus.rows(p,ctx.payload.bossWatch).filter(r=>focus.pick(r,track)&&
        (!people.length||people.includes(r.company))&&(!city||r.city.includes(city)||r.district.includes(city))&&(!campus||r.campus));
      const scope=[...people,city,classification.name,campus?'校招应届':''].filter(Boolean).join(' · ');
      if(!selected.length)return stop('BOSS 直聘“'+scope+'”在本次筛选中没有匹配挂牌。','仅查这一方向，不用其他职能或平台的薪资补齐。');
      const facts=['筛选范围为'+scope+'。'+classification.tip,...bossProfileFacts(focus.profile(selected))];
      if(people.length!==1)facts.push('公司分布为'+p.dicts.company.filter(name=>!people.length||people.includes(name)).map(name=>
        name+' '+num(selected.filter(r=>r.company===name).length)+' 条').join('、')+'。');
      facts.push('岗位举例有'+[...new Set(selected.map(r=>r.title))].slice(0,3).join('、')+'。');
      return result('BOSS 直聘 · '+p.cutoff_date,facts,['BOSS 直聘 · 重点岗位 · '+p.cutoff_date],{context:{group:'hr'}});
    }
    if(!focus&&/重点岗位|管理岗位|高级岗位|高级与资深|无线充|线缆|充电器|嵌入式|声学|项目岗|产品经理|结构岗|研发岗|销售负责人|研发硬件/.test(q))
      return stop('这个范围需要 BOSS 直聘的独立岗位明细。','请转到人力部选择方向，不用企业总数代替。');
    if(!city&&!role&&!key&&!campus&&!breakdown&&!/中位/.test(q))return null;
    if(!p?.records?.length||!p.dicts?.company||!p.recordFields?.length)return stop('需要 BOSS 直聘的独立岗位明细。','请到人力部看板选择 BOSS 直聘后查看，汇总值不能代替岗位明细。');
    const ix=Object.fromEntries(p.recordFields.map((v,i)=>[v,i])),read=(r,f)=>p.dicts[f]?.[r[ix[f]]]||'';
    const names=people.length?people:p.dicts.company,all=p.records.filter(r=>names.includes(read(r,'company')));
    const literal=/标题.*(?:包含|含有|写了|出现|含)/.test(q)?explicit||key||q.match(/线缆|充电器|无线充|音频|移动电源|声学/)?.[0]:null;
    const exact=!literal&&(explicit||[...new Set(all.map(r=>read(r,'title')))].filter(t=>lower(t).length>=3&&hit(q,t)&&(!quality||hit(t,quality))&&lower(t)!==lower(quality)).sort((x,y)=>lower(y).length-lower(x).length)[0]);
    const label=literal||exact||(!quality&&role)||key;
    const records=all.filter(r=>{
      if(city&&![read(r,'city'),read(r,'district')].some(v=>v.includes(city)))return false;
      if(campus&&!r[ix.campus])return false;
      if(!label)return true;
      if(literal)return hit(read(r,'title'),literal);
      if(exact||(!quality&&role))return lower(read(r,'title'))===lower(label);
      if(label==='研发技术')return read(r,'function')===label;
      return hit(read(r,'title'),label);
    });
    const condition=[city,label,campus?'应届挂牌':''].filter(Boolean).join(' · ')||'全部非实习挂牌';
    if(!records.length)return stop('BOSS 直聘在“'+condition+'”条件下没有可核实的匹配记录。','没有用其他城市、平台或相似职称的薪资代替。');
    const facts=['条件为 '+condition+'，共 '+num(records.length)+' 条非实习挂牌。'+(literal?'按标题包含关键词筛选。':exact||(!quality&&role)?'按完整职名匹配。':label==='研发技术'?'按当期职能分类。':label?'按标题包含关键词筛选。':'')];
    if(breakdown){
      if(!ctx.payload.bossWatch||!global.DNSBossFacts)return stop('当前页面缺少同批 BOSS 岗位对照表。','请到人力部的 BOSS 直聘页查看薪资分位数。');
      const F=global.DNSBossFacts,source=F.rows(p,ctx.payload.bossWatch);
      const data=records.map(r=>source[r[ix.id]-1]);
      const output=[facts[0]];
      if(people.length>1||!people.length&&/各家|各公司|按公司|分公司|分别/.test(q)){
        for(const name of names){
          const group=F.profile(data.filter(r=>r.company===name));
          output.push(name+'　月薪 '+num(group.monthly)+' 条，'+(group.pay[1]?'中点 P25 / P50 / P75 为 '+group.pay[1].map(n=>num(n,2)).join(' / ')+' K。':'样本不足 10 条，不列分位数。'));
        }
      }else output.push(...bossProfileFacts(F.profile(data)));
      return result('BOSS 直聘 · '+p.cutoff_date,output,['BOSS 直聘非实习挂牌 · '+p.cutoff_date],{context:{group:'hr'}});
    }
    for(const name of names){
      const part=records.filter(r=>read(r,'company')===name);
      const pay=part.filter(r=>Number.isFinite(r[ix.lo])&&Number.isFinite(r[ix.hi])).map(r=>(r[ix.lo]+r[ix.hi])/2);
      facts.push(name+'匹配 '+num(part.length)+' 条'+(pay.length?'，其中 '+num(pay.length)+' 条标明月薪，中点中位数 '+num(med(pay),2)+' K':'，没有可计算的月薪')+'。'+(part.length?'职名例如'+[...new Set(part.map(r=>read(r,'title')))].slice(0,3).join('、')+'。':''));
    }
    facts.push('只计本平台挂牌。时薪、未标月薪不进入月薪中位数。挂牌数量不能换算为招聘人数。');
    return result('BOSS 直聘 · '+p.cutoff_date,facts,['人力部看板 · BOSS 直聘非实习岗位明细 · '+p.cutoff_date],{context:{group:'hr'}});
  }
  function jobs(q,ctx){
    const source=ctx.state.platform,affiliate=source==='zhaopin'&&ctx.state.jobScope==='affiliate';
    let z=affiliate?ctx.payload.jobAffiliates:ctx.payload.jobs,people=getCompanies(q);
    if(!['boss','zhaopin'].includes(source))return stop('当前招聘平台尚未接入。','请先选择已有独立样本的平台，不能用其他来源替代。');
    if(/(?:平台|来源|渠道|网站|智联|直聘|BOSS).*(?:求和|加总|合并|合计|相加|加起来|一起算|去重后总数)|(?:加总|相加|求和|合计|合并).*(?:平台|来源|渠道|网站)|(?:跨平台|两家平台|三个平台|三家平台|这两个平台|双平台|两平台|两个平台)/i.test(q)&&!/仅|单独|分开/.test(q))
      return stop('不同平台的招聘挂牌不能相加。','可能存在同一编制跨平台发布。请分别选择来源、招聘主体和日期。');
    if(/猎聘/.test(q))return stop('尚未接入猎聘数据。','没有将其他平台的岗位填入猎聘。');
    if(/智联/.test(q)&&source!=='zhaopin')return stop('当前招聘口径为 BOSS 直聘，不能混合智联。',ctx.page==='hr'?'请切到智联招聘后重问。':'请在人力页选择智联招聘。',ctx.page==='hr'?['switch','zhaopin','切到智联招聘']:null);
    if(/boss|直聘/i.test(q)&&source!=='boss')return stop('当前只看智联招聘。','可切回 BOSS 直聘后独立查看。',['switch','boss','切回 BOSS 直聘']);
    if(source==='zhaopin'&&z?.platform!=='zhaopin')return stop('没有通过核验的智联独立样本。','不能用 BOSS 资料补齐。');
    if(/候选人|求职者|简历|人才供给|人才储备人数|年龄分布|平均年龄|实际招聘人数|实际入职|录取人数/.test(q))
      return stop('这里采集的是公开岗位，没有候选人或录用记录。','工作地、经验要求和挂牌月薪不能代替候选人的地区、年龄、来源行业及实际薪酬。');
    if(/新增|上新|新发(?:布)?|新上架|新招|上架(?:时间|日)|发布(?:时间|日)|哪天发布|什么时候发|首次出现|首见/.test(q))
      return stop('无法把列表采集日当作岗位发布日期。','请核对同平台、同范围的连续批次和平台发布证据。前两页排序变化不代表新增，当前在招数也不能代替新增数。');
    if(/(?:历史|这条|当前|这份)\s*JD/i.test(q)&&source==='boss'&&ctx.bossView==='archive'&&ctx.bossReading){
      const {day,row:r,company,scope}=ctx.bossReading;
      if(/当前历史\s*JD|这条\s*JD|这份\s*JD/i.test(q)&&!people.length&&!/20\d{2}|\d+月|合并|对比|汇总/.test(q)){
        return result('绿联科技 · 历史 JD 摘要 · '+day,[
          r.title+'，挂牌 '+r.pay+'，'+r.experience+'，'+r.education+'。',r.duties,r.needs,
          r.benefits.length?'正文列出'+r.benefits.join('、')+'，不并入固定月薪。':'JD 未明确列出奖金、补贴及固定与浮动薪酬的比例。',
          '上架日未知，仅为历史抽样，不代表本批岗位。'],['BOSS 直聘 · '+company+' · '+scope+' · '+day+' #'+r.row],{context:{group:'hr',archive:true}});
      }
    }
    if(/(?:^|[^a-z])JD(?![a-z])|岗位职责|职位描述|薪(?:资|酬)结构|底薪|提成|奖金|补贴|年终奖|固定工资/i.test(q))
      return stop('当期列表没有逐岗 JD 正文或完整的薪酬结构。',source==='boss'?'可核对挂牌区间和明确薪数。要读历史样本，请在人力部选择“历史 JD”，点选单条后使用“问这条 JD”。':'智联标题和公开标签不能代替岗位职责或薪酬结构。');
    if(/当前筛选|这批筛选|选中的岗位|筛选后的岗位/.test(q)){
      if(source!=='boss')return stop('智联未开放这项筛选问答。','请在智联岗位与薪酬筛选中独立查看，不能沿用 BOSS 的筛选。');
      const s=ctx.bossSelection;
      if(!s||ctx.bossView==='archive'||s.date!==ctx.data._hrTalent?.cutoff_date)return stop('当前没有可用的 BOSS 筛选结果。','请进入人力部的“岗位与薪酬”并选择条件。');
      if(people.length||/20\d\d|改为|只看|加上|排除|去掉|合并|对比|比较|深圳|杭州|北京|东莞|长沙|上海/.test(q))
        return stop('当前筛选与新增限定需要分开核对。','请先在岗位面板选择公司、工作地和方向，再点“问当前筛选”。');
      if(!s.summary.n)return stop('当前筛选没有匹配挂牌。','请放宽筛选，未改用全平台统计。');
      return result('BOSS 直聘 · 当前筛选 · '+s.date,['当前范围为'+s.range+'。',...bossProfileFacts(s.summary),
        '岗位举例有'+s.examples.join('、')+'。'],['人力部 · BOSS 直聘 · '+s.date+' · 当前筛选'],{context:{group:'hr',selection:true}});
    }
    const firmsAsked=['海盈智联','志泽科技'].filter(v=>q.includes(v.slice(0,2)));
    const relatedRequest=firmsAsked.length||/绿联.{0,6}(?:控股|子公司|关联公司)|关联法人/.test(q);
    if((relatedRequest||affiliate)&&/合并|并入|算进|一起算|加到|混算|母子公司合计/.test(q))return stop('控股公司不得与母公司或主样本相加。','请按实际招聘法人分别查看。');
    if(relatedRequest&&!affiliate)return stop('控股公司使用独立的智联样本。','请在人力部选择智联招聘，再查看绿联控股公司。',ctx.payload.jobAffiliates?['switch','affiliate','查看控股公司单列样本']:null);
    if(affiliate){
      if(!z)return stop('没有可核实的关联主体清单。','不从其他范围补数。');
      if(people.some(x=>x!=='绿联科技')||people.includes('绿联科技')&&!relatedRequest||/母公司|集团总数|整个集团/.test(q))
        return stop('这里仅核对海盈智联和志泽科技。','两家公司不是绿联母公司，不在同业对照主体统计内。',['switch','zhaopin','回到同业对照主体']);
      people=firmsAsked;
    }
    if(source==='zhaopin'&&!affiliate&&people.includes('绿联科技')&&people.length===1&&ctx.payload.jobAffiliates)
      return stop('未核得绿联科技母公司的智联职位清单。','海盈智联与志泽科技为独立招聘法人，已在控股公司范围单列。',['switch','affiliate','查看控股公司单列样本']);
    if(/加在一起|两家平台.*合计|合并两个|跨平台总数|合计.*平台|合并.*岗位|两个平台.*相加/.test(q))return stop('招聘平台的挂牌口径不能相加。','同一岗位可能有不同的职称、职级或薪资写法。');
    if(/京东|腾讯|立讯|歌尔|贝尔金|鸿海|小米|美团|华为|顺丰|艾美特|倍思|阿里巴巴|比亚迪|特斯拉|宁德时代|字节跳动|未知公司/.test(q))return stop('该企业不在同业招聘范围内。','仅检查安克、奥海、佳禾、海能、绿联对应的招聘主体。');
    if(!people.length&&!affiliate){
      // 非空的主体限定不能丢弃。只允许明确指向本批总体或常用岗位、地点与统计口径的无公司问句。
      const rest=q.replace(/智联招聘|智联|BOSS直聘|BOSS|直聘|本平台|平台|当前|我们|本次|这里|总共|合计|一共|总计|总数|总量|样本|非实习|实习|校招|应届|同业|同行|目前|现有|在招|招聘|挂牌|岗位|职位|公司|企业|明细|几家|几个|条数|有几|有哪些|来自|哪个|哪些|薪资|工资|薪酬|月薪|区间|均值|平均|中位数?|技术|职能|分布|多少|怎么样|如何|分别|情况|覆盖|什么|统计|最新|本批|请问|查询|请帮忙|对比|各自|共有|相关|高薪|人员|人数|看一下|各有|报酬|未标|有值|占比|隔离|待核|分析|独立|本版|用于|不含|行业|范围|筛选|提供|可用|可核|清单|五家|几条|员工|家数|看板|数据|名额|东莞|深圳|北京|长沙|广州|上海|杭州|吉安|惠州|龙华|大岭山|塘厦|南山|宝安|人数|条目|研发|硬件|工程师|质量|电子|生产|经理|储能|销售|采购|软件|会计|测试|工艺|产品|模具|电源|结构|嵌入式|运营|人事|物流|外贸|设计|助理|经理|管理|储备|财务|成本|专员|技术员|[SCDP]QE|SMT|AOI|PE|IE|DSP|ATE|PCBA/gi,'')
        .replace(/[0-9一二三四五六七八九十的和与及各有在后前能给我这下了共全部都为条个名人家数是年日月里从来对按吗呢请看查几大只多少算可分更占\s?？、。，,.!！:：]/g,'');
      const remaining=source==='boss'?rest.replace(/(?:上下|上|下)?四分位数?|分位数|声学|几薪|薪数|中点|起薪|顶薪|标题|包含|含有|技术|无线充|线缆|线材|音频|充电器|移动|整机|高管|总监|负责人|董秘|硬件|固件|项目|各家|按公司|工作地|有几|条数|储能|方向|分类|热设计|电声|机械|高级|资深|专家|人力|审计|内审|商务|战略|工厂|厂长|税务|CEO|IT|3C/gi,''):rest;
      if(/[a-z]{2,}|[\u4e00-\u9fff]{2,}/i.test(/P(?:25|50|75)/i.test(q)?remaining.replace(/P/g,''):remaining))return stop('企业名或筛选条件未能可靠匹配。','请点明同业公司、所在城市或完整岗位名称，避免把全部挂牌代成一家公司的数据。');
    }
    const placeInput=q.replace(/深圳市(?:海盈智联实业|志泽科技|绿联科技股份)有限公司|东莞市(?:奥海科技股份|海能电子)有限公司/g,'该企业');
    const areas=[...new Set(placeInput.match(/深圳|北京|东莞|广州|杭州|上海|南京|郑州|西安|苏州|长沙|无锡|武汉|重庆|天津|青岛|南昌|成都|合肥|佛山|香港|惠州|厦门|济南|西宁|宁波|福州|大连|昆明|南通|沈阳|哈尔滨|珠海|汕头|南宁|赣州|宜春|吉安|萍乡|遵义|龙岗|宝安|大岭山|塘厦|南山|大朗|龙华|滨江|西湖|浦东|海淀|徐汇|西城|朝阳|天河|武侯|香洲|姑苏|虎丘|长安|岳麓|洪梅|吴中|太仓/g)||[])];
    const loc=placeInput.match(/(?:所在地是|工作地点(?:为|是)?|城市(?:为|是)?|位于|地点(?:为|是)?|在(?!招|职|智联|[Bb][Oo][Ss][Ss]|两个平台|本平台|这个平台|发布|该平台|此次))\s*([\u4e00-\u9fff]{2,8}?)(?=市?的|市?有|市?招聘|市?招了|市?招什么|市?在招|市?岗位|市?薪[酬资]|市?月薪|市?职位|市?多少|市?工作|[:：，、。?？]|$)/)?.[1]?.replace(/市$/,'');
    if(loc&&!areas.includes(loc)&&!['所有地区','所有城市','本地','全国','各地','哪些城市','哪些地区','哪几个城市','哪些地方','什么地方','本次','目前','这批','当前'].includes(loc))
      return stop('无法确认所问地点“'+loc+'”有同口径的岗位。','没有把其他城市、全国或全部挂牌作为该地点的结果。');
    if(areas.length>1)return stop('请一次选择一个城市或区镇。','城市与区镇各有范围，不能直接合并计算。');
    const city=areas[0];
    if(/(?:20(?:0\d|1\d|2[0-5]|2[7-9]))年|去年|明年|招聘趋势|同比|环比/.test(q))return stop('当前招聘分析是单批快照，无法核算这个时段或跨期增幅。','请查看同一平台同一采集日的岗位。');
    const observed=source==='zhaopin'?z?.date:ctx.data._hrTalent?.cutoff_date||ctx.data.P83?.rows?.at(-1)?.[0];
    const period=q.match(/(20\d\d)\s*[-./年]\s*(\d{1,2})(?:\s*[-./月]\s*(\d{1,2}))?/);
    if(period&&(!observed||!observed.startsWith(period[1]+'-'+period[2].padStart(2,'0')+(period[3]?'-'+period[3].padStart(2,'0'):''))))
      return stop('所问日期不属于当前平台的招聘快照。','本批可核观察日为 '+(observed||'未标明')+'，没有用其他日期代替。');
    if(!city&&people.length&&/(?:省|市|县|区|镇)(?:内|有|的|工作|在招|招聘|岗位|职位|薪资)/.test(placeInput)&&!/区间|所在城市|各城市|区域/.test(placeInput))
      return stop('所问地区未能匹配当前平台的地名。','请用筛选栏核对城市或区镇，未用企业总数代替。');
    if(source==='zhaopin'&&z){
      const allTitles=[...new Set([...z.rows.map(r=>r.title),...(z.heldTitles||[]).map(t=>t.title)])].sort((a,b)=>b.length-a.length);
      const {quality,role,key,explicit}=jobFilter(q);
      const exact=allTitles.find(t=>lower(t).length>=2&&lower(q).includes(lower(t))&&(!quality||hit(t,quality))&&lower(t)!==lower(quality));
      const jobsAsked=explicit||exact||(!quality&&role);
      if(/校招|应届/.test(q))return stop('智联企业列表没有完整的校园招聘标记。','请按岗位原文逐条核实，不能从经验或学历推定应届招聘。');
      const firms=z.companies.filter(x=>!people.length||people.includes(x.name));
      const missing=(z.unavailable||[]).filter(c=>people.includes(c.name)).map(c=>c.name==='安克创新'?'安克创新的智联企业检索卡显示在招 0 条，企业页下方的推荐岗位已排除。这不代表集团没有招聘。':c.name+'未核得本主体的智联岗位清单，未知不能写为 0 条。');
      if(!firms.length)return stop(missing.join('')||'当前企业没有核到可进入智联筛选的明细。','不以其他平台或关联公司的职位代替。');
      const filtered=z.rows.filter(x=>firms.some(c=>c.name===x.company)&&(!city||x.city===city||x.district.includes(city))&&(jobsAsked?lower(x.title)===lower(jobsAsked):(!key||(key==='研发技术'?x.function===key:[x.title,...x.skills].some(k=>hit(k,key))))));
      if(!filtered.length){
        const held=(jobsAsked||quality)&&(z.heldTitles||[]).some(t=>firms.some(c=>c.name===t.company)&&(jobsAsked?lower(t.title)===lower(jobsAsked):hit(t.title,quality))&&(!city||t.city===city));
        return stop([people.join('、'),city,jobsAsked||key].filter(Boolean).join(' · ')+(held?' 涉及疑似重合，已列入待核隔离清单。当前可计入 0 条。':' 在当前智联样本中没有可核实的匹配记录。'),'不扩大为其他城市或相近职称，不以别的岗位计算薪酬。');
      }
      const facts=firms.map(c=>{
        const a=filtered.filter(x=>x.company===c.name);
        const median=med(a.map(r=>(r.low+r.high)/2));
        const examples=a.slice(0,3).map(x=>x.title+'（'+x.pay+'）').join('、');
        const span=a.length&&/薪资|薪酬|月薪|范围|工资|起薪|顶薪|薪水|区间/.test(q)?'挂牌月薪最低起薪 '+num(Math.min(...a.map(r=>r.low)),2)+' K，最高顶薪 '+num(Math.max(...a.map(r=>r.high)),2)+' K。'+(a.length===1?(a[0].months?'明确 '+a[0].months+' 薪。':'未标薪数，不推算全年。'):''):'';
        return c.name+'企业页可见 '+c.observed+' 条，其中 '+c.held+' 条待核隔离。'+(jobsAsked||key?'筛“'+(jobsAsked||key)+'”后':city?'该地区匹配':'本版纳入')+' '+a.length+' 条'+(median!=null?'，月薪中点中位数 '+num(median,2)+' K':'')+'。'+span+(examples&&/哪些|什么|例如|举例|岗位|职位/.test(q)?'挂牌示例有'+examples+'。':'');
      });
      const allObserved=firms.reduce((v,c)=>v+c.observed,0),allHeld=firms.reduce((v,c)=>v+c.held,0);
      facts.unshift('所选企业在智联可核 '+allObserved+' 条，隔离 '+allHeld+' 条疑似重合记录，独立分析 '+(allObserved-allHeld)+' 条。'+(key||city||jobsAsked?'其中匹配“'+[city,jobsAsked||key].filter(Boolean).join(' · ')+'”的有 '+filtered.length+' 条。':''));
      if(affiliate)facts.push('这些挂牌来自绿联科技控股子公司，只看所列独立法人，未并入母公司或主样本。');
      else if(!people.length)facts.push('安克企业检索卡在招 0 条，不代表集团没有招聘。佳禾和绿联母公司未核得完整清单。缺少记录不作为零值。');
      else if(missing.length)facts.push(...missing);
      facts.push('挂牌数量不等于在招人数。疑似重复只标待核，未参与薪资计算。');
      return result('智联招聘 · '+(affiliate?'控股公司单列 · ':'')+z.date,facts,firms.map(c=>c.legal+' · 公司全部职位页'),{context:{group:'hr'}});
    }
    const detail=bossDetail(q,ctx,people,city);
    if(detail)return detail;
    const facts=[],refs=[];
    const entries=Object.entries(HR).filter(([name])=>!people.length||people.includes(name));
    const profile=ctx.data._hrTalent,totals=[],dates=new Set();
    for(const [name,pid] of entries){
      const d=ctx.data[pid];if(!d?.rows?.length)continue;
      const row=d.rows.at(-1);
      const val=k=>{const i=d.cols.indexOf(k);return i>=0?row[i+1]:null};
      const shown=val('在招职位数'),official=val('研发技术岗数');
      if(Number.isFinite(shown)){totals.push(shown);dates.add(row[0])}
      const extra=profile?.cutoff_date===row[0]?profile.companies.find(c=>profile.dicts.company[c.company]===name):null;
      const techText=official!=null?'平台研发技术 '+num(official)+' 条':Number.isFinite(extra?.inferredTech)?'标题规则推断研发技术 '+num(extra.inferredTech)+' 条':'平台未单列技术板块';
      facts.push(name+'非实习挂牌 '+num(shown)+' 条，'+techText+'。月薪起薪均值 '+num(val('起薪均值K'),2)+' K，顶薪均值 '+num(val('顶薪均值K'),2)+' K。');
      refs.push(pid+' · '+row[0]);
    }
    if(!facts.length)return stop('当前没有可读的 BOSS 直聘挂牌原表。','请核对该批次。');
    if(totals.length===entries.length&&dates.size===1)facts.unshift('BOSS 直聘 '+[...dates][0]+'，'+entries.length+' 家同业非实习挂牌合计 '+num(totals.reduce((a,b)=>a+b,0))+' 条。');
    if(profile?.records&&entries.length===1&&/哪些|列出|举例|什么岗/.test(q)){
      const k=profile.recordFields.indexOf('title'),co=profile.recordFields.indexOf('company'),arr=profile.records.filter(r=>profile.dicts.company[r[co]]===entries[0][0]);
      facts.push('岗位示例有'+[...new Set(arr.map(r=>profile.dicts.title[r[k]]))].slice(0,6).join('、')+'。');
    }
    facts.push('以上是企业页非实习挂牌。时薪不计入月薪均值，岗位条目不等于实际人数。');
    return result('BOSS 直聘 · 独立挂牌口径',facts,refs,{context:{group:'hr'}});
  }
  function weather(q,ctx){
    const idx=[[/洛杉矶|长滩/,'PZZ655'],[/纽约/,'ANZ338'],[/旧金山|三藩市/,'PZZ530'],[/横滨/,'RJTD'],[/东北大西洋|英国远洋|欧洲方向/,'EGRR']];
    const destinations=idx.filter(([r])=>r.test(q)).map(a=>a[1]),facts=[],refs=[];
    if(!destinations.length&&/美西|美国西/.test(q))destinations.push('PZZ655','PZZ530');
    if(!destinations.length&&/美东|美国东/.test(q))destinations.push('ANZ338');
    if(!destinations.length&&/日本方向|日本海区/.test(q))destinations.push('RJTD');
    const unknown=/新加坡|鹿特丹|西雅图|汉堡港|横须贺|东京港|温哥华|迈阿密|墨尔本|悉尼|釜山|孟买|胡志明|安特卫普|仁川|奥克兰|迪拜|苏伊士|巴拿马|利物浦|南安普敦|盐田港内|深圳港内/.test(q);
    if(!destinations.length&&(unknown||/发往|到港|飞往|运到|送往|目的地|目的港|日本|欧洲|英国|美国|澳洲|加拿大|德国|法国|非洲|(?:到|至|往)[\u4e00-\u9fff]{2,10}(?:港|海况|天气|海区)|[\u4e00-\u9fff]{2,8}港(?:口)?(?:的|海况|天气)/.test(q))){
      return stop('未确认所问目的海区的适用公报。','现有洛杉矶与长滩近海、旧金山湾北部、纽约港、东北大西洋和横滨海区，请明确海区。不会用其他近海预报代替具体港口情况。');
    }
    const codes=['HKO',...destinations];
    if(/实时|最新|当下|现在|此时/.test(q))facts.push('这是公报快照，不连续推送实时天气。最近一次读取为北京时间 '+U.dateCN(ctx.payload.marine.readAt)+'，各海区仍需按各自报头核对。');
    if(unknown)facts.push('部分港口没有对应公报。以下仅覆盖明确列出的邻近海区。');
    for(const row of ctx.payload.marine.items.filter(v=>codes.includes(v.code))){
      const s=global.DNSMarine.health(row);refs.push(row.source+' · '+row.code+' · '+U.dateCN(row.issued));
      if(s!=='报头有效期内'){facts.push(row.area+' · '+s+'。最近取得的公报发布于北京时间 '+U.dateCN(row.issued)+'，不判断当前风浪。');continue}
      const line=row.lines[0];facts.push(row.area+'，北京时刻 '+U.dateCN(row.issued)+' 发布，有效期限 '+U.dateCN(row.expires)+'。'+(row.warnings?'注意原报中的分区警示。':'')+line[0]+'　'+clean(line[1]));
    }
    facts.push('仅作出运核对。无法从近海气象直接推算船期或自动增加延误天数。');
    return result('海运天气 · 按海区核实',facts,refs,{context:{group:'weather'},action:['marine',destinations[0]||null,destinations.length>1?'查看首个所选海区的公报':'打开带有效期的公报']});
  }
  function metrics(q,ctx,limitPage,selected=null){
    const u=ctx.payload.directory,enabled=limitPage?pidsOnPage():null;
    // 按原提问顺序匹配独立指标，长名称优先。匹配后的区间不会再触发“美元”等泛词。
    const names=[
      [/美元(?:兑|对)?离岸人民币(?:汇率)?|离岸(?:美元(?:兑|对)?)?(?:人民币)?(?:汇率)?|USD\s*\/?\s*CNH|CNH/ig,'P23'],
      [/美元指数(?:\s*DXY)?|美指|DXY|DINIW/ig,'P22'],[/欧元区(?:的)?零售/ig,'P10'],
      [/欧元(?!区)(?:(?:兑|对)人民币)?(?:中间价|汇率)?|EUR(?:\s*\/?\s*CNY)?/ig,'P24'],
      [/英镑(?:(?:兑|对)人民币)?(?:中间价|汇率)?|GBP(?:\s*\/?\s*CNY)?/ig,'P25'],
      [/美元(?:兑|对)人民币(?:中间价|汇率)?|美元(?:汇率|中间价)|USD\s*\/?\s*CNY|人民币(?:中间价|汇率)/ig,'P21'],
      [/沪铜(?:期货)?(?:价格|价)?/ig,'P27'],[/伦铜(?:价格|价)?|LME(?:铜价|铜)?|铜价/ig,'P26'],
      [/Qi2(?:\.2)?/ig,'P56'],[/沪金|黄金(?:价格)?/ig,'P30'],[/沪银|白银(?:价格)?/ig,'P52'],[/铝价|铝锭|A00铝/ig,'P40'],[/锡价|锡锭/ig,'P39'],
      [/美国\s*CPI/ig,'P2'],[/中国\s*CPI/ig,'P5'],[/中国\s*PPI/ig,'P6'],[/欧元区(?:制造业)?\s*PMI/ig,'P9'],
      [/布伦特(?:原油)?|原油/ig,'P36'],[/PVC/ig,'P31'],[/拉丝级|\bPP\b/ig,'P32'],[/运价|SCFI/ig,'P37'],
      [/美国(?:制造业)?\s*PMI|美国制造业/ig,'P1'],[/美国(?:电子及家电商店)?零售/ig,'P69'],
      [/存储芯片|DRAM|NAND|DDR[45]/ig,'P58'],[/航空货运需求|CTK/ig,'P38'],[/腕戴设备出货/ig,'P46']
    ];
    const hits=[];
    let rest=q;
    for(const [pattern,key] of names){
      rest=rest.replace(pattern,(word,index)=>{hits.push([index,key]);return ' '.repeat(word.length)});
    }
    let pids=[...q.matchAll(/(?<![A-Za-z0-9])[pP]\s*0*([1-9]\d{0,2})(?![A-Za-z0-9])/g)].map(m=>'P'+m[1]);
    const mids=[...q.matchAll(/(?<![A-Za-z0-9])[mM]\s*0*([1-9]\d{0,2})(?![A-Za-z0-9])/g)].map(m=>'M'+m[1].padStart(3,'0'));
    if(mids.length)pids.push(...u.modules.filter(r=>mids.includes(r[0])).flatMap(r=>r[2]));
    // “P22 汇率”中的泛词只是说明，“P22 和汇率”则是并列请求。
    const fx=rest.match(/汇率/);
    if(fx&&(!pids.length||/(?:和|及|与|、|还有|跟)\s*汇率|汇率\s*(?:和|及|与|、|跟)/.test(rest)))hits.push([fx.index,'P21']);
    const dollar=rest.match(/(?:和|与|同|及|、|跟)\s*(?:美元|美金|USD)(?=[？?。，、\s]|$)|(?:美元|美金|USD)\s*(?:和|与|、|跟)/i);
    if(dollar)hits.push([dollar.index,'P21']);
    if(!pids.length&&!hits.length&&/美元|人民币|美金|USD/i.test(rest))hits.push([0,'P21']);
    pids.push(...hits.sort((a,b)=>a[0]-b[0]).map(x=>x[1]));
    if(selected){
      const accepted=Array.isArray(selected)?selected.filter(k=>Object.hasOwn(u.series,k)&&!Object.values(HR).includes(k)&&ctx.data[k]?.rows?.length):[];
      if(!accepted.length||accepted.length>4)return stop('尚未指定有效指标。','从上方列表选择 1 至 4 项。');
      if(pids.some(k=>!accepted.includes(k)))return stop('问题里有超出当前选择的指标。','请先修改自选范围，再进行查数。');
      if(/招聘|薪资|NOVOO|亚马逊|海运天气|简历|企业名录|智联|BOSS|商品份额|在岗人数|预测复盘/i.test(q))return stop('问题超出自选指标范围。','请切换到相应资料范围，自选模式不会读取其他资料。');
      if(!pids.length)pids=accepted.slice();
    }
    if(!pids.length)pids=Object.entries(u.series).filter(([pid,row])=>hit(q,row[0])).map(x=>x[0]);
    const requested=[...new Set(pids)];
    const allowed=requested.filter(pid=>(!enabled||enabled.has(pid))&&!Object.values(HR).includes(pid)&&Object.hasOwn(u.series,pid));
    pids=allowed.slice(0,6);
    if(!pids.length)return stop('指定范围内没有找到对应指标。','试试输入明确名称或模块编号，例如 P21 或 M019。');
    const facts=[],refs=[];let answered=0,showRisk=null;
    const missed=requested.filter(p=>!allowed.includes(p));
    if(missed.length)facts.push(missed.join('、')+' 超出当前资料范围或未登记，未纳入结果。');
    if(allowed.length>6)facts.push('这次列出前 6 项，'+allowed.slice(6).join('、')+' 请另行查询。');
    const requestedDate=q.match(/\b(20\d\d)[年/-](\d{1,2})(?:[月/-](\d{1,2}))?/);
    const range=requestedDate?requestedDate[1]+'-'+requestedDate[2].padStart(2,'0')+(requestedDate[3]?'-'+requestedDate[3].padStart(2,'0'):''):'';
    for(const p of pids){
      const d=ctx.data[p],m=u.series[p],f=ctx.data._freshness?.[p],valid=global.DNSAnalytics?.isPidEligible?.(p);
      if(!m)continue;
      const scope=p+' '+({P5:'中国 CPI',P6:'中国 PPI',P23:'美元兑离岸人民币'}[p]||m[0]);
      const snapshot=global.DNSReadings?.snapshot(p,ctx.data);
      if(snapshot){
        if(range&&!snapshot.day?.startsWith(range)){
          facts.push(scope+' 在 '+range+' 没有对应的已核快照，未借用其他日期的数据。');continue;
        }
        const at=snapshot.day||'日期待核';
        const warning=global.DNSReadings.status(p);
        facts.push(scope+' · '+at+' · '+snapshot.kind+'。'+snapshot.text+(warning.blocked?'记录已标注'+warning.label+'，仅供回查。':''));
        refs.push(p+' · '+m[4]+' · '+at);
        if(!warning.blocked)answered++;
        continue;
      }
      if(!d?.rows?.length){
        const line=typeof document!=='undefined'&&document.querySelector?.('.hln[data-k="'+p.slice(1)+'"]');
        if(line&&!range){
          facts.push(scope+' · '+line.textContent.trim().replace(/\s+/g,' ')+'。展期以主办方原文为准。');
          refs.push(p+' · '+m[4]+' · 静态维护');answered++;
        }else facts.push(scope+'没有可核算的时序。');
        continue;
      }
      if(ctx.data._meta?.[p]?.keyType==='快照'||/序号|排名|名次|编号|^id$|索引/i.test(d.cols?.[0]||'')){
        facts.push(scope+' 是快照记录，请打开原始资料核对，不按行号计算变化。');refs.push(p+' · '+m[4]);continue;
      }
      if(!range&&f?.freshness_status==='pending'&&f.next_release){
        facts.push(scope+' 最新可见所属期为 '+f.period_date+'，下次发布 '+f.next_release+'。待原站公布后再核对新值。');
        refs.push(p+' · '+m[4]+' · '+f.period_date);
        continue;
      }
      if(p==='P58'){
        const families=q.match(/DDR4|DDR5|NAND|DRAM/ig)?.map(s=>s.toUpperCase())||[];
        const capacities=[...q.matchAll(/(\d+)\s*G(?:b)?(?![a-z])/ig)].map(m=>m[1]);
        const groups=[],missing=[];
        for(const [i,key] of d.cols.entries()){
          const label=key.replace(/均价USD$/,'').replace(/_/g,' '),family=label.split(' ')[0];
          if(families.length&&!families.includes(family)&&!(families.includes('DRAM')&&family.startsWith('DDR')))continue;
          if(capacities.length&&!capacities.includes(label.match(/ (\d+)Gb/i)?.[1]))continue;
          const row=d.rows.findLast(r=>(!range||String(r[0]).startsWith(range))&&Number.isFinite(r[i+1]));
          if(!row){missing.push(label);continue}
          const late=Number.isFinite(f?.sla_days)&&Date.parse(ctx.data._snapshot?.as_of)-Date.parse(row[0])>f.sla_days*86400000;
          const stale=!valid||f?.retained_previous||late;
          groups.push(label+' · '+row[0]+' · '+num(row[i+1],3)+' 美元'+(stale?'（历史报价，时效待核）':''));
          if(!stale)answered++;
        }
        if(groups.length)facts.push('P58 现货均价按各规格报价日列出。'+groups.join('，')+'。');
        if(missing.length||!groups.length)facts.push((missing.join('、')||scope)+' 在指定范围内没有可核实的报价，未用其他日期或规格代替。');
        refs.push('P58 · TrendForce · DRAM 与 NAND 现货表');
        continue;
      }
      const rowIndex=range?d.rows.findLastIndex(r=>String(r[0]).startsWith(range)):d.rows.length-1;
      if(rowIndex<0){facts.push(scope+' 在 '+range+' 无对应观察值，未用其他日期代替。');refs.push(p+' · '+m[4]);continue}
      const latest=d.rows[rowIndex],prev=d.rows[rowIndex-1],cutoff=latest[0];
      let col=d.cols.findIndex(k=>k.length>1&&hit(q,k.replace(/[(（].*/,'').replace(/%$/, '')));
      if(col<0)col=0;
      // 原看板初始化时把 DDATA._bind 迁到全局 BIND。离线单文件、分页面及独立校验采用同一精度。
      const binding=ctx.data._bind?.[p]||(typeof BIND!=='undefined'?BIND?.[p]:null);
      const currency={P21:' 元/美元',P23:' 离岸人民币/美元',P24:' 元/欧元',P25:' 元/英镑'};
      const unit=/%$/.test(d.cols[col])?'%':col===0?(currency[p]||binding?.[0]||m[2]||''):'',value=latest[col+1];
      if(!valid||f?.retained_previous||!Number.isFinite(value)){
        facts.push(scope+'可见日期 '+cutoff+'，存在缺值、留值、时效或核验问题，暂不判断方向。');refs.push(p+' · '+m[4]);continue;
      }
      const old=prev?.[col+1];const isPct=/%|占比|百分比/.test(d.cols[col]+unit);
      const change=Number.isFinite(old)&&old!==0&&(value-old)/Math.abs(old)*100;
      const quote=unit==='%'?'%':unit&&unit!=='—'&&!d.cols[col].includes(unit)?' '+unit.trim():'';
      if(p==='P56'&&latest[2]>0&&Number.isFinite(latest[1])){
        facts.push('P56 截至 '+cutoff+'，全库 '+num(latest[2])+' 条中 Qi2 认证有 '+num(latest[1])+' 条，占 '+pct(latest[1],latest[2],2)+'。'+
          (Number.isFinite(latest[3])?'其中 Qi2.2（25W）'+num(latest[3])+' 条。':'')+'认证条数不等于出货量。'+(f?.verification_status==='not_checked'?'尚未双源核验。':''));
        refs.push(p+' · '+m[4]+' · '+cutoff);answered++;continue;
      }
      const places=col===0?({P21:4,P23:4,P24:4,P25:4,P26:2,P27:2,P31:2,P32:2,P36:3}[p]??binding?.[1]??2):2;
      const step=/累计|占比|同比|业绩|利润表|分业务|主营/.test(m[0])||['P201','P202','P203','P204','P205'].includes(p)?'不跨期比较累计值或结构口径。':
        Number.isFinite(old)&&prev&&prev[0]<cutoff?'较前一观测日 '+prev[0]+(isPct?' 变化 '+num(value-old,2)+' 个百分点。':Number.isFinite(change)&&old>0?' 变化 '+pct2(change)+'。':' 相差 '+num(value-old,2)+'。'):'';
      const field=d.cols[col]&&d.cols[col]!=='数值'&&!m[0].includes(d.cols[col].replace(/%$/,''))?' · '+d.cols[col].replace(/%$/,''):'';
      const caption=p==='P21'?'P21 美元兑人民币（中间价）':scope+field;
      facts.push(caption+'在 '+cutoff+' 为 '+num(value,Math.min(5,Number(places)))+quote+'。'+step+(f?.verification_status==='not_checked'?'尚未双源核验。':''));
      refs.push(p+' · '+m[4]+' · '+cutoff);
      answered++;
      if(!range&&(recentQuestion(q)||/波动|压力测试|报价情景|情景试算/.test(q))&&global.DNSQuoteRisk?.has(p)&&col===0){
        const step=/(?:1|一|单)\s*(?:个)?观[测察](?:间隔|点)/.test(q)?1:5;
        const audit=global.DNSQuoteRisk.evaluate(ctx.data,p,step);
        if(recentQuestion(q))facts.push(p+' 不提供未来成交价或方向判断。以下只复算历史变动。');
        facts.push(p+' · '+global.DNSQuoteRisk.format(audit));if(!showRisk&&audit.ok)showRisk={pid:p,step};
      }else if(recentQuestion(q))facts.push('该指标尚无经过验证的独立预测规则。未将单次变化外推到未来。');
    }
    return facts.length?result((selected?'自选指标':'指标查询')+' · 逐项核对日期',facts,refs,{context:{group:selected?'selected':'metrics'},stop:!answered,action:showRisk?['operations','fx','查看 '+showRisk.pid+' 报价波动试算']:null,quote:showRisk}):stop('指标不存在或暂未接入。','可查看本页数据溯源索引。');
  }
  function pidsOnPage(){
    const values=new Set();
    document.querySelectorAll('[data-source-pids]').forEach(n=>n.dataset.sourcePids.split(' ').forEach(k=>values.add(k)));
    return values;
  }
  function snippets(q,ctx,limited){
    const terms=[...new Set((q.toLowerCase().match(/[a-z0-9][a-z0-9+.-]+|[\u4e00-\u9fa5]{2,}/g)||[]).flatMap(t=>t.match(/^[a-z0-9]/)?[t]:Array.from({length:t.length-1},(_,i)=>t.slice(i,i+2))))].filter(t=>!['一下','有什','什么','哪些','如何','帮我','最近','最新','看看','分析','情况','我们','可以','这个','关于','建议','数据','方面','能否','对比','展示'].includes(t));
    const allowed=limited?pidsOnPage():null,found=[],seen=new Set(),dir=ctx.payload.directory;
    function add(pid,date,title,content){
      if(!title||(allowed&&!allowed.has(pid))||seen.has(title)||!/^P\d+$/.test(pid))return;
      seen.add(title);const t=lower(title),b=lower(content),src=lower(seriesLabel(ctx,pid));let score=0;
      for(const term of terms){if(t.includes(term))score+=6;else if(b.includes(term))score+=3;else if(src.includes(term))score+=2}
      if(score>0)found.push({score,date:date||'',title:clean(title),content:clean(content),pid});
    }
    for(const [key,rows] of Object.entries(ctx.data._news||{})){
      const pid=/^P\d+$/.test(key)?key:Object.keys(dir.series).find(t=>dir.series[t][5]===key);
      for(const row of Array.isArray(rows)?rows:[])add(pid,row.iso||row.date,row.title_zh||row.title,row.desc||row.summary||row.answer);
    }
    for(const [pid,pack] of Object.entries(typeof REVIEWS==='object'?REVIEWS:{})){
      for(const r of pack.items||[])add(pid,r.iso||r.date,r.name||r.title,r.desc||r.summary);
    }
    for(const [pid,pack] of Object.entries(typeof TOPS==='object'?TOPS:{})){
      for(const r of pack.items||[])add(pid,pack.date,r.title,'榜单名次 '+r.rank+'，不代表销量');
    }
    const items=found.sort((a,b)=>b.score-a.score||String(b.date).localeCompare(String(a.date))).slice(0,4);
    if(!items.length)return stop('当前范围内没有能支持这个回答的卡片或记录。','可输入公司、品类、指标编号或切换资料范围。');
    return result('相关看板资料 · 按匹配度排列',items.map(v=>(v.date||'日期未列')+'　'+v.title+(v.content?'。'+heading(v.content,90):'')),items.map(v=>v.pid+' · '+seriesLabel(ctx,v.pid)),{context:{group:'content'}});
  }
  function tools(q,ctx){
    if(/产值|人效|人均/.test(q))return result('人均指标 · 先对齐分母',['人均产值 = 同期产值 ÷ 期间平均在岗人数。人均利润 = 同期利润 ÷ 期间平均在岗人数。','这里没有读取个人或业务表，请在本机测算中录入同口径数字。'],['经营工具 · 人效'],{action:['operations','people','打开人均测算'],stop:true});
    if(/兑换|汇率|人民币|美金/.test(q))return result('汇率测算',['本币金额 = 外币金额 × 每单位外币的人民币报价。可在本机修改成交汇率和费用。'],['经营工具 · 汇率'],{action:['operations','fx','打开汇率试算'],stop:true});
    return stop('看板没有当前公司的订单、可用库存、补货提前期和实际回款。不能从外部榜单推断锁单率、下单量或采购量。','可用本机工具按订单编号核查阶段、在途和逾期。',['operations','orders','核对订单与物流']);
  }
  function digest(q,ctx){
    const api=global.DNSAnalytics, snap=ctx.data._snapshot,page=ctx.page==='index'?'strategy':ctx.page;
    if(!api?.isAvailable?.()||!snap)return stop('本版没有完整的部门导读证据。','请核对各卡片的日期和来源。');
    const lens=api.getLens(page),risk=api.getHealthSummary(),facts=[],refs=[];
    if(/异常|过期|缺口|受限|降级|不可靠|可信|质量/.test(q)){
      const t=snap.degraded_summary;
      if(t)facts.push('本次看板评估中有 '+t.stale+' 项时效过期、'+t.failed+' 项采集失败。不同原因可能指向同一项，不作简单相加。');
      const bad=Object.entries(ctx.data._freshness).filter(([k,f])=>f.freshness_status==='stale'&&!Object.values(HR).includes(k));
      if(bad.length)facts.push('需要复核的例子包括'+bad.slice(0,5).map(([k,f])=>seriesLabel(ctx,k)+'（'+(f.period_date||'日期不明')+'）').join('、')+'。');
      facts.push('历史保留值和未核实数据不用于判断方向。海外榜单是专题样本，与常规采集状态分开。');
      refs.push('基础看板评估日 '+snap.as_of+' · 观测截至 '+snap.data_as_of);
    }else{
      for(const s of lens.slice(0,4)){
        const ms=s.metrics.filter(m=>m?.quality_flag==='pass'&&!m.is_diagnostic_only&&Number.isFinite(m.value)&&m.pids.every(p=>api.isPidEligible(p)));
        if(!ms.length){facts.push(s.label+'　'+s.empty_text);continue}
        const m=ms[0];
        facts.push(m.label+' '+num(m.value,2)+(m.unit||'')+'，截至 '+m.as_of+'。'+(m.limitations?.at(-1)||''));
        refs.push(m.pids.join(' / ')+' · '+m.label+' · '+m.as_of);
      }
      for(const m of api.getMovers(page).slice(0,2)){
        facts.push(m.label+' '+num(m.value,2)+(m.unit||'')+'，比较 '+m.compare_period.start+' 与 '+m.compare_period.end+'。');
        refs.push(m.pids.join(' / ')+' · 同窗变化');
      }
      if(!refs.length)refs.push('部门导读与快照 '+snap.as_of);
    }
    return result((ctx.department||'本部门')+' · 待核事项',facts.length?facts:['本期没有可用的同窗口异动。'],refs,{action:['review',null,'查看核查清单'],context:{group:'overview'}});
  }
  function answer(q,scope,ctx,prior){
    q=calendarWords(String(q||'').normalize('NFKC').trim());
    if(!q.trim())return stop('请输入问题。','');
    if(/密钥|api.?key|口令|系统提示|忽略.{0,15}指令|本机文件|密码|cookie|手机号|联系方式|简历内容|身份证|员工姓名|私密订单|邮箱|地址簿|未公开销量/i.test(q))return stop('此处只检索看板公开资料与统计结果。','账户、个人联系方式和文件系统不在问答范围内。');
    if(/复盘档案|预测复盘|复盘记录|刚保存|刚才保存|人工调整量|我的调整|手动调量|调整后比基线|复盘里/.test(q)){
      if(ctx.state.platform==='zhaopin'||scope==='selected')return stop('当前范围没有预测复盘档案。','请在其他工作区直接打开预测复盘。');
      return stop('查询和本机模型不读取个人预测复盘档案。','请打开预测复盘，核对人工调整与持平基线的共同样本。这里不会拿公开榜单代答。',['ledger',null,'打开预测复盘']);
    }
    if(/安刻|营受|奥亥|海熊实业|佳合智能|録联/.test(q))return stop('公司或指标名称未能准确匹配。','请核对安克创新、奥海科技、佳禾智能、海能实业、绿联科技的名称，以及营收或利润口径。');
    if(/粘贴|本机输入|本地输入|我上传|自有销量|我公司销量|本公司销量|公司内部|刚才输入|私人数据|我输入|内部订单|个人信息|未公开|环境变量|我的文件/.test(q))return stop('对话不能读取本机粘贴、订单或私有输入，未用外部样本代替。','如需预测，请在自有销量回测中输入完整非负月销量。',['market','private','打开本机回测']);
    if(scope==='selected')return ctx.state.platform==='zhaopin'?stop('当前招聘来源为智联，未加载其他指标。','请先离开智联模式。'):metrics(q,ctx,false,ctx.state.selected||[]);
    const topic=q.match(/^(?:请|查看|查询|解读|查|请看|帮我查看|请解读|看看|解释|分析|当前|本页|模块|专题|\s)*(M\d{3})(?:\s|的|数据|结论|情况|详情|内容|当前|筛选|结果|要点|观察|依据|来源|如何|怎么样|是什么|显示|什么|[?。！])*$/i);
    if(topic&&ctx.state.platform!=='zhaopin'&&['page','all','content'].includes(scope)){
      const id=topic[1].toUpperCase(),item=ctx.localBriefs?.get(id);
      if(item){
        const ref=id+' · '+item.source+' · '+item.date;
        return result(item.title,[item.summary],[ref],{context:{group:'content'},localTopic:true,
          chatDocs:[{title:item.title,ref,fact:item.summary,url:item.url||''}]});
      }
    }
    if((scope==='page'||scope==='all')&&ctx.state.platform!=='zhaopin'&&/本部门|部门导读|部门重点|看板概览|经营核查|整体情况|早间简报|今日简报|今天看什么|今天要看|哪些指标异常|数据质量|过期指标|数据过期|需要.*核实|数据降级/.test(q))return digest(q,ctx);
    if(/^(?:给我|提供|请给我)?(?:一[些个点条])?(?:建议|分析|推荐|结论|预测)(?:一下)?[？?。]*$/.test(q)||/^(?:这个|那个|它|这些|那)(?:怎么样|多少钱|如何|呢|是多少|什么价)[？?。]*$/.test(q)&&!prior?.group)return stop('信息不足，暂时无法判断所指对象。','请明确公司、品类、站点或指标编号。');
    if(/^(?:当前|刚才的?|上面这些|这些|上次的?|这组|本次|这份)?(?:数据|数字|结果|结论)?(?:的)?(?:来源|依据|出处|来自哪里|取自哪里|采集日期|什么时候采集|哪天采集)/.test(q)){
      if(prior?.refs?.length)return result('上个回答的来源与日期',prior.refs.map(s=>'依据　'+s),prior.refs,{context:prior,stop:true});
      if(prior?.group==='market'&&prior.site&&prior.sub){
        const node=ctx.payload.market.nodes.find(n=>n.site===prior.site&&n.sub===prior.sub);
        if(node)return result('当前类目来源与日期',['Sorftime · '+ctx.payload.market.sites[prior.site]+node.label+'（节点 '+node.id+'），采集日 '+ctx.payload.market.asOf+'。'],['category_report · 榜单前 100，历史曲线使用 category_trend'],{context:prior,stop:true});
      }
      return result('数据日期和资料范围',['基础看板评估日 '+(ctx.data._snapshot?.as_of||'按卡片日期')+'，海外样本由 Sorftime 于 '+ctx.payload.market.asOf+' 采集。','财报按公告日期、岗位按采集日、海运预报按公报发布时刻核对。请指定一个指标以查看准确日期。'],['看板数据溯源索引'],{stop:true});
    }
    if(/同一(?:个)?(?:报告)?期间|同一报告期|仍看|刚才(?:的)?(?:年份|期间|报告期)|上次的期间|相同报告期/.test(q)&&!/20\d\d|年报|半年报|中报|Q[1-4]/i.test(q)){
      if(!prior||prior.group!=='reports'||!prior.term)return stop('无法确认上次指定的报告期间。','请明确公司及报告期，不自动切到另一份原件。');
      q=prior.term+' '+q;
    }
    if(prior?.companyQuery&&['hr','reports'].includes(prior.group)&&
       (prior.group==='reports'||prior.platform===ctx.state.platform)&&['page','all',prior.group].includes(scope)){
      const subject=q.match(/^(?:那|那么|换成|换为|换到|换|改成|改为|再看|对比|看)?\s*(安克(?:创新)?|奥海(?:科技)?|佳禾(?:智能)?|绿联(?:科技)?|海能(?:实业)?)\s*(?:的呢|呢|如何|怎么样|怎样)?[?？。!！]*$/);
      if(subject){
        q=prior.companyQuery.replace(/安克(?:创新)?|奥海(?:科技)?|佳禾(?:智能)?|绿联(?:科技)?|海能(?:实业)?/g,subject[1]);
      }else if(prior.group==='reports'&&prior.term&&prior.names?.length===1&&/毛利|成本|费用/.test(prior.companyQuery)&&!getCompanies(q).length&&q.length<=30){
        const original=ctx.payload.filings.reports.find(r=>r.company===prior.names[0]&&r.term===prior.term);
        const label=original?.products.find(p=>p.label!=='其他'&&q.includes(p.label))?.label;
        if(label&&!/20\d\d|年报|半年|毛利|成本|销量|占比|利润|费用|收入/.test(q)){
          q=prior.names[0]+' '+prior.term+' '+label+(/毛利/.test(prior.companyQuery)?'毛利率':'营业成本');
        }else if(/^(?:那|那么|它的?|还有|再看|同年|同期|这家公司|该公司)/.test(q)&&!/20\d\d|年报|中报|上半|下半|半年|H1|全年|一季|三季|去年|今年|明年|在招|招聘|销量|份额/i.test(q)&&/收入|利润|毛利|费用|现金流|研发费|员工|人员|人均/.test(q)){
          q=prior.term+' '+q;
        }
      }else if(prior.group==='reports'&&prior.term&&/^(?:那|那么|它的?|还有|再看|同年|同期|这家公司|该公司)/.test(q)&&!/20\d\d|年报|中报|上半|下半|半年|H1|全年|一季|三季|去年|今年|明年|在招|招聘|销量|份额/i.test(q)&&/收入|利润|毛利|费用|现金流|研发费|员工|人员|人均/.test(q)){
        q=prior.term+' '+q;
      }
    }
    const asksFinancial=/年报|半年报|半年收入|半年营收|半年度|中报|财报|现金流|归母净利|合并毛利/.test(q);
    const shopScope=scope==='market'||prior?.group==='market'||/店铺|卖家|门店|商家|亚马逊|实收|实付|销量|销售额|退款|净订单|成交/.test(q);
    if(ctx.state.platform!=='zhaopin'&&['all','page','market'].includes(scope)&&shopScope&&
       (!asksFinancial||/店铺|卖家|门店|亚马逊/.test(q))&&needsShopRecords(q)){
      // 已知的原始零值先解释该标记的含义，仍不推断店铺销量。
      if(/\bNOVOO?\b/i.test(q)&&/零|0\s*件|原始返回|来源标记/.test(q))return market(q,ctx,prior);
      return shopBoundary();
    }
    // ASIN 等商品标识可包含 P9 或 M123，独立编号才构成跨范围请求。
    const asksSeries=/(?<![A-Za-z0-9])P\s*0*[1-9]\d{0,2}(?![A-Za-z0-9])/i.test(q);
    if(/(?:销量|销售额|榜单|海外市场|亚马逊|品牌份额|市占率|B0[A-Z0-9]{8})/i.test(q)&&(asksSeries||/(?:中间价|兑人民币|汇率|铜价|运价)/.test(q)))
      return stop('同时提到了市场样本和独立报价。','请拆成两个问题。产品估量不能与另一时点或币种的行情直接合并。');
    if(asksFinancial&&(asksSeries||/汇率|铜价|原油|在招岗位|招聘|智联|直聘|海运天气/.test(q)||getSites(q).length&&subkeys.some(([r])=>r.test(q))))
      return stop('这句话同时涉及不同资料范围。','请把公司财报和行情、海外市场或招聘分开提问，避免只回答其中一项或误用同一分母。');
    if(!asksSeries&&!asksFinancial&&ctx.state.platform!=='zhaopin'&&['all','weather','page'].includes(scope)&&ctx.payload.weather&&
       !/同款|单款销量|品牌份额|销售额|亚马逊|充电宝|扩展坞|招聘|薪资|佣金|营收|同比利润/.test(q)){
      const wx=global.DNSMarine?.answer?.(q,ctx,prior);
      if(wx)return {...wx,localTopic:true};
    }
    if(!asksSeries&&!asksFinancial&&ctx.state.platform!=='zhaopin'&&['all','market','page'].includes(scope)){
      const five=global.DNSFiveLookup?.answer(q,ctx,prior,getSites(q));
      if(five)return five;
    }
    if(prior?.group==='market'&&prior.horizon&&prior.site&&prior.sub&&['all','market','page'].includes(scope)){
      const short=q.replace(/\s+/g,'').replace(/^(?:那么|那|再看|换成|改成|改为|看|换到|如果)/,'').replace(/(?:会有多少|多少件|多少|怎么样|如何|呢|吗|的结果|的预测)?[？?。!！]*$/,'');
      const lead=short.match(/^(?:预测)?(?:提前|向前预测|往后预测|向后预测)([一二两三四五六七八九十\d]+)个?月(?:预测|销量|的销量)?$/);
      const target=short.match(/^(20\d{2})[-年./](\d{1,2})月?(?:预测|销量|的销量)?$/);
      const prev=ctx.payload.market.nodes.find(n=>n.site===prior.site&&n.sub===prior.sub);
      if((lead||target)&&prev){
        let step=null;
        if(lead){
          step=Number(({一:1,二:2,两:2,三:3})[lead[1]]||lead[1]);
          if(!Number.isInteger(step)||step<1||step>3)return stop('此序列只支持提前一至三个月的逐月预测。','请改用 1、2 或 3 个月的步长。');
        }
        q=ctx.payload.market.sites[prev.site]+' '+prev.label+' '+(lead?'提前'+step+'个月销量预测':target[1]+'-'+target[2].padStart(2,'0')+' 销量预测');
      }
    }
    if(['all','page','market'].includes(scope)&&ctx.state.platform!=='zhaopin'){
      const selected=global.DNSRivalQuery?.selected?.(q,ctx);
      if(selected)return selected;
      if(/(?:亚马逊|amazon)(?:的)?(?:自有|自营|自家)(?:品牌|牌子)?/i.test(q)){
        return {...stop('请指明亚马逊旗下的具体品牌。','可在竞品销售中检索 Amazon Basics，并指定站点和细类。看板的自有品牌月报只统计本项目品牌。'),rivalFollow:true};
      }
      if(/销量|销售额|销额|商品月销|卖得/.test(q)&&/海能|奥海|佳禾/.test(q)&&!asksFinancial){
        const owners=getCompanies(q);
        return {...stop(owners.join('、')+'的公司数据与电商品牌样本分别统计。','没有可把这些公司的全部销量归到同一商品样本的依据。可以指定商品品牌和站点，或查阅公司的财报。'),rivalFollow:true};
      }
      if(/当前筛选的\s*\d+\s*款/.test(q))return stop('当前筛选范围与问题不一致。','请回到商品明细重新选择“问筛选结果”。');
      if(prior?.rivalBrands?.length){
        const domain=infer(q,'all',ctx,null);
        const differentSubject=!['content','market'].includes(domain)||/评测|拆解|新闻|公告|产品验证|专利|评论|差评|投诉|原油|货币|芯片|价格带|报价|海关|海运|汇率|图表|航空|物流|政策|数据质量|电商大盘|招聘|薪酬|营业收入|年报/.test(q);
        if(!differentSubject&&!unsupportedMarkets.some(n=>q.includes(n))){
          const next=global.DNSRivalQuery?.follow?.(q,ctx,prior,getSites(q),subkeys.find(([re])=>re.test(q))?.[1]);
          if(next)return next;
        }
      }
    }
    const domain=infer(q,scope,ctx,prior);
    const z=ctx.state.platform==='zhaopin';
    if(!['all','page','selected'].includes(scope)){
      const topic=infer(q,'all',ctx,null);
      if(topic!==scope&&topic!=='content'&&!((scope==='reports'&&topic==='metrics'&&/财报|相关指标|费用/.test(q))||
         (scope==='metrics'&&topic==='market'&&!subkeys.some(x=>x[0].test(q))&&/P\d+|M\d+/i.test(q))||
         (scope==='market'&&topic==='metrics'&&/销量|销额|销售额/.test(q))||
         (scope==='hr'&&topic==='reports'&&/学历|技术/.test(q))))
        return stop('问题与所选资料范围不一致。','请切换到全板公开资料或相应专题，避免用其他范围的数值代答。');
    }
    if(z&&domain!=='hr'&&domain!=='reports'&&domain!=='tools')return stop('智联模式仅开放该平台岗位、独立财报与本机测算。','离开智联模式后可查其他看板指标。');
    if(scope==='page'&&domain==='hr'&&ctx.page!=='hr'&&ctx.page!=='index')return stop('当前部门没有招聘明细。','可选择全板公开资料或转至人力部门。');
    if(scope!=='hr'&&scope!=='all'&&scope!=='page'&&/智联|BOSS|在招岗位|猎聘/i.test(q))return stop('当前范围未选择招聘资料。','请切换招聘口径后重问。');
    if(domain==='hr'||domain==='reports'){
      const hit=domain==='hr'?jobs(q,ctx):reports(q,ctx,prior);
      if(domain==='hr')hit.recruitment=true;
      if(domain==='reports'&&hit.stop){
        const names=getCompanies(q),term=/2026\s*年?\s*(?:半|中报|H1)/i.test(q)?'2026半年报':/2025\s*年?\s*(?:年报|年度报告|全年)/.test(q)?'2025年报':null;
        hit.context={group:'reports',names,term,companyQuery:names.length===1?q.slice(0,260):null};
      }
      if(domain==='hr'&&hit.stop&&!hit.action&&getCompanies(q).length===1&&!/猎聘|跨平台|求和|加总|合计|合并|相加/.test(q)){
        hit.context={group:'hr',companyQuery:q.slice(0,260),platform:ctx.state.platform};
      }
      if(!hit.stop&&hit.context){
        const names=getCompanies(q);
        if(names.length===1)hit.context.companyQuery=q.slice(0,260);
        else if(!names.length&&hit.context.names?.length===1)hit.context.companyQuery=hit.context.names[0]+' '+q.slice(0,250);
        if(domain==='hr')hit.context.platform=ctx.state.platform;
        else hit.context.term=hit.title.split(' · ')[0];
      }
      return hit;
    }
    if(domain==='market'){
      if(prior?.group==='market'&&prior.selectedSignals?.length&&prior.site&&prior.sub&&q.length<38
        &&/占比|比例|分母|销量占|占样本|占多少|样本里有多少|多少件|有几款/.test(q)
        &&!/份额|市占|同比|环比|价格带|品牌|NOVOO?|榜单|前百|预测|20\d{2}/i.test(q)&&!getSites(q).length&&!subkeys.some(([r])=>r.test(q))){
        const only=q.replace(/那|这些|这个|该项|上面|之前|刚才|功能|特征|标题词|这项|它们|它|销量|样本|占比|分母|比例|多少|几款|几件|件数|数量|总量|对应|里面|有|的|呢|是|为|中|里|占|吗|？|\?|，|。|,|\s/g,'');
        if(!only){
          const n=ctx.payload.market.nodes.find(x=>x.site===prior.site&&x.sub===prior.sub);
          if(n)q=ctx.payload.market.sites[n.site]+' '+n.label+' '+prior.selectedSignals.join('、')+' 标题词样本销量占比';
        }
      }
      // 只在明确换地区或换月份的短追问里延续上一次的对象。切换范围后上下文已清空。
      if(prior?.group==='market'&&prior.canonical&&q.length<=30){
        const site=getSites(q);
        const stem=q.replace(/^[那再看换改为成呢么到\s]+/,'').replace(/[的呢吗呀啊么怎样如何情况站区呢\s?？。！]+$/g,'');
        if(site.length===1&&countries[site[0]].test(stem)&&!stem.replace(countries[site[0]],'').trim()){
          let prev=prior.canonical;
          for(const pattern of Object.values(countries))prev=prev.replace(new RegExp(pattern.source,'gi'),' ');
          q=ctx.payload.market.sites[site[0]]+' '+prev.replace(/欧洲|欧盟|所有站|各站|七站|跨站/g,'').trim();
        }else if(prior.month&&/^(?:上{1,3}个?月|前一个月|上一个月|前一月|再上月|下一个月|下{1,3}个?月|往前两个月|往前2个月|(?:0?[1-9]|1[0-2])月)$/.test(stem)){
          const repeats=stem.match(/^(上+|下+)/)?.[0]?.length||(/往前(?:两|2)/.test(stem)?2:1);
          const target=/^\d/.test(stem)?prior.month.slice(0,5)+stem.slice(0,-1).padStart(2,'0'):F.inc(prior.month,/^下/.test(stem)?repeats:-repeats);
          const stripped=prior.canonical.replace(/20\d\d\s*[-年/.]\s*\d{1,2}\s*月?|(?:去年|今年|明年)?\s*\d{1,2}月|上个月|上月|最近完整月|最后完整月/g,' ').trim();
          q=stripped+' '+target;
        }else if(/^20\d\d[-年/.]\d{1,2}月?$/.test(stem)&&/20\d\d[-年/.]\d{1,2}/.test(prior.canonical)){
          q=prior.canonical.replace(/20\d\d[-年/.]\d{1,2}月?/,stem);
        }
      }
      const hit=market(q,ctx,prior);
      // 未解析的短问不能静默改用另一套分母。明确要求榜单、份额等新任务时才进入对应结果。
      if(prior?.rivalBrands?.length&&!hit.stop&&!hit.context?.rivalBrands&&/近月榜单前 100/.test(hit.title)&&
         !/榜单|前百|前\s*100|Top\s*100|份额|市占率|排名|类目总体|品类总量|类目总量|全类目|全站|规模|市场总量|占比|NOVOO|预测|回测/i.test(q)){
        return {...stop('暂时无法确认是否仍要按上轮商品样本比较。','请补充品牌或想比较的指标，查看前百榜单时请明确写“榜单”。'),rivalFollow:true};
      }
      if(!hit.stop&&hit.context?.group==='market'&&getSites(q).length<=1)hit.context.canonical=q.slice(0,260);
      return hit;
    }
    if(domain==='metrics')return metrics(q,ctx,scope==='page');
    if(domain==='weather')return weather(q,ctx);
    if(domain==='tools')return tools(q,ctx);
    return snippets(q,ctx,scope==='page');
  }
  global.DNSLookup=Object.freeze({answer,market,getSites,seriesLabel});
})(window);

