/* Amazon 五类市场。显示一个站点、一个样本池、一个观察期内的结果。 */
(function(g){
  'use strict';
  const {div,el,btn,txt,select,summary,table,num,anchor,csv}=g.DNSWorkbenchUI;
  const names={price:'市场与价带',brands:'头部选品',peer:'同档参照',history:'历史与口径'};
  const keys=['bank','audio','cable','hub','charger'];
  const number=x=>Number.isFinite(x)?x.toLocaleString('zh-CN',{maximumFractionDigits:2}):'—';
  const pc=x=>num(x,1,'%');
  const move=x=>x==null?'样本不足':(x>0?'+':'')+pc(x);
  const money=(x,code)=>x==null?'待核':({USD:'$',EUR:'€',GBP:'£',JPY:'¥'}[code]||code+' ')+num(x,code==='JPY'||Number.isInteger(x)?0:2);
  const priceBand=(z,ccy)=>!z?'暂无可判价带':z.hi==null?money(z.lo,ccy)+' 及以上':!z.lo?'低于 '+money(z.hi,ccy):money(z.lo,ccy)+'–'+money(z.hi,ccy);
  const find=(p,s,k)=>p.observations.find(x=>x.site===s&&x.group===k);
  const label=(p,r)=>p.sites[r.site][0]+'站 · '+p.groups[r.group];
  const basisText={same:'与 NOVOO 同类对照',transfer:'用同站其他品类的经营规模作参照',market:'市场参照 · 没有可比自有样本',thin:'自有样本仅一款',insufficient:'可比样本不足'};
  const forms={bank:'对照容量、携带重量和自带线设计，向物流方核实电池运输资料',audio:'按入耳、开放式和头戴分开试听，测试佩戴稳定性、通话与退货原因',cable:'把单条与多条装分开询价，再核对线长、传输速率和功率标识',hub:'把基础集线器和带视频输出的坞分开核价，核对双屏兼容性与供电',charger:'把单头、线头套装和充电站分开，核对满载温升与多口功率分配'};
  const rankNames=(p,r)=>r.brands.slice(0,3).map(x=>x.label).join('、');
  function decision(p,r){
    if(!r.priceOk||r.main==null)return '当前正销量或有效价格覆盖不足，先复核缺失记录，再确定试销价位。';
    const b=r.bands[r.main],c=p.sites[r.site][1];
    const label=priceBand(b,c);
    if(b.topShare>=50)return label+' 中，单款贡献 '+pc(b.topShare)+' 的销量。先拆解这款的渠道与规格，再判断同价位能否复制。';
    const matched=r.peer.basis==='same'&&r.peer.rows.length;
    return '先核对 '+label+' 的走量款。'+forms[r.group]+'。'+(matched?'再用同档品牌的单款销量校核首批备货。':'缺少同类自有样本，先验证目标客群和单款成本。');
  }
  const small=s=>el('small','fm-small',s);
  const title=s=>el('h3','fm-h3',s);
  const focusBtn=(label,action,value,selected,field)=>{
    const b=btn(label,action,'fm-choice');b.dataset[field]=value;b.setAttribute('aria-pressed',String(selected));return b;
  };
  const spark=(values,opts={})=>{
    const figure=div('fm-chart'+(opts.small?' fm-tiny':''));const max=Math.max(...values.filter(Number.isFinite),1);
    if(!opts.small)figure.setAttribute('role','group');
    if(opts.small)figure.setAttribute('aria-hidden','true');
    let annotation;
    if(!opts.small){annotation=el('span','fm-coord','');annotation.setAttribute('aria-live','polite')}
    const set=(v,i)=>{if(!annotation)return;annotation.textContent=opts.months[i]+'　'+(v==null?'缺少正值样本':number(v)+' 件')+(opts.rows?.[i]?'　'+opts.rows[i][2]+' 款':'')};
    const bars=div('fm-columns');
    values.forEach((value,index)=>{
      const col=opts.small?el('span','fm-col'):btn('',()=>set(value,index),'fm-col');
      const mark=el('i','fm-bar');mark.style.height=(value==null?0:Math.max(.5,value/max*100))+'%';
      if(!opts.small){
        col.title=opts.months[index]+' · '+(value==null?'缺少正值样本':number(value)+' 件');col.setAttribute('aria-label',col.title);
        col.onmouseenter=col.onfocus=()=>set(value,index);
      }
      col.classList.toggle('fm-missing',value==null);col.append(mark);bars.append(col);
    });
    if(annotation){set(values.at(-1),values.length-1);figure.append(annotation)}
    figure.append(bars);
    if(!opts.small)figure.append(div('fm-axis',...opts.months.map(m=>el('span','',Number(m.slice(5))+'月'))));
    return figure;
  };
  function priceText(r,p){
    const c=p.sites[r.site][1],b=r.bands[r.main];
    if(!r.priceOk||r.main==null)return '暂不判断主力价带';
    return priceBand(b,c)+' 贡献了 '+pc(b.share)+' 的有价样本销量';
  }
  const shape=s=>s.tags.length?s.tags.join(' · '):s.title.slice(0,75)+(s.title.length>75?'…':'');
  function product(o,r,p,cta){
    const c=p.sites[r.site][1],box=div('fm-product');
    const url='https://'+(g.DNSFiveMarkets.domains[r.site]||'www.amazon.com')+'/dp/'+o.asin;
    const link=anchor(o.asin+' ↗',url,'fm-asin');
    box.append(div('fm-phead',link,small(p.labels[o.leaf]),el('strong','',number(o.units)+' 件'),el('b','',money(o.price,c))));
    if(o.tags.length)box.append(div('fm-tags',...o.tags.map(v=>el('span','',v))));
    box.append(el('p','fm-product-title',o.title));
    const meta=[o.listed&&'上架 '+o.listed,'销售方 '+o.channel, '凭据 '+o.evidence+' / 第 '+o.row+' 行'].filter(Boolean);
    box.append(small(meta.join('　')));
    if(o.wirelessProof)box.append(small('同款无线属性由此前完整标题复核 · '+o.wirelessProof));
    if(o.check){
      const a=o.check;
      const delivery=a.fba===true?'购物车卖家使用 FBA':a.fba===false?'购物车卖家未标记为 FBA':'履约方式待核';
      box.append(div('fm-check',small(a.date+' 单品复查 · '+delivery+'　'+(a.price!=null?money(a.price,c):'价格待核')+'　'+(a.units==null?'销量待核':number(a.units)+' 件')+'　'+a.ref),
         a.units&&a.units!==o.units?small('与上方样本读数不同，保留两个入口的记录。'):null));
    }
    if(o.flow?.some(v=>v!=null)){
      box.append(summary('单品近 12 个完整月 · '+move(o.move),div('fm-subpanel',small('单品趋势接口，近三月与此前三月对比。无正值的月份留空。'),
         spark(o.flow,{months:p.months}),table(['月份','单品预估件数'],o.flow.map((v,i)=>[p.months[i],number(v)]),'单品销量趋势'))));
    }
    return box;
  }
  function priceView(host,r,p,state,go,repaint){
    const c=p.sites[r.site][1],prices=r.prices,qs=r.qualityScorecard,fs=r.focusSlice;
    const hasLeafDist=r.nodes.some(z=>z.distribution);
    if(state.slice&&state.slice!=='all'&&state.slice!=='focus'&&!r.nodes.some(z=>z.id===state.slice))state.slice='all';
    const modeSlice=state.slice||'all';
    const leafNode=modeSlice!=='all'&&modeSlice!=='focus'?r.nodes.find(z=>z.id===modeSlice):null;
    const view=modeSlice==='focus'&&fs?fs:leafNode?.distribution?leafNode.distribution:r;
    const b=view.bands[view.main],vPrices=view.prices;
    const panel=div('fm-analysis');
    if(fs||hasLeafDist){
      const bar=div('fm-slice-bar');bar.setAttribute('role','group');bar.setAttribute('aria-label','切换样本口径与形态切片');
      bar.append(focusBtn('整类样本（'+r.n+' 款）',()=>{state.slice='all';delete state.band;repaint('[data-slice="all"]')},'all',modeSlice==='all','slice'));
      if(fs){
        const tagText=r.group==='audio'?'聚焦 TWS/OWS':r.group==='charger'?'聚焦墙充/有线站':r.group==='cable'?'聚焦充数据线':'聚焦便携宝';
        bar.append(focusBtn(tagText+'（'+fs.n+' 款 · '+pc(fs.shareOfGroupUnits)+'）',()=>{state.slice='focus';delete state.band;repaint('[data-slice="focus"]')},'focus',modeSlice==='focus','slice'));
      }
      if(hasLeafDist&&r.nodes.length>1){
        const leafSel=select('按细类核对',[['','切换单一细类…'],...r.nodes.map(z=>[z.id,p.labels[z.leaf]+'（'+z.n+' 款）'])],leafNode?leafNode.id:'',v=>{state.slice=v||'all';delete state.band;repaint('#fm-leaf-slice')},'fm-leaf-slice');
        bar.append(leafSel);
      }
      panel.append(bar);
    }
    if(modeSlice==='focus'&&fs){
      if(fs.incomplete&&fs.incompleteNote)panel.append(txt(fs.incompleteNote,'fm-warning'));
      if(r.group==='audio'&&fs.boneConduction)panel.append(small('口径说明：'+fs.label+'。骨传导单列（'+fs.boneConduction.n+' 款 / '+number(fs.boneConduction.units)+' 件，占本类 '+pc(fs.boneConduction.shareOfGroupUnits)+'），头戴/贴耳及颈挂睡眠等已隔离。'));
    }else if(leafNode){
      panel.append(small('单一细类口径：'+p.labels[leafNode.leaf]+'（节点 '+leafNode.id+' · '+leafNode.local+'），与全品类唯一归属守恒。'));
    }
    const lead=div('fm-current',small(modeSlice==='focus'?'聚焦切片 · 预估月销量':leafNode?p.labels[leafNode.leaf]+' · 预估月销量':'当期畅销榜 · 预估月销量'),el('strong','',number(view.units)+' 件'),
        small(modeSlice==='all'?r.n+' 款纳入，'+r.raw+' 行原始记录':view.n+' 款纳入，占本类 '+pc(r.units?100*view.units/r.units:0)));
    const measure=(head,val,context)=>div('fm-current',small(head),el('strong','',val),small(context));
    const aspNote=view.weightedAsp!=null?'量权均价 '+money(view.weightedAsp,c)+(view.weightedMedianPrice!=null?' · 量权中位 '+money(view.weightedMedianPrice,c):''):(vPrices?'中间一半 '+money(vPrices[1],c)+' 至 '+money(vPrices[3],c):'缺价格证据');
    panel.append(div('fm-readings',lead,measure('商品价格中位数（等权）',vPrices?money(vPrices[2],c):'待核',aspNote),
      measure(leafNode?'整类前三品牌占比':modeSlice==='focus'&&fs?'聚焦前三品牌占比':'前三品牌销量占比',pc(modeSlice==='focus'&&fs?fs.cr3:r.cr3),modeSlice==='focus'&&fs?fs.brands.slice(0,3).map(x=>x.label).join('、')||'未识别':rankNames(p,r)||'未识别'),
      measure(qs?'聚焦形态销量纯度':'近三月较此前三月',qs?pc(qs.purityFocusPctUnits):(r.history?move(r.history.change):'分节点查看'),
        qs?(r.group==='hub'?'NOVOO 基盘参照（非五类聚焦）':'按款 '+pc(qs.purityFocusPctN)+' · '+(r.history?'近三月 '+move(r.history.change):'分节点趋势')):(r.history?'月内上榜 · 逐月重新选样':'不合并节点销量'))));
    const main=div('fm-grid'),plot=div('fm-plot');
    const sliceTitle=(!view.priceOk||view.main==null)?'暂不判断主力价带':priceBand(view.bands[view.main],c)+' 贡献了 '+pc(view.bands[view.main].share)+' 的有价样本销量';
    plot.append(title(modeSlice==='all'?priceText(r,p):sliceTitle),small('原币 '+c+'，含下界、不含上界。价格按整套包装计算（原币独立，严禁跨站汇总），销量按刊登商品估算。'));
    const cols=div('fm-dist');
    const h=div('fm-brow fm-bhead',el('span','','价格段'),el('span','','销量占比'),el('span','','款数'),el('span','','单款月销中位'),el('span','','单款中间 50%（件）'));
    cols.append(h);
    const peak=Math.max(1,...view.bands.map(n=>n.units));const focus=div('fm-detail');
    function choose(i){
      const row=view.bands[i];
      for(const e of cols.querySelectorAll('button'))e.setAttribute('aria-pressed',String(e.dataset.bin===String(i)));
      focus.replaceChildren(title(priceBand(row,c)+' · '+number(row.units)+' 件'),small(row.n+' 款，'+(row.brands!=null?number(row.brands)+' 个可识别品牌，':'')+'款数占比 '+pc(row.mix)));
      if(!row.n){focus.append(txt('没有满足条件的有价样本。'));return}
      if(!row.qualified)focus.append(txt('少于 '+p.quality.minBin+' 款，请按个例核对。','fm-warning'));
      focus.append(el('p','fm-explain','单款月销量从 '+number(row.range[0])+' 到 '+number(row.range[4])+' 件。最畅销的一款占本段销量的 '+pc(row.topShare)+'。'));
      if(row.features?.length)focus.append(small('标题常见线索　'+row.features.map(([v,n])=>v+' '+n+' 款').join(' · ')));
      if(row.sample)focus.append(el('h4','fm-h4',row.sample.label+' · 本段走量款'),product(row.sample,r,p));
      else if(row.topAsin)focus.append(small('本段走量 ASIN：'+row.topAsin+'（切回“整类样本”可查看单品详情与复查记录）。'));
    }
    view.bands.forEach((a,i)=>{
      const trigger=btn('',()=>choose(i),'fm-brow');trigger.dataset.bin=i;
      const fill=el('i','fm-fill');fill.style.width=a.units/peak*100+'%';
      const bar=div('fm-pct',div('fm-track',fill),el('b','',pc(a.share)));
      trigger.append(el('b','',priceBand(a,c)),bar,el('span','',a.n+' 款'),el('span','',number(a.range?.[2])),
        el('span','',a.n?number(a.range[1])+'–'+number(a.range[3]):'—'));
      cols.append(trigger);
    });
    plot.append(cols,small('共 '+view.priceN+' / '+view.n+' 款同时有价和销量。占比以这 '+number(view.pricedUnits)+' 件为分母，缺价款未分配。点任一行核对代表款。'));
    choose(b?view.main:view.bands.findIndex(x=>x.n)>-1?view.bands.findIndex(x=>x.n):0);
    const details=el('details','fm-custom');
    const controls=el('form','fm-custom-fields'),output=div('fm-custom-result');
    output.setAttribute('role','status');
    const input=(name,desc,max=false)=>{
      const field=el('input','da-input');field.type='number';field.inputMode='decimal';field.min='0';field.step='0.01';field.placeholder=desc;
      field.name=name;field.setAttribute('aria-label',desc);
      field.autocomplete='off';return field;
    };
    const low=input('low','最低价'),high=input('high','最高价');
    const calculate=el('button','fm-ask','计算');calculate.type='submit';
    const lowRule=select('最低价',[['ge','不低于'],['gt','高于']],'ge',()=>{}).querySelector('select');
    const highRule=select('最高价',[['lt','低于'],['le','不高于']],'lt',()=>{}).querySelector('select');
    lowRule.setAttribute('aria-label','最低价格条件');highRule.setAttribute('aria-label','最高价格条件');
    controls.append(div('fm-couple',lowRule,low),div('fm-couple',highRule,high),calculate);
    const sliceScope=modeSlice==='focus'&&fs?fs.label:leafNode?p.labels[leafNode.leaf]+'（节点 '+leafNode.id+'）':'整类样本';
    const showBand=band=>{
      const service=g.DNSFiveLookup;
      if(!service||!view.samples||band.kind==='units'&&view.priceN!==view.n||band.currency&&band.currency!==c)return;
      const result=service.bandStats(view,band);
      const norm=service.moneyRange(band,c,g.DNSFiveMarkets);
      output.replaceChildren(el('b','',sliceScope+' · '+(band.kind==='units'?'按单款月销量筛选，':'')+norm+'　'+result.n+' 款'),
         result.n?el('span','',number(result.sum)+' 件，单款中位 '+number(result.dist[2])+' 件，中间一半在 '+number(result.dist[1])+' 至 '+number(result.dist[3])+' 件。'):small('没有符合条件的有效记录。'));
      if(result.n&&(result.n<p.quality.minBin||!view.priceOk))output.append(small('覆盖或样本数量有限，请优先核对单款。'));
    };
    if(state.band?.kind==='price'){
      low.value=state.band.lo;high.value=state.band.hi??'';lowRule.value=state.band.includeLo?'ge':'gt';highRule.value=state.band.includeHi?'le':'lt';
    }
    if(state.band){details.open=true;showBand(state.band)}
    controls.onsubmit=e=>{
      e.preventDefault();
      const lo=low.value===''?0:low.valueAsNumber,hi=high.value===''?null:high.valueAsNumber;
      if((low.value===''&&high.value==='')||lo<0||hi!=null&&hi<=lo){
        output.textContent='请填写至少一个价格，最高价需大于最低价。';return;
      }
      state.band={lo,hi,includeLo:lowRule.value==='ge',includeHi:highRule.value==='le',kind:'price',currency:c};showBand(state.band);
    };
    details.append(el('summary','','自选价格区间（'+c+'）'),controls,output);
    plot.append(details);
    main.append(plot,focus);panel.append(main);
    if(r.subforms?.length){
      const sfRows=r.subforms.filter(x=>x.n>0).map(x=>[
        x.label+(x.focus?' · 聚焦':''),
        number(x.n)+' 款',
        pc(x.shareN),
        number(x.units)+' 件',
        pc(x.shareUnits),
        x.medianPrice!=null?money(x.medianPrice,c):'—',
        x.weightedAsp!=null?money(x.weightedAsp,c):'—'
      ]);
      panel.append(summary('细分形态纯度分布 · 聚焦占比 '+pc(qs?.purityFocusPctUnits??100)+'（按量）',div('fm-subpanel',
        small('全部细分形态款数与销量合计严格等于整类样本（'+r.n+' 款 / '+number(r.units)+' 件）。'),
        table(['细分形态','款数','款数占比','预估月销','销量占比','等权中位价','量权均价'],sfRows,'品类内部细分形态纯度'))));
    }
    panel.append(div('fm-advice',el('b','','选品建议'),el('span','',decision(p,r)),btn('对照同行',()=>go('peer'),'da-link')));
    host.append(panel);
  }
  function brandView(host,r,p,peer,ctxBrands=[]){
    const t=r.peer,c=p.sites[r.site][1],dataset=peer?t.rows:r.brands;
    const note=peer?basisText[t.basis]:'畅销榜的走量品牌';
    const where=peer?t.asOf+' · '+t.pool:p.asOf+' · '+r.n+' 款，'+number(r.units)+' 件';
    const upper=div('fm-head',title(note),small(where));host.append(upper);
    if(peer){
      const ref=t.ref;
      const situation=t.basis==='transfer'?'该站同品类没有可用自有样本。借用 NOVOO 在'+t.referenceGroups.map(k=>p.groups[k]).join('、')+'的典型款数与销量，价位参考目标类目。仅用于初筛。':
        t.basis==='market'?'本池缺少可验证的 NOVOO 参照。下列为该站类目中间规模的商品样本，不代表与我司相似。':
        t.basis==='thin'?'只有一款可用自有样本，不能据此判断企业规模。':
        t.basis==='same'?'从同站、同类、同一来源中筛选销售方式、销量和产品组合接近的品牌。':'该范围内没有足够证据。';
      host.append(txt(situation,'fm-context'));
      if(ref)host.append(div('fm-base',el('b','','比较基准'),el('span','',number(ref.n)+' 款'),el('span','',number(ref.units)+' 件 / 月'),
          el('span','',ref.price?'价格中位 '+money(ref.price,c):'价格未计分'),el('span','',ref.third!=null?'第三方销售 '+pc(ref.third):'卖家方式未计分')));
      if(t.own)host.append(summary('NOVOO 代表商品',div('fm-subpanel',...t.own.products.map(a=>product(a,r,p)))));
    }else{
      host.append(txt('按当期预估月销量排序，列示前五与重点跟踪品牌。Anker、Soundcore 和 UGREEN 按页面品牌名分别统计。','fm-context'));
    }
    const offer=(rows,origin,isPeer=false)=>{
      if(!rows.length){host.append(txt('无符合当前条件的可比品牌。'));return}
      const grid=div('fm-grid fm-bgrid'),list=div('fm-rank'),show=div('fm-detail');let current=0;
      grid.append(list,show);host.append(grid);
      const scale=Math.max(...rows.map(o=>o.units),1);
      const display=i=>{
        current=i;const d=rows[i];for(const sel of list.children)sel.setAttribute('aria-pressed',String(Number(sel.dataset.i)===i));
        show.replaceChildren(title(d.label+' · '+d.n+' 款'),small(origin+'　预估月销 '+number(d.units)+' 件。最畅销款贡献 '+pc(d.focus)+'。'));
        if(isPeer){
          const keys={volume:'销量',range:'款数',price:'价位',mix:'细类',route:'销售方'};
          show.append(div('fm-tags',...Object.entries(keys).map(([k,n])=>el('span','',n+' '+(d.components[k]==null?'不计':number(d.components[k]))))));
          show.append(small('相近分 '+number(d.score)+'，有证据的权重 '+d.weight+' / 100。仅反映本次样本，不评价企业综合实力。'));
        }
        if(d.trend?.some(v=>v!=null)){
          show.append(el('h4','fm-h4','月内上榜走势 · 近三月较此前三月 '+move(d.change)),spark(d.trend,{months:p.months}),small('同一站点和品类。未上榜或缺少正值的月份留空。'));
        }
        show.append(...d.products.map(o=>product(o,r,p)));
      };
      for(const [i,d]of rows.entries()){
        const row=btn('',()=>display(i),'fm-brand');
        row.dataset.i=String(i);
        const fill=el('i','fm-fill');fill.style.width=100*d.units/scale+'%';
        row.append(div('fm-head',el('b','',(d.rank?d.rank+'  ':'')+d.label),el('b','',number(d.units)+' 件')),div('fm-track',fill),
          small([d.n+' 款',isPeer?'相近分 '+number(d.score):d.share!=null?'样本占比 '+pc(d.share):'',d.price?'价格中位 '+money(d.price,c):'价格待核'].filter(Boolean).join('　')));
        list.append(row);
      }
      const selected=rows.findIndex(b=>ctxBrands.includes(b.label));
      display(Math.max(0,selected));
    };
    offer(dataset,peer?t.pool:'畅销榜',peer);
    if(!peer){
      if(r.extras.length){
        const more=div('fm-subpanel',txt(t.refDate+' 商品检索 · 榜单外的独立样本，未并入上方分母。'));
        for(const d of r.extras)more.append(el('h4','fm-h4',d.label+' · '+number(d.units)+' 件 / '+d.n+' 款'),...d.products.map(o=>product(o,r,p)));
        const fallback=summary('未在榜单中识别的重点品牌 · 另查商品检索',more);
        if(r.extras.some(x=>ctxBrands.includes(x.label)))fallback.open=true;
        host.append(fallback);
      }
      const missing=['Anker','UGREEN','Soundcore'].filter(x=>![...dataset,...r.extras].some(b=>b.label.toLowerCase()===x.toLowerCase()));
      if(missing.length)host.append(small(missing.join('、')+' 在本次可用样本中没有可展示的同名记录，不能据此推断为零销售。'));
    }else host.append(summary('怎么看相近分',div('fm-subpanel',
      txt('销量、款数、价格用较小值除以较大值。细类看各细类款数比例重合度。销售方式看已知购物车卖家中第三方的款数占比差。依次权重为 '+['volume','range','price','mix','route'].map(k=>p.weights[k]).join('、')+'。'),
      txt('没有可用价格、销售方或同类结构时不补分。先按可用权重归一，再乘以 0.5 加可用权重比例的一半。越接近 100 表示本次样本越相近。'),
      txt('卡片的品牌量仅为本来源的预估值。单品复查的 FBA 标志只描述当次购物车卖家，不能推算整家公司的经营模式。每个候选的代表款需符合该品类形态。'))));
  }

  function historyView(host,r,p,state){
    const h=r.history,states=r.state;
    // 点击某条回答时按这条回答的品牌与月份回看，不受之后的筛选影响。
    const requested=(state.months?.length?state.months:[state.when]).filter(m=>p.months.includes(m));
    if(h&&requested.length){
      const rows=[];
      for(const month of requested){
        const i=p.months.indexOf(month);
        if(!state.brandKeys?.length)rows.push([month,'该品类',number(h.rows[i]?.[1])]);
        else for(const key of state.brandKeys){
          const name=key.toLowerCase(),flow=r.brands.find(b=>b.label.toLowerCase()===name)?.trend||h.brands?.[name];
          rows.push([month,key,flow?.[i]==null?'缺少有效上榜样本':number(flow[i])]);
        }
      }
      host.append(title('本次提问的月份与范围'),table(['完整月','品牌范围','上榜预估销量（件）'],rows,'问答月份核对'),
        small('以各月入选的商品为准。缺少正值记录时保留空缺。'));
    }
    if(h){
      const text='近三月较此前三月 '+move(h.change);
      host.append(title('月内上榜商品 · '+text),
        small(p.months[0]+' 至 '+p.months.at(-1)+'。每个完整月重新选样、按站内父商品去重。月内上过榜的商品可超过 100 款，不是全市场总量。'),
        spark(h.rows.map(q=>q[1]),{months:p.months,rows:h.rows}),
        summary('逐月核对样本',table(['月份','出现行','可用款','预估销量（件）'],h.rows.map(([m,v,n,total])=>[m,total,n,number(v)]),'月内商品样本')));
    }else host.append(txt('本站尚无覆盖全部细类的逐月商品明细。下方可查看单个节点的历史榜单，不合并不同节点。','fm-context'));
    const chart=div('fm-subpanel'),selectNode=select('目录节点',r.nodes.map(o=>[o.id,p.labels[o.leaf]+' · '+o.id]),r.nodes[0].id,x=>paint(x),'fm-history-node');
    function paint(id){
      const z=r.nodes.find(o=>o.id===id);
      chart.replaceChildren(small(z.local+' · '+(z.date||'未提供日期')+' 取得'+(r.group==='audio'?'。节点可能同时覆盖有线和无线耳机。':'。')),
        spark(z.curve,{months:p.months}),small('节点前百预估销量，单位为件。近三月较此前三月 '+move(z.change)+'。'),
        summary('核对单节点的十二个月份',table(['月份','前百预估销量（件）'],p.months.map((m,i)=>[m,number(z.curve[i])]),'节点趋势')));
      const reports=Object.entries(z.report||{});
      if(reports.length)chart.append(summary('并列查看其他样本口径',div('fm-subpanel',
        small('报告前百、扩展商品池、逐款筛选的样本池与日期可能不同。以下只作并列参照，未加总或拼接。'),
        table(['统计范围','数据取得日','值'],reports.map(([n,[d,v]])=>[n,d,number(v)+(n.includes('份额')?'%':n.includes('刊登')?' 款':' 件')]),'其他来源'))));
    }
    paint(r.nodes[0].id);
    host.append(div('fm-head',title('单独看一个节点的前百趋势'),selectNode),chart);
    if(r.legacy){
      const a=r.legacy;
      host.append(title('旧清洗表与后续检索中的同款'),txt(a.first+' 与 '+a.last+' 有 '+number(a.n)+' 个同品牌同 ASIN 的正值记录。两次预估月销分别为 '+number(a.then)+' 和 '+number(a.now)+' 件，其中 '+a.rising+' 款增加，'+a.falling+' 款减少。','fm-context'),
        small('这里只比较两批均可核对的商品。资料来自不同日期，不表示完整月的环比。'));
    }
    host.append(title('当期样本怎样筛选'),div('fm-quality',...['纳入','排除','待核','缺销量','去重'].map(k=>div('',small(k),el('b','',number(states[k]||0))))),
      small('原始 '+r.raw+' 行。多节点同一款只记一次，不同子款共用同一父体、缺节点或销量冲突时暂不计入。零和负标记均不判作零成交。'),
      txt(r.group==='audio'?'仅纳入有无线或蓝牙证据的耳机。'+r.crossProof+' 款使用同站同品牌同商品以往完整标题补核。':'按当地目录识别商品，再剔除明显错类、配件与翻新品。','fm-context'));
    if(r.qualityScorecard){
      const qs=r.qualityScorecard,pa=qs.parentHeldAudit,cv=p.currencyVerification?.[r.site];
      const cards=[
        ['聚焦形态纯度（按量）',pc(qs.purityFocusPctUnits)],
        ['正销量覆盖率',pc(qs.volumeCoveragePct)],
        ['有效价格覆盖率',pc(qs.priceCoveragePct)],
        ['同父多 ASIN 隔离',number(pa.groups)+' 组 / '+number(pa.sameUnitsDedupVolume)+' 件']
      ];
      const scBox=div('fm-scorecard',...cards.map(([k,v])=>div('',small(k),el('b','',v))));
      host.append(title('数据质量与纯度评分卡'),scBox);
      if(pa.groups>0){
        const exText=pa.topExamples?.length?'头部受影响父体：'+pa.topExamples.map(e=>e.brand+' '+e.parent+'（'+number(e.units)+' 件，'+e.asins.length+' 子款，价差 '+pc(e.priceSpreadPct)+'）').join('；')+'。':'';
        host.append(small('同父体多 ASIN 严格隔离在主分母之外（防价带与叶归属污染），共 '+pa.groups+' 组（同量 '+pa.sameUnitsGroups+' 组 / 异量 '+pa.diffUnitsGroups+' 组 / 零值 '+pa.zeroUnitsGroups+' 组），父体去重合计约 '+number(pa.sameUnitsDedupVolume)+' 件/月。'+exText));
      }
      if(cv){
        host.append(small('商品检索价格币种核验（'+r.site+' · '+cv.expectedCurrency+'）：与同站已确认本币榜单交叉比对 '+number(cv.matchedAsins)+' 对同 ASIN，价格比中位数 '+cv.medianPriceRatio+'，±15% 吻合率 '+pc(cv.within15Pct)+'（'+(cv.verified?'核验通过，已解锁非美同档价格维度':'未达门槛，保留待核')+'）。'));
      }
    }
    host.append(table(['细类','站点原称','节点','原始行','归入款数','来源凭据'],r.nodes.map(z=>[p.labels[z.leaf],z.local,z.id,z.raw,z.n,z.ref]),'目录核查'),
      small('凭据为来源编号前 12 位，可与本机批次的“来源定位”核对。跨站点不直接汇总。当前规则 '+p.revision+'。'));
  }
  function exportView(r,p,tab,slice='all'){
    const c=p.sites[r.site][1];
    const fs=slice==='focus'?r.focusSlice:null;
    const leafNode=slice&&slice!=='all'&&slice!=='focus'?r.nodes.find(z=>z.id===slice):null;
    const view=fs?fs:leafNode?.distribution?leafNode.distribution:r;
    const sliceTag=fs?'聚焦切片':leafNode?p.labels[leafNode.leaf]:'整类样本';
    const id=[label(p,r)+(tab==='price'&&sliceTag!=='整类样本'?' · '+sliceTag:''),p.asOf,c];
    const header=['站点与品类','榜单取得日','原币'];
    const head=(...v)=>[...header,...v];
    let rows;
    if(tab==='price')rows=[head('切片口径','下界含','上界不含','有价款数','预估销量件','销量占比%','单款最小','单款P25','单款中位','单款P75','单款最大','代表 ASIN','适用性'),...view.bands.map(b=>[...id,sliceTag,b.lo,b.hi,b.n,b.units,b.share,...(b.range||[null,null,null,null,null]),b.topAsin,view.priceOk&&b.qualified?'同站样本':'仅供核对'])];
    if(tab==='brands'||tab==='peer'){
      const peer=tab==='peer',sample=peer?r.peer.rows:r.brands,scope=peer?basisText[r.peer.basis]:'畅销榜';
      rows=[head('取样范围','样本日','品牌','品牌样本款数','品牌销量件','榜单样本占比%','相近分','可比权重','代表商品','标题节选','单品预估件数','价格','复核日','FBA','来源凭据'),...sample.flatMap(a=>a.products.map(t=>[...id,scope,peer?r.peer.asOf:p.asOf,a.label,a.n,a.units,a.share,a.score,a.weight,t.asin,t.title,t.units,t.price,t.check?.date,t.check?.fba,t.evidence]))];
    }
    if(tab==='history')rows=[head('口径','编号',...p.months),...(r.history?[[...id,'月内上榜重新选样','',...r.history.rows.map(m=>m[1])]]:[]),...r.nodes.map(n=>[...id,'前百趋势 · '+p.labels[n.leaf],n.id,...n.curve])];
    csv('五类市场_'+label(p,r)+'_'+names[tab]+(tab==='price'&&sliceTag!=='整类样本'?'_'+sliceTag:'')+'_'+p.asOf,rows);
  }
  function mount(host,ctx,pick){
    const p=ctx.data._fiveMarkets;
    const state=ctx.state.five||(ctx.state.five={site:ctx.state.market.site,group:ctx.payload.market.sub[ctx.state.market.sub]?.[0],tab:'price'});
    if(!p.sites[state.site])state.site='US';
    if(!keys.includes(state.group))state.group='bank';
    if(!names[state.tab])state.tab='price';
    const box=div('fm');host.append(box);
    function focusAlignmentBar(){
      const gap=p.focusGaps?.tag;
      if(!p.focusAlignment&&!gap)return null;
      const body=div('fm-subpanel');
      body.append(txt('公司五大聚焦品类：充电宝、数据线、充电器、无线耳机（TWS/OWS）、防丢卡。扩展坞因占 NOVOO 自有样本 56.2% 销量基盘，保留作自有基盘对照而不删除。','fm-context'));
      if(gap){
        const tot=gap.totals,siteRec=gap.bySite?.[state.site];
        body.append(el('h4','fm-h4','防丢卡（tag）缺口实况与 Track A 6 站核验预览（严禁伪造 12-28 榜单）'),
          txt('五类市场（'+p.asOf+'）暂缺防丢卡 7 站 Top100 榜单快照、西班牙站（ES）节点及 US 12 月历史面板。以下为 '+gap.trackAAsOf+' Track A 竞品销售实测核验（6 站：'+gap.coveredSites.join('/')+'，缺 '+gap.missingSites.join('/')+'）：共 '+number(tot.rows)+' 款物品查找器 / '+number(tot.units)+' 件，其中卡片形态防丢卡 '+number(tot.cardRows)+' 款（'+pc(tot.cardShareRowsPct)+'）/ '+number(tot.cardUnits)+' 件（'+pc(tot.cardShareUnitsPct)+'）；另有 NOVOO 自有防丢卡 '+number(tot.novooTagItems)+' 款（'+tot.novooLastMonth+' 核验 '+number(tot.novooTagRecentUnits)+' 件）。','fm-context'));
        const rows=Object.entries(gap.bySite).map(([s,d])=>[p.sites[s]?.[0]||s,d.nodeId,number(d.rows)+' 款',number(d.cardRows)+' 款（'+pc(d.cardShareRowsPct)+'）',number(d.cardUnits)+' 件（'+pc(d.cardShareUnitsPct)+'）',d.topCards?.[0]?d.topCards[0].brand+' '+d.topCards[0].asin:'—']);
        rows.push(['西班牙（缺节点）','待阶段 1 发现','0','0','0','见补采清单']);
        body.append(table(['站点','节点','查找器总样本','卡片形态款数','卡片形态销量','头部防丢卡样例'],rows,'Track A 物品查找器防丢卡子切片'));
        const cta=div('fm-tags',small('补采执行规范：'+gap.collectionSpecFile));
        if(typeof pick==='function'){
          const targetSite=siteRec?state.site:'US';
          cta.append(btn('跳转竞品销售查看物品查找器（'+(p.sites[targetSite]?.[0]||targetSite)+'）',()=>{
            ctx.state.market.site=targetSite;ctx.state.market.sub='tag';ctx.state.market.archiveSub='';
            pick('rivals',true);
          },'da-link'));
        }
        body.append(cta);
      }
      const strip=summary('公司五类聚焦对齐 · 含防丢卡 6 站实测与补采缺口（扩展坞为 NOVOO 基盘参照）',body);
      strip.classList.add('fm-focus-strip');
      return strip;
    }
    function repaint(target){
      const r=find(p,state.site,state.group),c=p.sites[state.site][1];
      const site=select('站点',Object.entries(p.sites).map(([k,[n,t]])=>[k,n+' · '+t]),state.site,v=>{state.site=v;state.slice='all';delete state.band;delete state.brandKeys;delete state.when;delete state.months;repaint('#fm-site')},'fm-site');
      const ask=btn('问这一类',()=>ctx.ask('market','五类市场 · '+label(p,r)+'的'+({price:'价格段和销售区间',brands:'头部品牌热销款',peer:'同档参照品牌和选品',history:'近一年走势和样本口径'})[state.tab]+'怎么样？'),'fm-ask');
      const save=btn('导出本页',()=>exportView(r,p,state.tab,state.slice),'fm-export');
      const bar=div('fm-head',div('fm-left',el('h2','fm-heading','亚马逊五类市场'),small(p.asOf+' · Sorftime 预估 · v'+p.revision)),div('fm-filters',site,ask,save));
      const options=div('fm-categories');options.setAttribute('role','group');options.setAttribute('aria-label','选择品类，金额为商品中位价');
      for(const k of keys){
        const curr=find(p,state.site,k);
        const option=focusBtn('',()=>{state.group=k;state.slice='all';delete state.band;delete state.brandKeys;delete state.when;delete state.months;repaint('[data-cat="'+k+'"]')},k,k===state.group,'cat');
        const subLine=k==='hub'?(curr.priceOk?'基盘 · '+money(curr.prices?.[2],c):'基盘 · 待核'):(curr.priceOk?'中位价 '+money(curr.prices?.[2],c):'覆盖待核');
        option.append(el('b','',p.groups[k]),small(subLine));
        if(curr.history){
          const values=curr.history.rows.map(q=>q[1]);
          option.append(spark(values,{small:true}));
          option.title=p.months[0]+' 至 '+p.months.at(-1)+' 每月上榜样本销量走势，各卡独立缩放';
        }
        options.append(option);
      }
      const tabs=div('fm-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','选择分析内容');
      function go(key){state.tab=key;repaint('[data-fview="'+key+'"]')}
      for(const [k,v]of Object.entries(names))tabs.append(focusBtn(v,()=>go(k),k,k===state.tab,'fview'));
      const content=div('fm-content');content.dataset.view=state.tab;
      const alignStrip=focusAlignmentBar();
      box.replaceChildren(...[bar,options,alignStrip,tabs].filter(Boolean));
      if(!r.priceOk)box.append(txt('当前有 '+(r.state['缺销量']||0)+' 行缺正销量，'+r.priceN+' 款同时有价和销量。仅供样本核对，不判断主力价位。','fm-warning'));
      if(state.tab==='price')priceView(content,r,p,state,go,repaint);
      else if(state.tab==='history')historyView(content,r,p,state);
      else brandView(content,r,p,state.tab==='peer',state.brandKeys||[]);
      box.append(content,div('fm-foot',small('第三方样本估计。榜单、检索和单品复查各用各的采集日与分母，不代表全站或店铺实收。'),btn('查看来源与筛选',()=>go('history'),'da-link')));
      if(target)box.querySelector(target)?.focus({preventScroll:true});
    }
    repaint();
  }
  g.DNSFiveMarkets=Object.freeze({mount,find,label,decision,priceText,basisText,priceBand,number,pc,move,money,shape,keys,
    domains:{US:'www.amazon.com',DE:'www.amazon.de',GB:'www.amazon.co.uk',JP:'www.amazon.co.jp',ES:'www.amazon.es',FR:'www.amazon.fr',IT:'www.amazon.it'}});
})(window);
