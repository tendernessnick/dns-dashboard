/* 只挂载当前页已登记的专题。所有原文和数值均来自与本页一起打包的公开资料。 */
(function(g){
  'use strict';
  const {el,put,div,txt,btn,select,anchor,num,pct,table,summary,q}=g.DNSWorkbenchUI;
  const R=g.DNSRivals,F=g.DNSLocalFacts;
  const share=x=>num(x,x>0&&x<1?3:1,'%');
  const keyOf=z=>z.site+'/'+z.sub;
  const note=s=>txt(s,'lt-fact');
  const action=(title,fn)=>btn(title,fn,'da-link');
  const pill=(key,value)=>div('lt-measure',el('span','',key),el('b','',value));
  const measures=(...pairs)=>div('lt-measures',...pairs.map(([k,v])=>pill(k,v)));
  const rowsLimit=4;
  const pages=ctx=>[ctx.page==='index'?'strategy':ctx.page];
  const textTitle=host=>q('.card-top .t',host.closest('.card')).textContent;
  function draw(mount,items){
    const previous=q('select:focus',mount)?.id;
    mount.replaceChildren(...items.filter(Boolean));
    if(previous)q('#'+previous,mount)?.focus({preventScroll:true});
  }
  function attach(ctx,id,host,title,source,date,body,url=''){
    const item={title,source,date,summary:body,url};
    // 供详情、离线查数和用户主动开启的云端对话复用。没有表单和岗位明细。
    host.dataset.brief=body;
    host.dataset.reference=source+' · '+date;
    ctx.localBriefs.set(id,item);
    ctx.topicRevision=(ctx.topicRevision||0)+1;
    g.DNSChatSources?.register({visibility:'public',id,title:textTitle(host),pages:pages(ctx),items:[item]});
  }
  function productLine(z,r,open){
    return div('lt-product',action(r[2]+' '+r[0],()=>open(z,r[2],r[0])),el('span','',R.productName(r,z)));
  }
  function priceCard(ctx,host,z,controls,scope,redraw,open){
    const data=F.prices(z,scope.brand,scope.view);
    const brand=data.brands.find(x=>x[0]===scope.brand)?.[1]||'全部竞品';
    const modes=[['changed','有变价'],['down','降价'],['up','涨价'],['all','全部可比'],['new','近 180 天上架']];
    const set=(k,v)=>{scope[k]=v;scope.page=0;redraw()};
    controls.append(select('竞品品牌',[['','全部竞品'],...data.brands],scope.brand,v=>set('brand',v),'lt-M113-brand'),
      select('观察范围',modes,scope.view,v=>set('view',v),'lt-M113-view'));
    const title=ctx.payload.market.sites[z.site]+' · '+z.label+' · '+brand;
    const mode=modes.find(([k])=>k===scope.view)[1];
    const fresh=scope.view==='new';
    const top=data.rows[0], limit=num(data.rows.length);
    const old=z.previous&&z.previous<z.date;
    const fact=fresh?'有上架日期的 '+num(data.knownDates)+' 款中，近 180 天上架 '+num(data.recent)+' 款。':
      !old?'该细类只有一次价格观察，无法判断价格涨跌。':
      data.paired?z.previous+' 至 '+z.date+'，有 '+num(data.paired)+' 款两次价格可比。其中 '+num(data.down)+' 款降价、'+num(data.up)+' 款涨价，'+num(data.same)+' 款不变。':'没有两次页面价均有效的同款商品。';
    const start=scope.page*rowsLimit;
    const lines=data.rows.slice(start,start+rowsLimit).map(r=>{
      const price=fresh?r[7]:R.money(r[9][2],z)+' → '+R.money(r[6],z);
      const detail=fresh?'页面价 '+R.money(r[6],z):'已知月销额 '+R.money(r[5],z);
      return div('lt-price-row',productLine(z,r,open),
        div('lt-values',el('b','',price),el('span','',num(r[4])+' 件 · '+detail)));
    });
    const head=div('lt-scope',el('strong','',title),el('span','',z.date+' · '+R.unit(z)));
    const brief=!top?'':fresh?top[2]+' '+top[0]+' 上架日 '+top[7]+'，预估月销 '+num(top[4])+' 件。':
      top[2]+' '+top[0]+' 的页面价由 '+R.money(top[9][2],z)+' 变为 '+R.money(top[6],z)+'，本次预估月销 '+num(top[4])+' 件。';
    const output=lines.length?div('lt-list',...lines):txt(!data.total?'本节点缺少有明确品牌和正销量的竞品，不能按零销量解读。':
      !old&&!fresh?'可切换到近 180 天上架，或选择有两次样本的美国站细类。':'当前筛选没有匹配商品。可改看全部可比或切换品牌。','da-note');
    const pager=data.rows.length>rowsLimit?div('lt-pager'):null;
    if(pager){
      const turn=(n,k)=>{
        scope.page+=n;redraw();
        (q('[data-turn="'+k+'"]:not(:disabled)',host)||q('.lt-pager button:not(:disabled)',host))?.focus({preventScroll:true});
      };
      const prev=btn('上一页',()=>turn(-1,'prev')),next=btn('下一页',()=>turn(1,'next'));
      prev.dataset.turn='prev';next.dataset.turn='next';
      prev.disabled=start===0;next.disabled=start+rowsLimit>=data.rows.length;
      pager.append(prev,el('span','',num(start+1)+'–'+num(start+lines.length)+' / '+limit),next);
    }
    const actions=div('da-row',top?action('导出 '+limit+' 款',()=>R.rowCsv(z,data.rows,ctx.payload.market,'M113_'+mode)):null,
      action('核对品牌商品',()=>open(z,brand==='全部竞品'?'':brand)));
    draw(host,[controls,head,note(fact),top?txt(mode+' · '+limit+' 款，按'+(fresh?'上架日':'本次预估月销量')+'排序，点商品编号核对详情。','da-small'):null,output,pager,actions]);
    attach(ctx,'M113',host,title+' · '+mode,'Sorftime · '+z.site+' '+z.id,z.date,
      fact+brief+'页面价和上架日仅代表渠道记录，非公司正式发布或实际成交。');
  }
  function opportunityCard(ctx,host,z,s,controls,open){
    const bands=F.bands(s),title=ctx.payload.market.sites[z.site]+' · '+z.label;
    const volume=bands.slice().sort((a,b)=>b.units-a.units)[0];
    const gap=bands.slice().sort((a,b)=>b.gap-a.gap)[0];
    const label=b=>({'低于 75':'低于 75','75 至不足 100':'75 至 <100','100 至不足 150':'100 至 <150','150 及以上':'150 及以上'}[b.label]||b.label);
    const line=volume?'指数“'+label(volume)+'”价位的样本销量最高，'+num(volume.n)+' 款贡献 '+share(volume.unitsPct)+' 的有价样本销量。':
      '这组样本有 '+num(s?.priceN)+' 款价格可用，父体样本 '+num(s?.base)+' 款。未满足至少 20 款且覆盖 80% 的要求，暂不分价位。';
    const median=z.site==='US'&&s?.medianUSD>0?'$'+num(s.medianUSD,Number.isInteger(s.medianUSD*100)?2:3):'';
    const basis=volume?'本站本类中位价'+(median?' '+median:'')+'对应指数 100。覆盖全部品牌的有价样本 '+num(s.priceN)+' 款、'+num(s.priceVolume)+' 件。':'';
    const bars=div('lt-bands');
    for(const b of bands){
      const bar=el('i');bar.style.width=Math.max(0,Math.min(100,b.unitsPct))+'%';
      const dot=el('em');dot.style.left=Math.max(0,Math.min(100,b.nPct))+'%';
      const rail=div('lt-rail',bar,dot);rail.setAttribute('aria-hidden','true');
      bars.append(div('lt-band',el('span','',label(b)),rail,el('b','',share(b.unitsPct)),el('span','',share(b.nPct))));
    }
    const hint=gap?.gap>0.05?'指数“'+label(gap)+'”的销量占比比款数占比高 '+num(gap.gap,1)+' 个百分点。可先核对这个价位的套装数量和标题卖点。':'';
    draw(host,[controls,div('lt-scope',el('strong','',title),el('span','',z.date)),note(line),
      volume?txt(basis,'da-small'):null,
      volume?div('lt-plot',div('lt-band lt-legend',el('span','','价格指数'),el('span','','色条为销量，竖线为款数'),el('span','','销量占比'),el('span','','款数占比')),bars):null,
      hint?txt(hint,'lt-next'):null,
      div('da-row',action('核对价格带与标题',()=>open(z,'','','opportunity')),action('查看类目回测',()=>open(z,'','','forecast')))]);
    attach(ctx,'M114',host,title+' · 有价商品','Sorftime 选型证据 · '+z.site+' '+z.id,z.date,
      line+basis+hint+'不能外推为全市场需求。');
  }
  function designCard(ctx,host,z,s,controls,state,redraw,open){
    const signals=F.design(s);
    const current=signals.find(r=>r.label===state.signal)||signals[0];
    const title=ctx.payload.market.sites[z.site]+' · '+z.label;
    if(!current){
      const text='当前细类没有达到覆盖要求的设计标签，可查看具体商品，但不能据此判断设计特征不存在。';
      draw(host,[controls,note(text),action('核对现有商品',()=>open(z))]);
      attach(ctx,'M115',host,title,'Sorftime 标题样本 · '+z.id,z.date,text);return;
    }
    controls.append(select('设计特征',signals.map(x=>x.label),current.label,v=>{state.signal=v;redraw()},'lt-M115-signal'));
    const proof=current.proof;
    const row=z.rows.find(r=>r[0]===proof.asin&&F.norm(r[2])===F.norm(proof.brand));
    const fact='有 '+num(current.n)+' / '+num(s.unitsN)+' 款标题提到“'+current.label+'”，对应 '+num(current.units)+' 件，约占该组有效销量的 '+share(current.unitsPct)+'。';
    const prooftext=proof.brand+' '+proof.asin+' · '+proof.match;
    const sample=div('lt-sample',row?productLine(z,row,open):el('strong','',prooftext),txt('标题片段　'+proof.title,'da-small'));
    draw(host,[controls,div('lt-scope',el('strong','',current.trade[0]),el('span','',z.date)),note(fact),sample,
      txt('样机核对　'+current.trade[1],'lt-next'),div('da-row',
        action('打开设计取舍',()=>ctx.open('product')),action('核对同类证据',()=>open(z,'','','opportunity')))]);
    attach(ctx,'M115',host,title+' · '+current.label,'Sorftime 标题样本 · '+z.id,z.date,
      fact+prooftext+'。样机待核项：'+current.trade[1]+'标题不能证明性能。');
  }
  function marketTopics(ctx,hosts,open){
    const db=ctx.data._rivals,pack=ctx.payload.opportunity;
    if(!db||!pack||db.asOf!==pack.asOf){
      hosts.forEach(host=>draw(host,[txt('商品与选型资料日期未对齐，本次暂停比较。','da-alert')]));return;
    }
    const evidence=new Map(pack.nodes.map(s=>[keyOf(s),s]));
    const nodes=db.nodes.filter(r=>!r.archived&&r.date===db.asOf&&evidence.get(keyOf(r))?.id===r.id);
    if(!nodes.length){hosts.forEach(h=>draw(h,[txt('没有同批次的类目记录。','da-alert')]));return}
    let z=nodes.find(n=>n.site==='US'&&n.sub==='dock')||nodes[0];
    const scope={brand:R.brands(z).has('anker')?'anker':'',view:'changed',signal:'',page:0};
    function change(n){
      z=n;scope.brand='';scope.view=z.previous?'changed':'new';scope.signal='';scope.page=0;paint();
    }
    function paint(){
      const s=evidence.get(keyOf(z)),list=nodes.filter(n=>n.site===z.site);
      for(const [id,host] of hosts){
        const sites=Object.entries(ctx.payload.market.sites).filter(([site])=>nodes.some(n=>n.site===site));
        const controls=div('lt-filters',select('站点',sites,z.site,k=>{
          const choices=nodes.filter(n=>n.site===k);
          change(choices.find(n=>n.sub===z.sub)||choices[0]);
        },'lt-'+id+'-site'),select('细类',list.map(n=>[n.sub,n.label]),z.sub,k=>change(list.find(n=>n.sub===k)),'lt-'+id+'-sub'));
        if(id==='M113')priceCard(ctx,host,z,controls,scope,paint,open);
        if(id==='M114')opportunityCard(ctx,host,z,s,controls,open);
        if(id==='M115')designCard(ctx,host,z,s,controls,scope,paint,open);
      }
    }
    paint();
  }
  function hiring(ctx,hosts,go){
    const source=q('#hr-talent-data');
    if(!source){
      hosts.forEach(h=>draw(h,[txt('没有通过核验的同批 BOSS 挂牌，暂不展示。','da-alert')]));return;
    }
    const data=JSON.parse(source.textContent),rows=F.jobs(data),state={company:'',role:'',city:''};
    const fields=[['company','公司'],['role','职能'],['city','城市']];
    const jump=()=>{q('#dns-hr-channel .da-channel-top .da-hroptions button:nth-child(2)')?.click();go(q('#dns-hr-channel'))};
    const lookup=()=>{
      if(ctx.state.platform!=='boss')return;
      if(!ctx.bossDrill){go(q('#hr-explorer'));return}
      const value=(field,name)=>name?data.dicts[field].indexOf(name):'all';
      ctx.bossDrill({company:value('company',state.company),fn:value('function',state.role),city:value('city',state.city)});
    };
    function paint(){
      const p=F.jobProfile(rows,state);
      const range=Object.values(state).filter(Boolean).join(' · ')||'五家企业';
      const scope='BOSS 直聘 · '+range;
      const label='非实习挂牌 '+num(p.chosen.length)+' 条';
      for(const [id,host] of hosts){
        const controls=div('lt-filters lt-hr');
        for(const [key,name] of fields){
          const keys=[...new Set(rows.filter(r=>fields.slice(0,fields.findIndex(([k])=>k===key)).every(([k])=>!state[k]||state[k]===r[k])).map(r=>r[key]))];
          controls.append(select(name,[['','全部'+name],...keys],state[key],v=>{
            state[key]=v;if(key==='company')state.role='';if(key!=='city')state.city='';paint();
          },'lt-'+id+'-'+key));
        }
        const header=div('lt-scope',el('strong','',scope),el('span','',data.cutoff_date));
        if(id==='M118'){
          const fact=label+'。平台技术板块 '+num(p.official)+' 条，按标题另识别 '+num(p.inferred)+' 条技术方向，跨板块线索 '+num(p.cross)+' 条单列。';
          const terms=div('lt-terms');
          for(const [k,n] of p.terms.slice(0,6)){
            const examples=[...new Set(p.chosen.filter(r=>r.terms.includes(k)).map(r=>r.title))].slice(0,3);
            terms.append(summary(k+' · '+num(n)+' 条',txt(examples.join('、'),'da-small')));
          }
          draw(host,[controls,header,note(fact),p.terms.length?txt('标题高频词，展开看岗位原题。词项有重叠。','da-small'):null,
            p.terms.length?terms:txt('当前岗位标题没有命中已登记关键词，不能推断岗位无技能要求。'),
            div('da-row',action('查看筛选岗位',lookup),action('查看技术方向',()=>go(q('#hr-tech-matrix'))),action('单独查看智联',jump))]);
          attach(ctx,id,host,scope+' · 标题词','BOSS 直聘独立样本',data.cutoff_date,
            fact+'标题词包括 '+p.terms.slice(0,6).map(([k,n])=>k+' '+n+' 条').join('、')+'。标题线索不能代替任职要求，挂牌不等于招聘人数。');
        }else{
          const n=p.monthly.length;
          const fact=label+'，其中 '+num(n)+' 条有月薪，'+num(p.hourly)+' 条时薪单列。'+(p.pay?'月薪区间中点的中位数为 '+num(p.pay[1],2)+' 千元。':'月薪样本不足 10 条，仅列个例。');
          const pay=p.pay?measures(...['下四分位','中位数','上四分位'].map((t,i)=>[t,num(p.pay[i],2)+' K'])):null;
          const examples=p.monthly.slice(0,3).map(r=>[r.title,r.lo+'–'+r.hi+' K'+(r.months?' · '+r.months+' 薪':''),r.exp+' · '+r.edu]);
          const conditions=p.condition.slice(0,3).map(([k,c])=>[k,num(c)+' 条',pct(c,n)]);
          draw(host,[controls,header,note(fact),pay,n>0&&n<30?txt('样本偏少，请逐条确认岗位级别与工作地点。','da-small'):null,
            p.pay?table(['经验与学历','月薪挂牌','占比'],conditions,'月薪挂牌中最常见的经验与学历条件'):null,
            examples.length?summary('核对岗位原题和薪酬区间',table(['标题','挂牌月薪','任职条件'],examples,'本次筛选的月薪示例'),!p.pay):null,
            txt('其中 '+num(p.marked)+' 条明确薪数，其余不推算年薪。K 表示千元/月。','da-small'),
            div('da-row',action('查看条件分布',()=>go(q('#hr-profile-charts'))),action('查看筛选岗位',lookup))]);
          attach(ctx,id,host,scope+' · 挂牌月薪','BOSS 直聘独立样本',data.cutoff_date,
            fact+(p.pay?'月薪中点的上下四分位为 '+num(p.pay[0],2)+'、'+num(p.pay[2],2)+' 千元。常见条件为 '+p.condition[0][0]+'。':'')+'薪资仅为公开挂牌。');
        }
      }
    }
    paint();
  }
  function organization(ctx,host){
    const staff=F.staffReports(ctx.payload.filings.reports);
    const feeds=typeof NEWS==='object'?NEWS:(ctx.data._news||{});
    const cutoff=ctx.data._snapshot?.as_of||'';
    if(!staff.length){draw(host,[txt('没有可核对的同一年度人员页。','da-alert')]);return}
    const events=staff.flatMap(r=>F.announcements(feeds,r.company,cutoff).map(e=>({...e,company:r.company}))).sort((x,y)=>y.iso.localeCompare(x.iso));
    let company='';
    function paint(){
      const selected=staff.filter(r=>!company||r.company===company);
      const titles=events.filter(e=>!company||e.company===company);
      const pick=select('披露公司',[['','全部公司'],...staff.map(r=>r.company)],company,k=>{company=k;paint()},'lt-M120-company');
      const rows=selected.map(r=>{
        const tech=r.staff.roles['技术人员'];
        return [r.company,num(r.staff.total),num(tech),pct(tech,r.staff.total),anchor('第 '+r.staff.page+' 页 ↗',r.source+'#page='+r.staff.page)];
      });
      const list=div('lt-events',el('strong','','已收录的人事公告'));
      if(!titles.length)list.append(txt('所选公司暂无匹配的公告标题。不能据此判断没有人事变动。'));
      for(const e of titles.slice(0,5))list.append(div('lt-event',el('span','',e.company+' · '+e.iso),anchor(e.title+' ↗',e.url)));
      const detail=company?txt(Object.entries(selected[0].staff.roles).map(([name,n])=>name+' '+num(n)+' 人').join('，'),'da-note'):null;
      const year=staff[0].term;
      draw(host,[div('lt-scope',el('strong','',year+'期末人员'),pick),div('lt-org',
        div('lt-annual',table(['企业','员工总数','技术人员','技术占比','年报原文'],rows,year+'各公司披露人数与技术人员占比'),detail),list),
        div('da-row',action('查看年报人员与学历结构',()=>ctx.open('reports','staff')))]);
      const msg=selected.map(r=>r.company+' '+num(r.staff.total)+' 人（第 '+r.staff.page+' 页）').join('，');
      attach(ctx,'M120',host,year+'期末人员与人事公告','年报及巨潮公告标题',cutoff,
        msg+'。'+titles.slice(0,2).map(e=>e.company+' '+e.iso+' '+e.title).join('。')+'。标题不代表变更生效，未匹配不代表没有变动。',company?selected[0].source:'');
    }
    paint();
  }
  function launches(ctx,card,open){
    for(const [id,brand] of [['M063','Anker'],['M095','UGREEN']]){
      const root=card(id);
      if(!root)continue;
      const nodes=ctx.data._rivals.nodes.filter(z=>!z.archived&&z.site==='US'&&R.brands(z).has(F.norm(brand)));
      if(!nodes.length)continue;
      let z=nodes.find(n=>n.sub==='dock')||nodes[0];
      const host=div('da-scope dept-observation lt-launch');root.classList.add('dept-observed');
      q('.card-top',root).after(host);
      q('.c-planned',root).textContent='正式发布待核';
      q('.plan-foot span:last-child',root).textContent='渠道上架日不能替代品牌发布日期';
      function paint(){
        const p=F.prices(z,brand,'new');
        const title=brand+' · 美国站'+z.label;
        const choice=select('美国站细类',nodes.map(n=>[n.sub,n.label]),z.sub,v=>{z=nodes.find(n=>n.sub===v);paint()},'lt-'+id+'-sub');
        const fact='收录 '+num(p.total)+' 款，其中 '+num(p.knownDates)+' 款有上架日，近 180 天上架 '+num(p.recent)+' 款。';
        const tableRows=p.rows.slice(0,3).map(r=>[action(r[0],()=>open(z,r[2],r[0])),r[7],num(r[4]),R.money(r[5],z)]);
        draw(host,[div('lt-scope',el('strong','',title+' · 上架线索'),choice),note(fact),
          tableRows.length?table(['商品编号','上架日','预估月销（件）','已知月销额（美元）'],tableRows,'按渠道上架日倒序列出最多三款'):txt('没有命中该时间范围的上架样本，不能推断品牌没有发布新品。'),
          div('da-row',action('查看渠道商品',()=>open(z,brand,'','rivals',p.rows.length?{filter:'new',sort:'new'}:{})))]);
        attach(ctx,id,host,title+'渠道上架线索','Sorftime · '+z.id,z.date,fact+'仅有渠道上架线索，未核实品牌正式发布日期或首发价。');
      }
      paint();
    }
  }
  function mount(ctx,{show,go,card}){
    ctx.localBriefs=new Map();
    const hosts=ids=>new Map(ids.map(id=>[id,card(id)?.querySelector('[data-local-topic]')]).filter(([,h])=>h));
    function render(group,fn){
      if(!group.size)return;
      try{fn(group)}catch(e){
        group.forEach((h,id)=>{ctx.localBriefs.delete(id);draw(h,[txt('本专题的资料未通过读取检查。请查看来源和范围。','da-alert')])});
        console.error('专题载入失败',[...group.keys()].join(' '),e);
      }
    }
    render(hosts(['M113','M114','M115']),h=>marketTopics(ctx,h,show));
    render(hosts(['M118','M119']),h=>hiring(ctx,h,go));
    render(hosts(['M120']),h=>organization(ctx,h.get('M120')));
    render(hosts(['M131']),h=>{
      const host=h.get('M131'),d=ctx.payload.weather;
      const mo=Number(d.asOf.slice(5,7));
      const signal=g.DNSMarine?.climateFact?.(d,'VHHH',mo,'wind')||'';
      const m={
        title:'海空运气象与季节风险',date:d.asOf,source:'民航气象报文、沿岸及历史站点资料',url:d.sources.airport,
        body:signal+' 交运前请核对机场报文与海区有效期。同月气象频率不能换算为延误概率。',
        items:[['海区',ctx.payload.marine.items.length+' 个'],['机场',Object.keys(d.airports).length+' 个'],['海上浮标',Object.keys(d.buoys).length+' 个'],['同月基准',d.historic.first+'–'+d.historic.last+' 年']]
      };
      draw(host,[measures(...m.items),note(m.body),div('da-row',
        action('核对海运',()=>ctx.open('marine','sea')),action('核对空运',()=>ctx.open('marine','air')),
        action('查看多年同月',()=>ctx.open('marine','season')),action('问物流气象',()=>ctx.ask('weather','香港机场历年'+mo+'月天气风险有哪些？'))),
        txt(m.date+' · '+m.source,'da-note')]);
      attach(ctx,'M131',host,m.title,m.source,m.date,m.body,m.url||'');
    });
    if(ctx.page==='index'&&ctx.data._rivals)launches(ctx,card,show);
  }
  g.DNSLocalTopics=Object.freeze({mount});
})(window);
