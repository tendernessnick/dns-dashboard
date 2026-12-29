/* 首屏定位、部门直达与快捷键共用一份索引。只索引公开标题和编号。 */
(function(g){
  'use strict';
  const {q,el,div,btn,put,num}=g.DNSWorkbenchUI;
  const plain=s=>String(s||'').toLowerCase().normalize('NFKC').replace(/[\s·•_（）()\/／\-]+/g,'');
  const keys={
    P21:'美元兑人民币 美元中间价 美金汇率 usd/cny 人民币汇率',P22:'美元指数 DXY 美指 DINIW',
    P23:'离岸人民币 美元兑离岸人民币 USD/CNH',P24:'欧元兑人民币 欧元中间价 EUR/CNY',P25:'英镑兑人民币 GBP/CNY',
    P26:'伦铜 铜价 LME 铜期货',P27:'沪铜 铜价 上海铜 铜期货',P40:'铝价 铝锭 A00铝',P39:'锡价 锡锭',P36:'油价 布伦特原油 brent',P37:'海运费 集装箱运价 出口运价 SCFI',
    P38:'空运 航空货运 CTK',P51:'世界移动通信大会 巴塞罗那 MWC',P53:'广交会',
    M043:'竞品销量 商品月销',M044:'自有品牌 NOVOO',M052:'价格段 价格区间',M101:'拆机 充电器拆解 拆解原文',
    M113:'同款比价 同款涨跌 同款降价 同款涨价 新品价格 竞品价格',M114:'价格带 需求与定价 需求线索',
    M115:'设计取舍 产品特征 样机',M116:'体验反馈 用户体验',M118:'岗位技能 职位需求 招聘技能',
    M119:'职位薪资 工资 岗位薪酬 薪资待遇 招聘薪酬 月薪 BOSS',M120:'人员结构 人事公告 人才动向'
  };
  const names={strategy:'战略',marketing:'市场',product:'产品',design:'设计',hr:'人力'};
  const shortTitle={M018:'人民币汇率与美元指数',M043:'美国站各类目的走量品牌',M044:'NOVOO 在同类商品中的位置',M063:'安克上架线索',M095:'绿联上架线索'};
  const aliases={安克创新:'anker 300866',绿联科技:'ugreen 301606',奥海科技:'aohai 002993',佳禾智能:'jiahe 300793',海能实业:'haineng 300787'};
  const blocked=new Set(['M051','M053','M054']);
  function mount(ctx){
    const ws=g.DNSWorkspace,dash=q('#dns-dash'),dir=ctx.payload.directory,studio=g.DNSStudio;
    if(!ws||!dir.locations)return;
    const local=g.PAGE_INFO.id,byNumber=new Map(),records=[],tools=[];
    const enabled=()=>dash.dataset.hrChannel!=='zhaopin';
    function full(){if(studio?.getMode()==='briefing')studio.setMode('full')}
    function other(page,target){
      const link=q('.department-link[data-dashboard-page="'+page+'"]');
      if(!link)return;
      const url=new URL(link.href);
      if(link.target==='_top'){
        const params=new URLSearchParams({page,focus:target});
        url.hash=params.toString();window.top.location.href=url.href;
      }else{url.hash=target;location.assign(url.href)}
    }
    function openTarget(target){
      const route=/^module-(M\d{3})(?:-(P\d+))?$/.exec(target);
      if(route)return ws.open(route[1],route[2]);
      if(target==='work-product'&&['product','design'].includes(local)){ctx.open('product');return true}
      if(local!=='hr')return false;
      const view={'hr-explorer':'overview','hr-list':'list','hr-watch':'watch','hr-jd':'archive'}[target];
      if(view){
        if(!enabled())q('#dns-hr-channel .da-hroptions button')?.click();
        q('[data-bp-view="'+view+'"]')?.click();
        const panel=q('#hr-explorer');
        panel?.scrollIntoView({block:'start',behavior:'instant'});return !!panel;
      }
      if(target==='jobs-zhaopin'){
        q('#dns-hr-channel .da-hroptions button:nth-child(2)')?.click();
        q('#dns-hr-channel')?.scrollIntoView({block:'start',behavior:'instant'});return true;
      }
      return false;
    }
    function addTool(id,title,detail,terms,run,allowed=enabled){
      tools.push({id,tag:'工具',title,detail,text:plain(title+' '+terms),run:()=>{full();run()},allowed});
    }
    function tool(id,title,detail,terms,k,mode){
      addTool(id,title,detail,terms,()=>ctx.open(k,mode),()=>enabled()||['reports','operations'].includes(k));
    }
    tool('rivals','竞品销量与销售额','按站点与细类对比品牌和商品','竞品销售 竞品量价 品牌对比 热销款 竞品与渠道 ASIN','market','rivals');
    if(ctx.data._usFocus){
      tool('usfocus','美站聚焦与业务布局','Amazon US 五大聚焦品类 · 市场环境反推、头部 vs NOVOO/Omars/Mbest-US 战场、VOC 痛点与欧洲预留接口','美站聚焦 业务布局 战略决策 防丢卡 OWS Omars Mbest-US 欧洲预留 痛点 VOC','market','usfocus');
    }
    if(ctx.data._fiveMarkets){
      tool('five','五类市场','亚马逊 · 市场走势、价格分布、代表商品和同档品牌','五大品类 五类选品 品类市场 亚马逊市场 月内上榜 市场月报 同档参照 同定位品牌 价格段 价位带 Sorftime','market','five');
      for(const [key,label]of Object.entries(ctx.data._fiveMarkets.groups)){
        addTool('five-'+key,label+'市场', '五类市场 · 价格带、头部品牌与代表款',label+' 价格段 头部品牌 同档品牌 选品 市场 商业分析 走势 销量区间 '+(key==='hub'?'拓展坞':''),()=>{
          ctx.state.five={site:ctx.state.five?.site||ctx.state.market.site||'US',group:key,tab:'price'};ctx.open('market','five');
        },enabled);
      }
    }
    tool('brand','榜单份额','同站点前百榜单的品牌分布','市占率 品牌份额 市场占有率','market','brand');
    tool('portfolio','NOVOO 月报','按月份查自有品牌记录','novoo月度 月销量记录 自有品牌历史','market','portfolio');
    tool('reports','同行财报','核对营收、利润、现金流和报告原文','年报 季报 季度报告 半年报 财务报表 毛利率 现金流 五家公司','reports','finance');
    tool('forecast','销量预测与回测','查看历史误差及持平基线','预测与复盘 预测复盘 预测销量 需求预测','forecast');
    tool('ledger','预测复盘档案','回看已保存的预测','复盘档案 预测记录','ledger');
    tool('marine','海运预报','物流气象 · 航线、港口与风浪公报','天气 台风 海况 物流天气 港口 航运 海运费 海运天气 船期 物流气象','marine','sea');
    tool('air','空运天气','物流气象 · 出发与目的机场的实况和预报','机场天气 航班 机场预报 深圳机场 香港机场 能见度 机场风险 空运气象','marine','air');
    tool('season','气象月历','物流气象 · 多年同月与台风路径','12月天气 多年天气 历史气象 季节风险 历史台风 气候 物流月历 天气规律','marine','season');
    tool('orders','订单进度','查看订单阶段和物流测算','订单阶段 物流 日常测算','operations','orders');
    tool('people','人均测算','按输入的收入、利润与人数试算','人均利润 人效 人均产值','operations','people');
    tool('fx','汇率与报价试算','汇率换算与报价波动情景','汇率转换 汇率测算 兑换 成本测算 汇率计算器','operations','fx');
    tool('review','经营核查','本部门待核事项及相关数据','经营风险 风险核查 经营分析','review');
    for(const [page,title,detail,terms] of [
      ['product','产品验证','产品部 · 规格对照与上市前验证清单','产品对比 产品规格 上市清单'],
      ['design','设计取舍','设计部 · 竞品设计取舍库与双款对比','设计对比 两款设计对比 设计取舍库']]){
      addTool(page,title,detail,terms,()=>local===page?ctx.open('product'):other(page,'work-product'));
      tools.at(-1).tag=local===page?'工具':'去'+names[page];
    }
    for(const [target,title,terms,detail] of [
      ['hr-explorer','岗位与薪酬','岗位薪酬 岗位工资 职位薪资 工资 重点岗位 同业招聘 招人 人才招聘 招聘岗位 BOSS直聘','BOSS 直聘五家公司 · 按岗位、城市查月薪'],
      ['hr-list','岗位明细','招聘明细 招聘原题 在招职位','BOSS 直聘挂牌原题与工作地'],
      ['hr-watch','岗位上新跟踪','新增岗位 新增招聘','核对同一平台前后批次'],
      ['hr-jd','历史 JD','职位描述 任职要求 JD','按原采集窗口查阅脱敏摘要'],
      ['jobs-zhaopin','智联招聘','智联岗位 zhaopin','独立查看智联样本']]){
      addTool(target,title,'人力部 · '+detail,terms,()=>local==='hr'?openTarget(target):other('hr',target),()=>true);
      tools.at(-1).tag=local==='hr'?'人力':'去人力';
    }
    addTool('chat','AI 问看板','打开对话或在本页查数','ai对话 问答 聊天 查数 智能助手',()=>ctx.ask(null,null),()=>true);
    addTool('briefing','高管简报','切换到部门简报','一屏简报 重点 摘要',()=>{studio.setMode('briefing');q('.studio-briefing')?.scrollIntoView({block:'start'})});
    addTool('source','数据溯源','查找来源、日期与需核对的记录','数据来源 数据质量 过期 超期 异常明细',()=>q('#provbtn').click());
    function index(entries){
      const localMap=new Map(entries.map(e=>[e.number,e]));
      for(const [number,label,source] of dir.modules){
        const pages=dir.locations[number];if(!pages?.length)continue;
        const entry=localMap.get(number),owner=dir.chatOwners[number]||'';
        const pids=entry?entry.pids.map(s=>s.toUpperCase()):source;
        const dest=entry?local:pages[0];
        const name=shortTitle[number]||entry?.title||label;
        const title=owner&&!name.includes(owner)&&!shortTitle[number]?owner+' · '+name:name;
        const sub=pids.map(pid=>{
          const m=dir.series[pid],original=studio?.provOf(pid)?.title;
          const title=({P21:'美元兑人民币中间价',P22:'美元指数 DXY',P23:'美元兑离岸人民币',P24:'欧元兑人民币',P25:'英镑兑人民币'})[pid]||original||m?.[0]||pid;
          return {pid,title,text:plain([title,keys[pid],original,m?.[0]].join(' '))};
        });
        const short=owner.slice(0,2);
        const terms=owner?[short+label,short+name,short+label.replace(/^(?:营业|累计|季度)/,''),...(aliases[owner]||'').split(' ').map(v=>v+label)]:[];
        const body=plain([number,title,label,owner,aliases[owner],keys[number],entry?.text,...terms].join(' '));
        const x={number,entry,sub,body,title,dest,label,owner};
        byNumber.set(number,x);records.push(x);
      }
    }
    function moduleItem(r,match){
      const {entry,number,dest,owner}=r,pid=match?.pid;
      const status=blocked.has(number)?'缺观测数据':/^M(09[6-9]|100)$/.test(number)?'正式发布待核':'';
      let title=match&&r.sub.length>1?match.title:r.title;
      const data=pid&&ctx.data[pid],last=data?.rows?.at(-1);
      const health=pid&&g.DNSReadings.status(pid),snap=pid&&g.DNSReadings.snapshot(pid);
      const show=last&&!snap&&!health.blocked&&Number.isFinite(last[1])&&data.cols.length===1&&g.DNSAnalytics?.isPidEligible(pid);
      const unit=pid&&studio.unitOf(pid);
      const read=show?[studio.fmtVal(pid,last[1]),unit,last[0]].filter(Boolean).join(' '):
        health?.blocked?health.label:snap?[snap.kind,snap.day].filter(Boolean).join(' '):'';
      const info=entry?entry.detail.split(' · ')[0]:names[dest]+'部看板';
      const detail=[info,number,pid||r.sub.map(v=>v.pid).join(' / '),read,status,
        pid&&ctx.data._freshness?.[pid]?.verification_status==='not_checked'&&read?'未双源核验':''].filter(Boolean).join(' · ');
      const item={...entry,number,title,detail,pid,tag:entry?(pid||number):'去'+names[dest],key:number};
      if(!entry)item.run=()=>other(dest,'module-'+number+(pid?'-'+pid:''));
      if(entry&&local==='hr'&&!enabled()){
        item.tag='BOSS';item.detail='切至 BOSS 直聘 · '+detail;
      }
      return item;
    }
    function pins(){
      return (studio?.getPins()||[]).map(id=>records.find(r=>r.entry?.moduleId===id)).filter(Boolean);
    }
    const suggestions={
      strategy:['M018','M019','reports','rivals','hr-explorer'],marketing:['M113','M114','rivals','brand','M048'],
      product:['M113','M114','product','forecast','M117'],design:['M101','M115','M116','design'],
      hr:['hr-explorer','hr-list','hr-watch','hr-jd','jobs-zhaopin']
    };
    function shortcut(id){
      const r=byNumber.get(id);
      if(r)return moduleItem(r);
      return tools.find(t=>t.id===id&&t.allowed());
    }
    function find(query){
      if(!query){
        const saved=enabled()?pins():[];
        return [...saved.map(r=>({...moduleItem(r),tag:'★ 重点'})),
          ...suggestions[local].filter(id=>!saved.some(r=>r.number===id)).map(shortcut).filter(Boolean)];
      }
      const terms=query.normalize('NFKC').toLowerCase().trim().replace(/^(?:请帮我查|查询|查看|查一下|查找|查)(?=.{2,})/,'');
      const tokens=terms.replace(/^([mp]\d{1,3})(?=[\u4e00-\u9fa5])/,'$1 ').split(/\s+/).map(plain).filter(Boolean);
      if(!tokens.length)return [];
      const scored=[];
      if(tokens.length>1&&tokens.every(t=>/^[mp]\d+$/.test(t))){
        return [...new Set(tokens)].flatMap(t=>find(t));
      }
      for(const r of records){
        let hit=null,score=r.entry?10:0;
        const ok=tokens.every(t=>{
          if(/^m\d+$/.test(t)){score+=100;return Number(t.slice(1))===Number(r.number.slice(1))}
          if(/^p\d+[a-z]?$/.test(t)){
            const target=t.replace(/^p0*/,'P');
            hit=r.sub.find(v=>v.pid===target);score+=110;return !!hit;
          }
          const part=r.sub.find(v=>v.text.includes(t));
          if(part&&!hit)hit=part;
          if(plain(r.title).includes(t))score+=30;
          if(plain(r.title)===t)score+=60;
          if(part)score+=20;
          return !!part||r.body.includes(t)||(t==='汇率'&&r.number==='M018');
        });
        if(!ok)continue;
        // 同一卡片有多个匹配时逐条展示。查询“美元”可以分别选中中间价、指数和离岸汇率。
        const parts=hit&&r.sub.length>1?r.sub.filter(v=>tokens.every(t=>{
          if(/^p\d+$/.test(t))return v.pid===t.replace(/^p0*/,'P');
          // 有子指标与关键词匹配时，不应再用父标题把整组都选中。
          return v.text.includes(t)||(!r.sub.some(x=>x.text.includes(t))&&r.body.includes(t));
        })):[];
        if(parts.length>1)for(const part of parts)scored.push([score,moduleItem(r,part)]);
        else scored.push([score,moduleItem(r,hit)]);
      }
      for(const t of tools){
        if(t.allowed()&&tokens.every(s=>!/^([mp])\d+$/.test(s)&&t.text.includes(s))){
          const exact=plain(t.title)===tokens.join('')||(t.id==='five'&&/^(五类市场|五大品类|sorftime|同档参照|同定位品牌)$/.test(terms))||(t.id==='hr-explorer'&&/^(招聘|岗位|职位|招人|工资|薪酬|薪资|boss)$/.test(terms));
          scored.push([exact?100:(['hr-explorer','reports','marine','air','season','forecast','rivals','five'].includes(t.id)?44:t.id.startsWith('five-')?50:18),t]);
        }
      }
      if(g.DNSFindRival&&enabled()&&!/^[mp]\d+$/i.test(query)){
        const hit=g.DNSFindRival(query);
        if(hit)scored.push([70,{id:'rival',title:hit.title,detail:'竞品与渠道 · 打开品牌和商品明细',tag:'商品',run:hit.open}]);
      }
      return scored.sort((a,b)=>b[0]-a[0]).map(r=>r[1]);
    }
    function ask(s){return {title:'带到问看板',tag:'提问',detail:'仅填入问题，确认后再发送',run:()=>ctx.ask(null,s.slice(0,420))}}
    ws.bind({index,find,ask});
    function renderRail(){
      const aside=q('#workspaceNavigation');
      if(!aside)return;
      const section=q('.quick-rail',aside)||div('quick-rail');
      section.replaceChildren();
      const saved=pins();
      const list=saved.length?saved.map(r=>moduleItem(r)):suggestions[local].map(shortcut).filter(Boolean).slice(0,4);
      section.append(el('h3','',saved.length?'本页重点':'常用入口'));
      for(const item of list){
        const b=btn(item.title,()=>ws.jump(item,true),'quick-place');
        b.title=item.detail;b.append(el('span','','›'));section.append(b);
      }
      if(!saved.length)section.append(el('p','','点卡片上的 ☆，可固定到这里'));
      const foot=q('.rail-foot',aside);if(foot)foot.before(section);else aside.append(section);
    }
    renderRail();dash.addEventListener('dns:pins-change',renderRail);
    const hero=q('#workspaceOverview'),toolbar=q('.workspace-stage>.toolbar');
    const digest=q('.dept-digest');
    // 招聘和设计把自己的主内容放在图表控制和扩展阅读之前。
    if(local==='hr'&&q('#hr-talent')&&toolbar&&digest)q('#hr-talent').after(digest,toolbar);
    if(local==='design'&&toolbar&&digest&&q('.d-main>.mod'))q('.d-main>.mod').after(digest,toolbar);
    const compact=matchMedia('(max-width:610px)');
    const search=q('#moduleSearch'),coverage=q('.coverage-summary>summary');
    function searchHint(){
      search.placeholder=compact.matches?'全局搜索':'搜索指标、公司、工具或编号';
      if(coverage)coverage.textContent=compact.matches?'数据说明':'数据范围与说明';
    }
    searchHint();compact.addEventListener('change',searchHint);
    function setTopOffset(){
      const height=Math.ceil(q('.mast')?.getBoundingClientRect().height||0);
      const nav=q('#workspaceNavigation');
      const navH=innerWidth<1280&&nav?.getClientRects().length?Math.ceil(q('.rail-head',nav).getBoundingClientRect().height)+6:0;
      dash.style.setProperty('--desk-header',height+'px');
      dash.style.setProperty('--desk-offset',(height+navH+14)+'px');
    }
    setTopOffset();
    const observer=new ResizeObserver(setTopOffset);
    observer.observe(q('.mast'));observer.observe(q('.rail-head'));
    const palette=q('[data-open-palette] span');
    if(palette)palette.textContent='模块目录';
    const modeSwitch=q('.department-top .studio-mode-switch'),actionBar=q('.department-top .studio-action-bar');
    if(actionBar&&modeSwitch){
      const controls=q('.studio-quick-actions',actionBar),menu=el('details','desk-actions');
      const label=el('summary','','更多操作');
      menu.append(label);actionBar.append(menu);
      function fold(){if(compact.matches)menu.append(controls);else{menu.open=false;actionBar.insertBefore(controls,menu)}}
      fold();compact.addEventListener('change',fold);
      document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))menu.open=false});
      menu.addEventListener('click',e=>{if(e.target.closest('button'))menu.open=false});
      menu.addEventListener('keydown',e=>{if(e.key==='Escape'){menu.open=false;label.focus()}});
    }
    // 入口展示已核定快照的独立观测，点击回到原卡，日期和资格直接随数据变化。
    const strip=el('section','desk-readings');
    strip.setAttribute('aria-label',names[local]+'常看指标，点击查看原始数据');
    function reading(id,pid,label,value,unit,date,note,series){
      if(!byNumber.get(id)?.entry)return;
      const tag=el('span','desk-name',label),amount=put(el('strong',''),el('b','',value),el('small','',unit));
      const meta=el('span','desk-date',[date,note].filter(Boolean).join(' · '));
      const tile=btn('',()=>ws.open(id,pid),'desk-reading');
      tile.dataset.reading=pid||id;
      const body=div('desk-value',amount);
      if(series?.length>=3){
        const graph=el('span','desk-line');
        graph.innerHTML=studio.miniSparkSvg(series,'currentColor',82,30);
        graph.title='最近 '+series.length+' 个有效观测，按时间排序';body.append(graph);
      }
      tile.append(tag,body,meta);
      tile.title='打开 '+id+' '+label+'，查看口径与来源';strip.append(tile);
    }
    function series(id,pid,label,unit,digits,col=1){
      const data=ctx.data[pid],f=ctx.data._freshness?.[pid],rows=data?.rows||[],last=rows.at(-1);
      if(!g.DNSAnalytics?.isPidEligible(pid)||f?.retained_previous||!last||!Number.isFinite(last[col]))return;
      const recent=rows.slice(-24).map(r=>r[col]);
      reading(id,pid,label,num(last[col],digits),unit,last[0],f?.verification_status==='pass'?'':'未双源核验',recent.every(Number.isFinite)?recent:null);
    }
    function top(id,pid,label){
      const source=g.TOPS?.[pid],stats=source?.sample_stats;
      if(!g.DNSAnalytics?.isPidEligible(pid)||stats?.currency!=='USD'||!Number.isFinite(stats.median_price)||!stats.priced_count)return;
      reading(id,pid,label,'$'+num(stats.median_price,2),'中位价',source.date,stats.priced_count+' 款有价样本');
    }
    if(local==='strategy'){
      series('M018','P21','美元兑人民币中间价','元/美元',4);
      series('M019','P26','伦铜 CFD 报价','美元/吨',2);
      series('M028','P36','布伦特原油','美元/桶',3);
      series('M029','P37','集装箱运价 SCFI','点',2);
    }else if(local==='marketing'){
      top('M047','P66','美国站线材榜');
      top('M048','P68','美国站手机充电配件榜');
      const tile=el('div','desk-watch');strip.append(tile);
      function updateWatch(){
        const site=q('#lt-M113-site')?.value,sub=q('#lt-M113-sub')?.value,brand=q('#lt-M113-brand')?.value;
        const node=g.DNSRivals.current(ctx.data._rivals,site,sub);
        tile.replaceChildren();
        if(!node){tile.hidden=true;return}
        const r=g.DNSLocalFacts.prices(node,brand);
        const who=brand?g.DNSRivals.brands(node).get(brand)?.name:'全部竞品';
        tile.hidden=false;
        const b=btn('',()=>ws.open('M113'),'desk-reading');b.dataset.reading='M113';
        b.append(el('span','desk-name',ctx.payload.market.sites[site]+node.label+' · '+who+' 同款比价'),
          div('desk-value',el('strong','',r.paired?r.down+' 款降价，'+r.up+' 款涨价':'缺可比价格')),
          el('span','desk-date',r.paired?node.previous+' 至 '+node.date+' · 共 '+r.paired+' 款':node.date+' · 可查看上架线索'));
        tile.append(b);
      }
      updateWatch();
      dash.addEventListener('change',e=>{if(e.target.id?.startsWith('lt-M11'))queueMicrotask(updateWatch)},true);
    }else if(local==='product'){
      series('M034','P44','全球智能手机季度出货量','百万台',1);
      series('M041','P56','WPC 收录的 Qi2 认证','项',0);
      top('M048','P68','美国站手机充电配件榜');
    }
    if(strip.children.length){
      strip.style.setProperty('--reading-count',strip.children.length);
      hero.after(strip);
    }
    const target=document.documentElement.dataset.boardFocus;
    if(target)window.addEventListener('load',()=>openTarget(target),{once:true});
    return {openTarget};
  }
  g.DNSDiscovery=Object.freeze({mount});
})(window);

