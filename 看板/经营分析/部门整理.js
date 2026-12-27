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
        const value=R.term(query.replace(/^(?:查找|查|竞品|品牌|商品|asin)\s*/i,''));
        if(!value||value.length>90)return null;
        const isAsin=/^[a-z0-9]{10}$/.test(value);
        const onSite=db.nodes.filter(n=>n.site===work.site);
        const active=node(work.archiveSub||work.sub,work.site);
        if(active)onSite.unshift(active);
        for(const n of onSite){
          const r=isAsin?n.rows.find(r=>R.norm(r[0])===value):null;
          const b=r?R.brands(n).get(R.norm(r[2])):R.brands(n).get(value);
          if(!b)continue;
          return {title:m.sites[n.site]+' · '+n.label+' · '+b.name+(r?' '+r[0]:'')+' · 竞品销售',open:()=>show(n,b.name,r?.[0]||'')};
        }
        return null;
      };
      q('#dnav .dept-entry')?.addEventListener('click',()=>{
        if(global.DNSStudio?.getMode()==='briefing')global.DNSStudio.setMode('full');
        if(ctx.page==='design')ctx.open('product');
        else global.DNSOpenRivals();
      });
    }
    function install(id,title,statement,actions,tag='已有观察'){
      const c=card(id);if(!c)return;
      c.classList.add('dept-observed');
      const marker=c.querySelector('.c-planned');if(marker)marker.textContent=tag;
      const code=c.querySelector('.plan-code-tag');if(code)code.title='保留原规划编号，以下为本页现有证据';
      const foot=c.querySelector('.plan-foot span:last-child');if(foot)foot.textContent='原规划范围另列，可用证据见上方';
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
      const withPrice=dock.rows.filter(r=>r[9]?.[2]&&r[6]&&r[9][2]!==r[6]&&!['novoo','wie'].includes(R.norm(r[2])));
      const example=withPrice[0];
      if(example)install('M113','美国站扩展坞 · 同款页面价变化',
        example[2]+' '+example[0]+' 在 '+dock.previous+' 和 '+dock.date+' 的页面价分别为 '+R.money(example[9][2],dock)+' 和 '+R.money(example[6],dock)+'。这是两次页面观察，无法识别所有促销与套装变化。',
        [btn('核对同款量价',()=>show(dock,example[2],example[0])),btn('查看近半年上架款',()=>show(dock,example[2],'','rivals',{filter:'new',sort:'new'}))]);
      const signal=ctx.payload.opportunity.nodes.find(a=>a.site==='US'&&a.sub==='dock');
      if(signal?.bands?.length){
        const band=signal.bands.slice().sort((a,b)=>b.units-a.units)[0];
        const cheap=band.label==='低于 75'?'低于样本中位价 75% 的商品':'相对价格指数为“'+band.label+'”的商品';
        install('M114','美国站扩展坞 · 需求集中在哪个价位',
          cheap+'有 '+num(band.n)+' 款，贡献有价样本销量的 '+num(band.unitsPct,1,'%')+'。样本中位价为 '+R.money(Math.round(signal.medianUSD*100),dock)+'，不代表建议定价。',
          [btn('展开价位与标题证据',()=>show(dock,'','','opportunity')),btn('核对类目预测误差',()=>show(dock,'','','forecast'))]);
      }
      if(signal?.signals?.length){
        const hint=signal.signals[0], item=hint.proof;
        install('M115','美国站扩展坞 · '+hint.label,
          num(hint.n)+' / '+num(signal.unitsN)+' 个有效商品的标题出现此类表述。可从 '+item.brand+' '+item.asin+' 核对兼容性声明，再用样机验证。',
          [btn('查看样品量价',()=>show(dock,item.brand,item.asin)),btn('打开设计取舍',()=>ctx.open('product'))]);
      }
      for(const [id,brand] of [['M063','Anker'],['M095','UGREEN']]){
        const edge=new Date(Date.parse(dock.date)-180*86400000).toISOString().slice(0,10);
        const hits=R.brands(dock).get(R.norm(brand))?.rows.filter(r=>r[7]&&r[7]>edge)||[];
        const r=hits[0];
        if(r)install(id,brand+' · 美国站扩展坞上架线索',
          '近 180 天有 '+hits.length+' 款具备上架记录。'+r[0]+' 上架日 '+r[7]+'，预估月销 '+num(r[4])+' 件。上架时间不能当作公司正式发布日期。',
          [btn('查看上架商品',()=>show(dock,brand,'','rivals',{filter:'new',sort:'new'}))],'渠道线索');
        else if(R.brands(dock).has(R.norm(brand)))install(id,brand+' · 美国站扩展坞',
          '当前未核到近 180 天上架的有效样本。可查看已收录商品，不能推断公司没有发布新品。',
          [btn('核对在售样本',()=>show(dock,brand))],'发布待核');
      }
      for(const [id,brand] of [['M105','Baseus'],['M106','CUKTECH'],['M107','iWALK'],['M108','SHARGE'],['M109','Vention']]){
        peer(id,brand,['wall','bank','usb','dock','usb_hub']);
      }
    }
    for(const [id,source,name] of [['M071','M067','奥海科技'],['M079','M075','佳禾智能'],['M087','M083','海能实业']]){
      if(card(source))install(id,name+' · 发布待核','尚无可同时核对品牌归属、具体型号和正式发布日期的清单。可从本公司的原始披露核实。',[jump(source,'查看公司公告')],'缺型号证据');
    }
    if(ctx.page==='hr'){
      const raw=q('#hr-talent-data');
      if(raw){
        const data=JSON.parse(raw.textContent), t=data.totals, all=data.all;
        const other=()=>{q('#dns-hr-channel .da-channel-top .da-hroptions button:nth-child(2)')?.click();go(q('#dns-hr-channel'))};
        install('M118','BOSS 直聘 · '+data.cutoff_date,
          '五家企业共 '+num(t.n)+' 条非实习挂牌。技术方向中，平台明确标注 '+num(t.officialTech)+' 条，另有 '+num(t.inferredTech)+' 条按标题推断。',
          [btn('查看技术方向',()=>go(q('#hr-tech-matrix'))),btn('单独查看智联',other)]);
        install('M119','BOSS 直聘 · 挂牌月薪',
          num(t.monthly)+' 条月薪岗位的区间中点中位数为 '+num(all.mid[1],1)+' 千元。另有 '+t.hourly+' 条时薪岗位不参加月薪统计。',
          [btn('查看条件分布',()=>go(q('#hr-profile-charts'))),btn('检索具体岗位',()=>go(q('#hr-explorer')))]);
      }
      const staff=ctx.payload.filings.reports.filter(r=>r.staff&&r.term==='2025年报');
      if(staff.length)install('M120','2025 年报 · 各公司人员构成',
        staff.map(r=>r.company+' '+num(r.staff.total)+' 人').join('，')+'。年报人数与平台挂牌分开核对，无法据此判断净增人员。',
        [btn('查看人员结构与年报原页',()=>ctx.open('reports','staff'))],'年报观察');
    }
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
