/* Amazon US 五大聚焦品类决策面板：结论先行、证据下钻，100% 复用暖白报刊令牌。 */
(function(g){
  'use strict';
  const {div,el,btn,txt,summary,table,num,anchor}=g.DNSWorkbenchUI;
  const int=x=>Number.isFinite(x)?Math.round(x).toLocaleString('zh-CN'):'—';
  const pct=x=>Number.isFinite(x)?num(x,1,'%'):'—';
  const usd=x=>Number.isFinite(x)?'$'+num(x,2):'—';
  const yoy=x=>x==null?'—':(x>0?'+':'')+num(x,1,'%');
  const tierClass=t=>t==='P0'?'uf-p0':t==='P1'?'uf-p1':'uf-p2';
  const roleLabel={own:'我司自有',anchor:'标杆对手',head_top8:'头部 Top8',subform_leader:'细分领军'};
  const storeBadge={confirmed_own_store:'Mbest-US 已确认',pending_verify_store:'YISGEN 待核实归属',third_party_reseller:'第三方经销',oos_or_no_buybox:'断货 / 无 BuyBox'};
  const asinLink=asin=>anchor(asin+' ↗','https://www.amazon.com/dp/'+asin,'uf-asin');
  const SUBTABS=['decision','voc','battle'];

  function choiceBtn(label,onClick,pressed,cls='uf-btn'){
    const b=btn(label,onClick,cls);
    b.setAttribute('aria-pressed',String(pressed));
    return b;
  }

  function makeFoldDrawer(idKey,titleText,summaryText,bodyNode,state,stateKey){
    const det=document.createElement('details');
    det.className='uf-fold';
    det.dataset.ufFold=idKey;
    det.open=!!state[stateKey];
    const sum=document.createElement('summary');
    sum.className='uf-fold-summary';
    const left=div('uf-fold-title-wrap',
      el('span','uf-fold-caret',''),
      el('h3','uf-h3',titleText)
    );
    sum.append(left,el('span','uf-fold-meta',summaryText));
    const inner=div('uf-fold-body',bodyNode);
    det.append(sum,inner);
    det.addEventListener('toggle',()=>{
      if(!det.dataset.ufPrintForced)state[stateKey]=det.open;
    });
    return det;
  }

  function bindPrintExpand(root){
    if(root.dataset.ufPrintBound==='1')return;
    root.dataset.ufPrintBound='1';
    window.addEventListener('beforeprint',()=>{
      root.querySelectorAll('details.uf-fold').forEach(d=>{
        if(!d.open){
          d.dataset.ufPrintForced='1';
          d.open=true;
        }
      });
    });
    window.addEventListener('afterprint',()=>{
      root.querySelectorAll('details.uf-fold[data-uf-print-forced]').forEach(d=>{
        delete d.dataset.ufPrintForced;
        d.open=false;
      });
    });
  }

  function mount(host,ctx,pick){
    const pack=ctx.data._usFocus;
    if(!pack?.regions?.US){host.append(txt('未加载美站聚焦决策数据。'));return}
    const us=pack.regions.US,eu=pack.regions.EU,gov=pack.governanceSummary,ledger=pack.creditLedger;
    const state=ctx.state.usfocus||(ctx.state.usfocus={region:'US',cat:'tag',subtab:'decision',expandAll:false,openBrands:false,openRoadmap:false});
    if(state.region!=='EU')state.region='US';
    if(!us.categories[state.cat])state.cat='tag';
    if(!SUBTABS.includes(state.subtab))state.subtab='decision';
    if(typeof state.expandAll!=='boolean')state.expandAll=false;
    if(typeof state.openBrands!=='boolean')state.openBrands=false;
    if(typeof state.openRoadmap!=='boolean')state.openRoadmap=false;
    const root=div('uf');
    host.append(root);
    bindPrintExpand(root);

    function renderEuReserved(container){
      container.append(
        div('uf-callout uf-callout-warn',
          el('b','','欧洲五站接口已预留 · 当前 0 欧洲积分消耗（无伪造图表/数据）'),
          txt(eu.note,'uf-body')
        )
      );
      const grid=div('uf-eu-grid');
      for(const code of ['DE','GB','FR','IT','ES']){
        const s=eu.sites[code],spec=s.activationSpec;
        const card=div('uf-card uf-eu-card');
        const head=div('uf-card-head',
          el('strong','',s.name+'站（'+s.site+' · '+s.currency+'）'),
          el('span','uf-pill uf-pill-muted','RESERVED · 待激活')
        );
        const nodeSummary=spec.focusCategories.map(k=>{
          const m=spec.knownNodeIds[k]||{};
          const cnt=Object.keys(m).length;
          return k+':'+(cnt?cnt+'节点':'待发现');
        }).join(' · ');
        const missText=spec.missingNodeDiscovery.length
          ?'缺失节点须先发现：'+spec.missingNodeDiscovery.map(x=>x.category+'/'+x.leaf+'（约 '+x.estCredits+' 点）').join('、')
          :'五大聚焦品类叶节点 ID 均已就绪（复用 2026-12-28 校验目录）';
        card.append(
          head,
          el('p','uf-small','单国单类最小试点：'+spec.estimatedCredits.singleCategoryPilot+' 积分（'+spec.estimatedCredits.singleCategoryBreakdown+'）'),
          el('p','uf-small','全五类 Top100：约 '+spec.estimatedCredits.allFiveCategoriesTop100+' 点 ｜ 头部 VOC：'+spec.estimatedCredits.vocTop10Leaders+' 点 ｜ 自有检索：'+spec.estimatedCredits.ownBrandSearch+' 点'),
          el('p','uf-small','已知节点覆盖：'+nodeSummary),
          el('p','uf-small '+(spec.missingNodeDiscovery.length?'uf-warn-text':''),missText),
          el('code','uf-cmd',spec.commandTemplate)
        );
        grid.append(card);
      }
      container.append(grid);
      if(typeof pick==='function'){
        container.append(div('uf-foot-actions',
          el('span','uf-small','如需查阅 2026-12-28 已采集的历史欧洲基线快照，可切换至“五类市场”查阅原存档（不产生任何新积分消耗）。'),
          btn('查看 12-28 五类市场历史基线',()=>pick('five',true),'da-link')
        ));
      }
    }

    function renderPriorityMatrix(container){
      container.append(
        div('uf-section-head',
          el('h3','uf-h3','一、美国站五大聚焦品类 · 业务布局优先级矩阵（结论先行）'),
          el('span','uf-small','按真实增速、新进窗口、退货率、VOC 痛点与我司能力短板综合定级；点任一卡片展开战场与证据')
        )
      );
      const grid=div('uf-matrix');
      for(const key of us.focusCategories){
        const c=us.categories[key],dec=c.layoutDecision,env=c.environment,pr=c.pricing;
        const primaryNode=key==='audio'?env.nodes.find(n=>n.leaf==='open_ear'):key==='cable'?env.nodes.find(n=>n.leaf==='thunderbolt'):env.nodes[0];
        const card=btn('',()=>{state.cat=key;repaint('[data-uf-cat="'+key+'"]')},'uf-mcard');
        card.dataset.ufCat=key;
        card.setAttribute('aria-pressed',String(state.cat===key));
        const topRow=div('uf-mcard-top',
          el('strong','',c.label),
          el('span','uf-pill '+tierClass(dec.priorityTier),dec.priorityTier)
        );
        const kpiLine=key==='audio'
          ?'OWS 同比 '+yoy(primaryNode?.yoy11mPct)+'（TWS '+yoy(env.nodes[0]?.yoy11mPct)+'）'
          :key==='cable'
            ?'TB/USB4 '+yoy(primaryNode?.yoy11mPct)+' · 退货率 '+pct(primaryNode?.returnRatePct)
            :'11m 同比 '+yoy(primaryNode?.yoy11mPct)+' · 退货率 '+(primaryNode?.returnRatePct!=null?pct(primaryNode.returnRatePct):'未披露');
        const newWin=key==='audio'
          ?'OWS 12m 新品占 '+pct(primaryNode?.new12mUnitPct)+' ｜ 中位评 '+int(primaryNode?.medianReviews)
          :'12m 新品占 '+pct(env.newEntrantWindow.new12mUnitPct)+' ｜ 中位评 '+int(env.reviewMoat.medianReviews);
        card.append(
          topRow,
          el('span','uf-mcard-stat',kpiLine),
          el('span','uf-small',newWin),
          el('span','uf-small','包装 wASP '+usd(pr.packageWeightedAsp)+' / 单件 '+usd(pr.perUnitWeightedAsp)),
          el('p','uf-mcard-verdict',dec.verdict)
        );
        grid.append(card);
      }
      container.append(grid);
    }

    function renderCategoryDrilldown(container){
      const c=us.categories[state.cat],den=c.denominators,pr=c.pricing,env=c.environment,dec=c.layoutDecision,voc=c.vocPainPoints;
      const box=div('uf-drill');

      // 顶部定位与剪枝分母透明徽章
      const header=div('uf-drill-head',
        div('',
          div('uf-row-tight',
            el('h3','uf-h3',c.label+' · 市场环境反推与业务布局'),
            el('span','uf-pill '+tierClass(dec.priorityTier),dec.priorityLabel)
          ),
          el('p','uf-small','阶段研判：'+dec.stage+' ｜ 快照 '+c.asOf.snapshot+' · 趋势/退货 '+c.asOf.trendAndReport+' · VOC/自有 '+c.asOf.voc)
        ),
        btn('问这一类美站布局',()=>ctx.ask('market','美站聚焦 · '+c.label+'的市场环境、VOC 痛点和业务布局建议是什么？'),'uf-ask')
      );
      box.append(header);

      // 4 格核心量化指标（明确区分包装价与单件价、12月峰值与去季节化基准）
      const kpis=div('uf-kpis',
        div('uf-kpi',
          el('small','','纯净聚焦规模（剪枝前完整分母）'),
          el('strong','',int(den.pureFocusUnits)+' 件/月'),
          el('small','',den.pureFocusRows+' 款（原始 '+den.rawRows+' 行 → 有效 '+den.eligibleRows+' 款）；剪枝核心 '+den.prunedCoreBrandCount+' 品牌留存 '+pct(den.unitRetentionPct)+' 销量')
        ),
        div('uf-kpi',
          el('small','','去季节化常态月量基准'),
          el('strong','',int(env.seasonality.deSeasonalizedPureUnits)+' 件/月'),
          el('small','','12 月快照峰值 '+env.seasonality.decSpikeRatio+'x（严禁按 12 月峰值直接备货）')
        ),
        div('uf-kpi',
          el('small','','包装 wASP / 单件折算参考价'),
          el('strong','',usd(pr.packageWeightedAsp)+' / '+usd(pr.perUnitWeightedAsp)),
          el('small','','纯 1-Pack 均价 '+usd(pr.singlePackWeightedAsp)+'（'+pr.singlePackCount+' 款）；多件装占 '+pct(pr.multiPackUnitSharePct))
        ),
        div('uf-kpi',
          el('small','','集中度 CR3/CR5 与新进窗口'),
          el('strong','',pct(env.cr3Pct)+' / '+pct(env.cr5Pct)),
          el('small','','12m 新品占 '+pct(env.newEntrantWindow.new12mUnitPct)+'（6m '+pct(env.newEntrantWindow.new6mUnitPct)+'）'+(env.newEntrantWindow.excludedSentinelDateRows?' · 已剔 '+env.newEntrantWindow.excludedSentinelDateRows+' 款哨兵日':''))
        )
      );
      box.append(kpis);
      // 常驻紧凑单行事实摘要：无需切页签即可核对叶节点增速/退货率披露与自有在售现状
      const ownB=c.prunedEntities.ownBrands;
      const sumUnits=arr=>arr.reduce((s,x)=>s+(Number.isFinite(x.units)?x.units:0),0);
      const mbArr=ownB.confirmedStoreMbestUs||[],yiArr=ownB.pendingVerifyStoreYisgen||[],oosArr=ownB.oosCasualties||[];
      const factParts=env.nodes.map(n=>{
        const ret=n.returnRatePct!=null?'退货 '+pct(n.returnRatePct):'退货率未披露';
        return n.label+' 11m '+yoy(n.yoy11mPct)+'（'+ret+'）';
      });
      const ownSummary=[
        'Mbest-US '+mbArr.length+' 款'+(mbArr.length?'（'+int(sumUnits(mbArr))+' 件/月）':''),
        yiArr.length?'YISGEN 待核实 '+yiArr.length+' 款'+(sumUnits(yiArr)?'（'+int(sumUnits(yiArr))+' 件/月）':''):'',
        oosArr.length?'断货 '+oosArr.length+' 款':''
      ].filter(Boolean).join(' · ');
      const factStrip=div('uf-fact-strip');
      factStrip.append(
        div('uf-fact-group',el('span','uf-fact-k','细类快照'),...factParts.map(t=>el('span','uf-fact-item',t))),
        div('uf-fact-group',el('span','uf-fact-k','自有现状'),el('span','uf-fact-item uf-fact-own',ownSummary))
      );
      box.append(factStrip);
      if(den.tagThreeTierNote)box.append(el('p','uf-callout-inline',den.tagThreeTierNote));

      // 3 个子视角标签页 + 右侧「全部展开 / 分页阅读」开关
      const nodeCount=env.nodes.length;
      const painCount=(voc.topPainPoints&&voc.topPainPoints.length)||0;
      const brandCount=c.prunedEntities.headBrands.length;
      const subtabDefs=[
        {id:'decision',label:'核心判断与布局',badge:''},
        {id:'voc',label:'赛道增速与 VOC 痛点',badge:nodeCount+' 节点 · '+painCount+' 痛点'},
        {id:'battle',label:'头部战场与我司对照',badge:brandCount+' 品牌'}
      ];
      const tablist=div('uf-subtabs');
      tablist.setAttribute('role','tablist');
      tablist.setAttribute('aria-label','美站品类分析子视角');
      for(let i=0;i<subtabDefs.length;i++){
        const d=subtabDefs[i];
        const selected=!state.expandAll&&state.subtab===d.id;
        const tb=btn('',()=>{
          state.expandAll=false;
          state.subtab=d.id;
          repaint('[data-uf-subtab="'+d.id+'"]');
        },'uf-subtab');
        tb.dataset.ufSubtab=d.id;
        tb.id='uf-tab-'+d.id;
        tb.setAttribute('role','tab');
        tb.setAttribute('aria-selected',String(selected));
        tb.setAttribute('aria-controls','uf-panel-'+d.id);
        tb.tabIndex=selected?0:(state.expandAll&&i===0?0:-1);
        tb.append(el('span','uf-subtab-label',d.label));
        if(d.badge)tb.append(el('span','uf-subtab-badge',d.badge));
        tb.addEventListener('keydown',ev=>{
          if(!['ArrowLeft','ArrowRight','Home','End'].includes(ev.key))return;
          ev.preventDefault();
          const nextIdx=ev.key==='Home'?0:ev.key==='End'?subtabDefs.length-1:(i+(ev.key==='ArrowRight'?1:-1)+subtabDefs.length)%subtabDefs.length;
          const nextId=subtabDefs[nextIdx].id;
          state.expandAll=false;
          state.subtab=nextId;
          repaint('[data-uf-subtab="'+nextId+'"]');
        });
        tablist.append(tb);
      }
      const expandBtn=choiceBtn(state.expandAll?'分页阅读':'全部展开',()=>{
        state.expandAll=!state.expandAll;
        repaint('[data-uf-expand="1"]');
      },state.expandAll,'uf-expand-toggle');
      expandBtn.dataset.ufExpand='1';
      box.append(div('uf-subtabs-bar',tablist,expandBtn));

      const panels=div('uf-panels');
      const makePanel=(key,children)=>{
        const p=div('uf-panel',...children);
        p.id='uf-panel-'+key;
        p.dataset.ufPanel=key;
        p.setAttribute('role','tabpanel');
        p.setAttribute('aria-labelledby','uf-tab-'+key);
        if(!state.expandAll&&state.subtab!==key)p.classList.add('uf-panel-hidden');
        return p;
      };

      // 面板 1：核心判断与布局（市场环境反推 & 行动布局决策）
      const twoCol=div('uf-two');
      const left=div('uf-card',
        el('h4','uf-h4','1. 市场环境反推（数据口径分列，零跨日混算）'),
        el('p','uf-body',dec.marketInference),
        el('h4','uf-h4','我司现状与短板直面（NOVOO / Omars / Mbest-US）'),
        el('p','uf-body uf-gap-text',dec.ownGapDiagnosis)
      );
      const right=div('uf-card uf-decision-card',
        el('h4','uf-h4','2. 业务布局与打法建议'),
        div('uf-kv',
          div('',el('small','','主攻品牌分工'),el('b','',dec.leadBrand)),
          div('',el('small','','建议切入价格带'),el('b','',dec.entryPriceBandUsd)),
          div('',el('small','','目标产品形态'),el('b','',dec.targetFormFactor))
        ),
        el('h5','uf-h5','核心差异化切口'),
        el('ul','uf-list',''),
        el('h5','uf-h5','红海陷阱与前置 QA 门禁'),
        el('ul','uf-list uf-list-warn','')
      );
      const ulSpec=right.querySelectorAll('ul')[0],ulTrap=right.querySelectorAll('ul')[1];
      for(const s of dec.specDifferentiation)ulSpec.append(el('li','',s));
      for(const s of dec.trapsToAvoid)ulTrap.append(el('li','','【避坑】'+s));
      for(const s of dec.qaGates)ulTrap.append(el('li','','【门禁】'+s));
      twoCol.append(left,right);

      // 面板 2：赛道增速与 VOC 痛点（细分叶节点趋势与退货率对照 + 真实买家 VOC）
      const nodeRows=env.nodes.map(n=>[
        n.label+' ('+n.nodeId+')',
        yoy(n.yoy11mPct),
        yoy(n.yoySepNovPct),
        n.returnRatePct!=null?pct(n.returnRatePct):'未披露（原始0占位）',
        pct(n.amazon1pPct),
        pct(n.cnSellerVolPct),
        int(n.pureFocusSkus)+' 款 / '+usd(n.pureFocusWasp),
        int(n.medianReviews)
      ]);
      const nodeCard=div('uf-card',
        el('h4','uf-h4','3. 细分赛道增速、退货率与壁垒（2026-12-27 category_trend / category_report）'),
        table(['叶节点','11m 同比','9–11月同比','退货率','Amazon 1P','中国卖家','聚焦款数 / wASP','评论中位'],nodeRows,'美站细类趋势与退货率')
      );

      // 真实美亚买家 VOC 痛点条 + 可点击 ASIN
      const vocCard=div('uf-card',
        div('uf-card-head',
          el('h4','uf-h4','4. 真实美亚买家 VOC 痛点（'+voc.sourceTool+'）'),
          el('span','uf-small',voc.vocSampleLabel)
        )
      );
      if(voc.topPainPoints?.length){
        const bars=div('uf-voc-list');
        for(const p of voc.topPainPoints){
          const row=div('uf-voc-row');
          const meta=div('uf-voc-meta',
            el('strong','',p.topicZh||p.topic),
            el('span','uf-pill uf-pill-neg',pct(p.negRatePct)+' 负评（'+p.negativeMentions+'/'+p.totalMentions+'）'),
            el('span','uf-small',p.brand+' · '+usd(p.price)+' · '),
            asinLink(p.asin)
          );
          const track=div('uf-bar-track',el('i','uf-bar-fill'));
          track.firstChild.style.width=Math.min(100,p.negRatePct)+'%';
          row.append(meta,track,el('p','uf-small',p.quote));
          bars.append(row);
        }
        vocCard.append(bars);
      }
      if(voc.ownNegReviewAudit){
        const a=voc.ownNegReviewAudit;
        vocCard.append(div('uf-callout uf-callout-warn',
          el('b','','自有断货卡复盘：'+a.brand+' '+a.asin+'（'+a.sampleScope+'）'),
          el('p','uf-small','短期失效/电量耗尽提及 '+a.earlyDeathMentions+'/'+a.reviewCount+'（'+pct(a.earlyDeathRatePct)+'），Find My 断连/配对失效提及 '+a.pairingDropMentions+'/'+a.reviewCount+'（'+pct(a.pairingDropRatePct)+'）。样例差评：'+a.sampleQuotes.map(q=>q.stars+'★ “'+q.title+'”').join('；'))
        ));
      }
      if(voc.leaderSummaries?.length){
        vocCard.append(summary('查看头部/代表款 AI 买家摘要原文（'+voc.leaderSummaries.length+' 款）',div('uf-sublist',
          ...voc.leaderSummaries.map(s=>div('uf-quote-item',
            div('uf-row-tight',el('strong','',s.brand),asinLink(s.asin),el('span','uf-small',usd(s.price)+' · '+int(s.units)+' 件/月')),
            el('p','uf-small',s.quote)
          ))
        )));
      }

      // 面板 3：剪枝后的头部品牌 vs 我司三品牌战场
      const hbRows=c.prunedEntities.headBrands.map(b=>[
        '#'+b.rankInPureFocus+' '+b.brand,
        roleLabel[b.role]||b.role,
        int(b.skus),
        int(b.units),
        pct(b.shareOfPureFocusPct),
        usd(b.weightedAsp)+' / '+usd(b.perUnitAsp),
        int(b.medianReviews),
        asinLink(b.topAsin)
      ]);
      const battle=div('uf-card',
        div('uf-card-head',
          el('h4','uf-h4','5. 剪枝后核心战场（'+den.prunedCoreBrandCount+' 个头部/细分领军品牌，占完整聚焦分母 '+pct(den.unitRetentionPct)+' 销量）'),
          el('span','uf-small','份额严格以完整 pureFocus '+int(den.pureFocusUnits)+' 件为分母，零截断失真')
        ),
        table(['品牌（聚焦排名）','角色','聚焦款数','月估量','完整分母占比','包装 / 单件 wASP','评论中位','头部代表款'],hbRows,'剪枝后核心头部品牌')
      );
      const ownAll=[
        ...c.prunedEntities.ownBrands.confirmedStoreMbestUs,
        ...c.prunedEntities.ownBrands.pendingVerifyStoreYisgen,
        ...c.prunedEntities.ownBrands.oosCasualties
      ];
      if(ownAll.length){
        const ownRows=ownAll.map(s=>[
          s.brand,
          asinLink(s.asin),
          storeBadge[s.storeStatus]||s.storeStatus,
          usd(s.price),
          s.units!=null?int(s.units):'—',
          s.ratings!=null?num(s.ratings,1)+'★ ('+int(s.ratingCount)+')':'—',
          s.title.slice(0,55)
        ]);
        battle.append(
          el('h5','uf-h5','本品类我司三品牌/店铺实测对照（2026-12-29；Mbest-US 与 YISGEN 严格分列）'),
          table(['品牌','ASIN','店铺与状态','价格','月估量','评分(评数)','商品摘要'],ownRows,'本品类自有品牌对照')
        );
      }else{
        battle.append(el('p','uf-callout-inline','本品类我司（NOVOO / Omars / Mbest-US）当前美站 0 款在售 SKU，属零存量冷启动赛道。'));
      }
      if(c.prunedEntities.directPeers?.length){
        battle.append(summary('查看同档可比中小品牌参照（'+c.prunedEntities.directPeers.length+' 家）',
          table(['参照品牌','相近分','权重','款数','月估量','中位价','代表款'],
            c.prunedEntities.directPeers.map(p=>[p.brand,num(p.score,1),p.weight+'%',int(p.skus),int(p.units),usd(p.medianPrice),p.topAsin?asinLink(p.topAsin):'—']),
            '同档参照品牌')
        ));
      }

      panels.append(
        makePanel('decision',[twoCol]),
        makePanel('voc',[nodeCard,vocCard]),
        makePanel('battle',[battle])
      );
      box.append(panels);
      container.append(box);
    }

    function renderBrandAndRoadmap(container){
      // 三品牌分工 + Hub 基盘呼应（原生折叠抽屉，默认收起，打印态强制展开）
      const own=us.ownBrandMatrix,conf=own.confirmedOwnStore,pend=own.pendingVerifyStore,hub=us.hubBaseline;
      const bInner=div('uf-fold-inner',
        el('p','uf-small','已确认主店 Mbest-US：'+conf.skuCount+' 款 / '+int(conf.totalMonthlyUnits)+' 件（扩展坞基盘占 '+pct(conf.legacyHubSharePct)+'，五类聚焦占 '+pct(conf.focus5SharePct)+'）；YISGEN '+pend.skuCount+' 款 / '+int(pend.totalMonthlyUnits)+' 件单独列示待核实')
      );
      const bGrid=div('uf-brand-grid');
      for(const b of us.brandDivision){
        bGrid.append(div('uf-subcard',
          div('uf-card-head',el('strong','',b.entity),el('span','uf-pill uf-pill-muted',b.entityType)),
          el('p','uf-small','美站现状：'+b.usFootprint),
          el('p','uf-body','战略定位：'+b.strategicRole),
          el('p','uf-small','主攻品类：'+b.priorityCategories.join('；')),
          el('p','uf-small uf-action-text','近期动作：'+b.immediateAction)
        ));
      }
      bInner.append(
        bGrid,
        div('uf-callout-inline',
          el('b','',hub.label+'：'),
          el('span','',hub.note)
        )
      );
      container.append(makeFoldDrawer(
        'brands',
        '二、我司三品牌与店铺分工（NOVOO / Omars / Mbest-US）',
        '主店 Mbest-US '+conf.skuCount+' 款 / '+int(conf.totalMonthlyUnits)+' 件 · YISGEN 待核实 '+pend.skuCount+' 款',
        bInner,
        state,
        'openBrands'
      ));

      // 下一阶段省积分演进路线图 + 20261229 积分账本（原生折叠抽屉，默认收起，打印态强制展开）
      const rInner=div('uf-fold-inner',
        el('p','uf-small','本次 2026-12-29 实花 '+ledger.totalCreditsSpent+' / '+ledger.budgetCap+' 点（仅美站，欧洲 0 点，归档 '+ledger.archiveJsonCount+' 份 SHA-256 原件）')
      );
      const rGrid=div('uf-road-grid');
      for(const step of pack.nextStageRoadmap){
        rGrid.append(div('uf-subcard',
          div('uf-card-head',
            el('strong','',step.title),
            el('span','uf-pill uf-pill-teal',step.monthlyCredits?step.monthlyCredits+' 点/月':'0 额外点数')
          ),
          el('p','uf-small uf-impact-text',step.impact),
          el('p','uf-small',step.detail)
        ));
      }
      rInner.append(rGrid);
      rInner.append(summary('查看 2026-12-29 美站专项采集积分账本（'+ledger.totalCreditsSpent+' 积分 · 0 欧洲调用）',
        table(['接口工具','调用次数','成功','无数据','消耗积分'],
          ledger.byTool.map(t=>[t.tool,int(t.calls),int(t.ok),int(t.unavailable),int(t.credits)]),
          '2026-12-29 Sorftime 积分明细')
      ));
      container.append(makeFoldDrawer(
        'roadmap',
        '三、下一阶段低消耗迭代路线与积分账本',
        '常态 ~'+gov.monthlyOperatingCreditsTarget+' 点/月 · 省点 '+pct(gov.creditSavingVs7SitePct),
        rInner,
        state,
        'openRoadmap'
      ));
    }

    function repaint(focusSelector){
      const head=div('uf-head',
        div('uf-head-left',
          el('h2','uf-heading','亚马逊美站聚焦与业务布局'),
          el('span','uf-small','聚焦五大核心品类 · 剪枝长尾保留头部与我司三品牌 · 欧洲五站零积分预留接口 · '+pack.version)
        ),
        div('uf-region-bar',
          choiceBtn('美国站 · 活跃聚焦（'+us.asOf.tagTop100+'）',()=>{state.region='US';repaint('[data-uf-region="US"]')},state.region==='US','uf-rbtn'),
          choiceBtn('欧洲五站 · DE/GB/FR/IT/ES（接口预留）',()=>{state.region='EU';repaint('[data-uf-region="EU"]')},state.region==='EU','uf-rbtn')
        )
      );
      head.querySelectorAll('.uf-rbtn')[0].dataset.ufRegion='US';
      head.querySelectorAll('.uf-rbtn')[1].dataset.ufRegion='EU';
      head.querySelector('.uf-region-bar').setAttribute('role','group');
      head.querySelector('.uf-region-bar').setAttribute('aria-label','切换活跃聚焦区域与欧洲预留接口');

      const body=div('uf-body-stack');
      if(state.region==='EU'){
        renderEuReserved(body);
      }else{
        renderPriorityMatrix(body);
        renderCategoryDrilldown(body);
        renderBrandAndRoadmap(body);
      }
      root.replaceChildren(head,body);
      if(focusSelector)root.querySelector(focusSelector)?.focus({preventScroll:true});
    }
    repaint();
  }

  g.DNSUSFocus=Object.freeze({mount});
})(window);
