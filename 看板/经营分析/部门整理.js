/* 每个部门独立复用本页资料。计划说明仍可查看，能回答的部分直接链接已有证据。 */
(function(global){
  'use strict';
  const {q,el,put,div,txt,btn,num,table}=global.DNSWorkbenchUI;
  const R=global.DNSRivals;
  const card=id=>q('[data-module-number="'+id+'"]');
  function go(target) {
    if(!target)return;
    if(target.closest('[data-copanel]')?.hidden)global.DNSRevealCard?.(target);
    target.tabIndex=-1;target.focus({preventScroll:true});target.scrollIntoView({block:'start',behavior:'instant'});
  }
  function digest(ctx){
    const lens=q('#deptLens'),brief=q('.focus-section'),ticker=q('.workspace-stage>.ticker');
    if(!lens||!brief)return;
    const title={index:'宏观、原料与同行速览',marketing:'新品、榜单与拆解速览',product:'新品、规格与终端需求速览',design:'拆解、评测与设计速览',hr:'岗位、公告与业务背景速览'}[ctx.page];
    const group=el('details','dept-digest');
    const line=put(el('summary'),el('strong','',title),el('span','','部门导读与原始资料'));
    const content=div('dept-digest-body');
    lens.before(group);group.append(line,content);
    content.append(lens,brief);if(ticker)content.append(ticker);
    group.addEventListener('toggle',()=>{if(group.open)global.dispatchEvent(new Event('resize'))});
    const hero=q('#workspaceOverview');
    if(hero){
      hero.classList.add('department-top');
      const range=q('.coverage-summary',hero);
      const top=q('.hero-topline',hero),date=q('.hero-date',hero);
      if(range&&top&&date){
        range.append(top,date);
      }
    }
    const clock=q('.hero-date span');if(clock)clock.textContent='基础指标最新观测';
    const subtitle=q('.hero-date small');if(subtitle)subtitle.textContent='专项数据各标采集日';
    const dash=q('#dns-dash');dash.dataset.departure=ctx.page;
    if(ctx.page==='design'){
      const highlights=div('da-scope dept-design');
      const intro=div('dept-design-copy',el('strong','','从样品拆解到设计取舍'),
        txt('先看结构、散热与材料，再核对公开体验和同类商品的量价表现。'));
      const ops=div('da-row',btn('两款设计对比',()=>{
        ctx.open('product');
        const tabs=q('#dnsProductMount')?.querySelectorAll('[data-prd-focus^="tab:"]');
        tabs?.[1]?.click();
      },'da-button da-primary'),btn('查看拆解原文',()=>go(card('M101'))),btn('查看体验主题',()=>go(card('M116'))));
      highlights.append(intro,ops);q('#dns-workbench').after(highlights);
    }
  }
  function mount(ctx){
    digest(ctx);
    const m=ctx.payload.market, db=ctx.data._rivals;
    const node=(sub='dock',site='US')=>R.current(db,site,sub);
    const dock=node(), work=ctx.state.market;
    function show(z,brand='',asin='',mode='rivals',options={}){
      if(!z)return;
      work.site=z.site;work.archiveSub=z.archived?z.sub:'';work.sub=z.archived?'usb':z.sub;
      work.rivalUI={metric:'qty',sort:'qty',page:1,brand:R.norm(brand),other:'',query:'',filter:'',linkAsin:asin,listPage:0,route:true,...options};
      ctx.open('market',mode);
    }
    if(ctx.page!=='hr'&&db){
      global.DNSOpenRivals=()=>{
        if(q('#dns-dash')?.dataset.studioMode==='briefing')global.DNSStudio?.setMode('full');
        ctx.open('market','rivals');
      };
      global.DNSFindRival=query=>{
        let text=query.normalize('NFKC').trim().replace(/^(?:查找|查|竞品|品牌|商品|asin)\s*/i,'');
        if(!text||text.length>90)return null;
        const sites=global.DNSLookup.getSites(text);
        if(sites.length>1)return null;
        const site=sites[0]||work.site;
        if(sites.length)text=text.replace(m.sites[site],'').replace(/(?:美国|英国|日本|德国|法国|意大利|西班牙)?站点?|美区|美亚|德区|德亚|英区|英亚|日区|日亚|\b(?:US|UK|GB|DE|FR|IT|ES|JP)\b/ig,' ').trim();
        const nodes=db.nodes.filter(n=>n.site===site);
        const full=nodes.slice().sort((a,b)=>b.label.length-a.label.length).find(n=>text.includes(n.label));
        const common=[['扩展坞','dock'],['拓展坞','dock'],['充电宝','bank'],['移动电源','bank'],['手机充电器','wall'],['充电器','wall'],['墙充','wall'],['数据线','usb'],['耳机','in_ear'],['防丢器','tag']].find(([s])=>text.includes(s));
        const category=full?.sub||common?.[1];
        if(category)text=text.replace(full?.label||common[0],'');
        const value=R.term(text.replace(/(?:月销量|销售额|销量|竞品|商品|品牌)/g,'').trim());
        if(!value&&!category)return null;
        const onSite=category?nodes.filter(n=>n.sub===category):nodes;
        const active=node(work.archiveSub||work.sub,site);
        if(!category&&active)onSite.unshift(active);
        const isAsin=/^[a-z0-9]{10}$/.test(value);
        for(const n of onSite){
          const prefix=m.sites[n.site]+' · '+n.label+' · ';
          if(!value)return {title:prefix+'竞品销售',open:()=>show(n)};
          const r=isAsin?n.rows.find(r=>R.norm(r[0])===value):null;
          const b=r?R.brands(n).get(R.norm(r[2])):R.brands(n).get(value);
          if(!b)continue;
          return {title:prefix+b.name+(r?' '+r[0]:'')+' · 竞品销售',open:()=>show(n,b.name,r?.[0]||'')};
        }
        return null;
      };
      q('#dnav .dept-entry')?.addEventListener('click',()=>{
        if(global.DNSStudio?.getMode()==='briefing')global.DNSStudio.setMode('full');
        if(ctx.page==='design')ctx.open('product');
        else global.DNSOpenRivals();
      });
    }
    function pendingDisclosure(id,title,statement,actions,tag){
      const c=card(id);if(!c)return;
      c.classList.add('dept-observed');
      const marker=c.querySelector('.c-planned');if(marker)marker.textContent=tag;
      const code=c.querySelector('.plan-code-tag');if(code)code.title='型号与日期需核对品牌原文';
      const foot=c.querySelector('.plan-foot span:last-child');if(foot)foot.textContent='仅有公告入口，缺少具体型号与正式发布日';
      const slot=div('da-scope dept-observation',el('strong','',title),txt(statement),div('da-row',...actions));
      c.querySelector('.card-top')?.after(slot);
      const detail=c.querySelector('[data-detail-module]');
      if(detail)detail.firstChild.textContent='查看原规划';
    }
    const jump=(id,text)=>btn(text,()=>go(card(id)),'da-button');
    const peer=(key,label,mods)=>{
      const c=card(key);if(!c||!db)return;
      const found=mods.map(sub=>node(sub)).filter(Boolean).map(n=>[n,R.brands(n).get(label.toLowerCase())])
        .filter(([,b])=>b).sort((a,b)=>b[1].units-a[1].units)[0];
      if(!found)return;
      const [z,b]=found;
      const button=btn(label+' · '+z.label+'销量',e=>{e.stopPropagation();show(z,b.name)},'da-link');
      c.append(div('da-scope dept-brand-link',button));
    };
    if(dock){
      const first=card('M043'),second=card('M044');
      if(first&&second){
        first.classList.add('da-replaced');second.classList.add('da-replaced');
        const cases=['dock','bank','usb','wall','in_ear','tag'].map(sub=>node(sub)).filter(Boolean);
        const rows=cases.map(z=>{
          const b=[...R.brands(z).values()].filter(b=>!b.own).sort(R.by('qty'))[0];
          if(!b)return [z.label,'无品牌明细','—','—','—'];
          return [btn(z.label,()=>show(z,b.name),'da-link'),b.name,num(b.units),R.money(b.amount,z),b.covered+' / '+b.rows.length];
        });
        first.prepend(div('da-scope da-inline',el('h3','da-sub','美国站各类目的走量品牌'),
          txt('按同类目商品检索样本的销量排序。点击细类，查看该品牌的具体商品和同类对手。'),
          table(['细类','样本内走量品牌','月销量（件）','已知月销售额（美元）','有金额款 / 总款'],rows,'美国站竞品销售速查'),
          txt('Sorftime · '+m.asOf+' 采集。不同细类存在重复商品，金额缺失的款不计入销售额。','da-small')));
        const own=R.brands(dock).get('novoo');
        second.prepend(div('da-scope da-inline',el('h3','da-sub','NOVOO 在同类商品中的位置'),
          txt(own?'美国站笔记本扩展坞样本中，NOVOO 有 '+own.rows.length+' 款、预估月销 '+num(own.units)+' 件，已知销售额 '+R.money(own.amount,dock)+'。仅与同批商品比较。':'当前没有同口径的 NOVOO 商品，不能据此记为零。'),
          div('da-row',own?btn('与 Anker 对照',()=>show(dock,'Anker','','rivals',{other:'novoo'})):null,
            btn('查看 NOVOO 月度记录',()=>ctx.open('market','portfolio')),btn('查看榜单份额',()=>show(dock,'','','brand')))));
      }
      for(const [id,brand] of [['M105','Baseus'],['M106','CUKTECH'],['M107','iWALK'],['M108','SHARGE'],['M109','Vention']]){
        peer(id,brand,['wall','bank','usb','dock','usb_hub']);
      }
    }
    for(const [id,source,name] of [['M071','M067','奥海科技'],['M079','M075','佳禾智能'],['M087','M083','海能实业']]){
      if(card(source))pendingDisclosure(id,name+' · 发布待核','尚无可同时核对品牌归属、具体型号和正式发布日期的清单。可从本公司的原始披露核实。',[jump(source,'查看公司公告')],'缺型号证据');
    }
    global.DNSLocalTopics.mount(ctx,{show,go,card});
    // 原目录和检索 ID 不变，避免同一页重复展示计划索引、计划卡和跳转按钮。
    const roadmap=q('.roadmap-overview-panel');
    if(roadmap&&q('.dept-observed'))roadmap.remove();
    const missing=['M053','M054'].map(card).filter(Boolean);
    if(missing.length===2&&missing[0].parentElement===missing[1].parentElement){
      const row=missing[0].parentElement;
      const group=el('details','dept-restricted');
      const summary=el('summary','','评论数据暂缺 · 差评关键词与评论增速');
      row.before(group);group.append(summary,row);
      for(const c of missing)c.addEventListener('focusin',()=>{group.open=true});
    }
    // 旧卡定位保持可达，定位时先展开当前部门的收纳区。
    document.addEventListener('click',e=>{
      if(!e.target.closest?.('[data-mid],.workspace-search-result,[data-detail-module],[data-target-mid]'))return;
      const mid=e.target.closest('[data-detail-module],[data-target-mid]')?.dataset;
      if(/^M05[34]/.test(mid?.detailModule||mid?.targetMid||''))q('.dept-restricted')?.setAttribute('open','');
    },true);
  }
  global.DNSDepartment=Object.freeze({mount});
})(window);
