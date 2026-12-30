// 50_governance.js —— 渲染器：数据治理标注（数据截至 / 可靠度角标 / 快报徽标 / 待补录 / P0 降级熄绿与页头提示）
// 数据来源：词条注册表与 P0 统一契约（META / PEND / ASOF / DDATA._snapshot / DDATA._freshness）
(function(){
  var dataDate=(SNAPSHOT&&SNAPSHOT.data_as_of)||ASOF;
  if(dataDate){
    var el0=document.getElementById('asof');
    if(el0){
      el0.textContent=dataDate;
      if(SNAPSHOT&&SNAPSHOT.as_of){
        el0.title='数据最新观测日：'+dataDate+' · 状态评估日：'+SNAPSHOT.as_of+(SNAPSHOT.generated_at?' · 生成时间：'+String(SNAPSHOT.generated_at).slice(0,19).replace('T',' '):'');
      }
    }
  }
  var seenPagePids=Object.create(null),issuesOnPage=[];
  var pageCounts={stale:0,failed:0,deviation:0,suspect:0,silent:0,other:0,total:0};
  function countPagePid(pid){
    if(!pid||seenPagePids[pid])return;
    seenPagePids[pid]=true;
    var info=typeof classifyFreshness==='function'?classifyFreshness(pid):null;
    if(!info||!info.isDegraded)return;
    pageCounts.total++;issuesOnPage.push(pid);
    var raw=info.raw||{};
    var reasons=Array.isArray(raw.degraded_reasons)?raw.degraded_reasons:[];
    var matched=false;
    if(raw.collect_status==='failed'){pageCounts.failed++;matched=true;}
    if(['deviation','fetch_failed','pending_alignment','expired'].indexOf(raw.verification_status)>=0){pageCounts.deviation++;matched=true;}
    if(reasons.indexOf('value_suspect')>=0){pageCounts.suspect++;matched=true;}
    if(raw.freshness_status==='stale'||reasons.indexOf('collection_stale')>=0){pageCounts.stale++;matched=true;}
    if(raw.freshness_status==='source_silent'){pageCounts.silent++;matched=true;}
    if(!matched)pageCounts.other++;
  }
  function cardHealthInfo(ids){
    if(typeof classifyFreshness!=='function')return null;
    var primary=classifyFreshness('P'+ids[0]);
    if(ids.length<=1)return primary;
    var rank={err:3,warn:2,unknown:1,fresh:0,neutral:0};
    var best=primary,bestRank=primary?(rank[primary.level]||0):-1;
    for(var i=1;i<ids.length;i++){
      var cand=classifyFreshness('P'+ids[i]);
      if(!cand)continue;
      var r=rank[cand.level]||0;
      if(r>bestRank){best=cand;bestRank=r;}
    }
    return best;
  }
  root.querySelectorAll('.card[data-k]').forEach(function(el){
    var ids=el.getAttribute('data-k').split(/\s+/).filter(Boolean);
    if(!ids.length)return;
    var pid='P'+ids[0];
    ids.forEach(function(id){countPagePid('P'+id)});
    var top=el.querySelector('.card-top');
    var info=cardHealthInfo(ids);
    // P0：仅 freshness_status==='fresh' 且无降级/留值异常才保持绿点；其余异常熄灭绿点转警告/中性；
    // P3-3：初始即为 dot.y（受限/接入中）的降级卡保留接入限制芯片，并列追加本轮健康异常芯片与完整悬停提示
    if(info){
      var dot=top?top.querySelector('span.dot.g,span.dot.y'):null;
      if(info.level==='err'||info.level==='warn'){
        el.setAttribute('data-health',info.level==='err'?'degraded-err':'degraded');
        if(dot&&dot.classList.contains('g')){
          dot.classList.remove('g');dot.classList.add('y');
          dot.setAttribute('data-status-label',info.shortLabel);
          dot.setAttribute('data-status-tone',info.tone);
          dot.title=info.tooltip;
        }else if(dot&&dot.classList.contains('y')){
          dot.title=(dot.title?dot.title+' · ':'')+'本轮状态：'+info.shortLabel+'（'+info.tooltip+'）';
          if(top&&!top.querySelector('.health-chip')){
            var hc=document.createElement('span');
            hc.className='chip health-chip '+info.tone;
            hc.setAttribute('data-health-chip','1');
            hc.title=info.tooltip;
            var hdot=document.createElement('span');hdot.className='cdot';
            hc.appendChild(hdot);
            hc.appendChild(document.createTextNode(info.shortLabel));
            dot.parentNode.insertBefore(hc,dot.nextSibling);
          }
        }
      }else if(info.level==='unknown'){
        el.setAttribute('data-health','unknown');
        if(dot&&dot.classList.contains('g')){
          dot.classList.remove('g');dot.classList.add('y');
          dot.setAttribute('data-status-label',info.shortLabel);
          dot.setAttribute('data-status-tone','c-static');
          dot.title=info.tooltip;
        }
      }else if(info.kind==='pending'){
        if(dot&&dot.classList.contains('g')){
          dot.classList.remove('g');dot.classList.add('y');
          dot.setAttribute('data-status-label',info.shortLabel);
          dot.setAttribute('data-status-tone','c-static');
          dot.title=info.tooltip;
        }
      }else if(info.level==='fresh'&&dot&&dot.classList.contains('g')&&info.tooltip){
        dot.title=(dot.title?dot.title+' · ':'')+info.tooltip;
      }
    }
    var meta=META[pid]; if(!meta||!top)return;
    var rl=meta.r||'';
    var b=document.createElement('span');
    b.className='rlbadge '+(rl==='A'?'a':rl==='C'?'c':'b');
    b.textContent=rl;
    b.title='可靠度'+rl+'级'+(meta.k?('：'+meta.k):'')+'（数据治理分级）';
    (top.querySelector('.card-tools') || top).appendChild(b);
    if(PEND[pid]){
      var w=document.createElement('span');w.className='warn-tag';
      w.textContent='缺'+PEND[pid]+'待考证';w.title='缺失季度待人工考证补录（见待补录清单）';
      (top.querySelector('.card-tools') || top).appendChild(w);
    }
    var s=getSeries(pid,1);
    if(s&&/快报|闪估|ECFIN/.test(s.src||'')){
      var kb=document.createElement('span');kb.className='kbflag';kb.textContent='快报';
      kb.title='当前为快报/闪估值，正式值发布后自动替换';
      (top.querySelector('.card-tools') || top).appendChild(kb);
    }
  });
  // 横条项（.sc）与行情速记（.tk）子词条降级提示（不改变高度，悬停可见降级原因与三时钟）
  root.querySelectorAll('.sc[data-k],.tk[data-tk]').forEach(function(item){
    var raw=item.getAttribute('data-tk')||item.getAttribute('data-k')||'';
    var m=/^P?(\d+)/i.exec(raw.trim());if(!m)return;
    var pid='P'+Number(m[1]);
    countPagePid(pid);
    var info=typeof classifyFreshness==='function'?classifyFreshness(pid):null;
    if(!info||!info.isDegraded)return;
    item.setAttribute('data-health',info.level==='err'?'degraded-err':'degraded');
    if(info.tooltip)item.title=(item.title?item.title+' · ':'')+info.shortLabel+'：'+info.tooltip;
  });
  // P0 页头轻量降级提示条（不修改 .workspace-metric 三格，仅在降级快照或本页存在降级项时展示）
  var hero=document.getElementById('workspaceOverview');
  var isDegradedSnap=!!(SNAPSHOT&&SNAPSHOT.gate_level==='degraded');
  root.dataset.issuePids=issuesOnPage.join(' ');
  if(hero&&(pageCounts.total>0||isDegradedSnap)&&!hero.querySelector('.snapshot-degraded-banner')){
    var parts=[];
    if(pageCounts.failed)parts.push(pageCounts.failed+' 项采集异常');
    if(pageCounts.deviation)parts.push(pageCounts.deviation+' 项核验异常/过期');
    if(pageCounts.suspect)parts.push(pageCounts.suspect+' 项数值存疑');
    if(pageCounts.stale)parts.push(pageCounts.stale+' 项超期');
    if(pageCounts.silent)parts.push(pageCounts.silent+' 项源静默');
    if(pageCounts.other)parts.push(pageCounts.other+' 项保留旧值');
    var allTotal=(SNAPSHOT&&SNAPSHOT.degraded_summary&&SNAPSHOT.degraded_summary.total_degraded_items)||0;
    var summaryText=parts.length
      ?('本页 '+pageCounts.total+' 项需核对（'+parts.join(' · ')+(parts.length>1?'，原因可重叠':'')+'）'+(allTotal?' · 全库降级共 '+allTotal+' 项':''))
      :('全库共 '+allTotal+' 项处于降级/保留旧值状态');
    var evalDay=(SNAPSHOT&&SNAPSHOT.as_of)||getSnapshotDate();
    var banner=document.createElement('div');
    banner.className='snapshot-degraded-banner'+(pageCounts.failed||pageCounts.deviation?' is-err':'');
    banner.setAttribute('role','status');
    var icon=document.createElement('span');icon.className='degraded-banner-icon';icon.setAttribute('aria-hidden','true');icon.textContent='⚠';
    var copy=document.createElement('span');copy.className='degraded-banner-text';
    var note=document.createElement('span'),detail=document.createElement('span');
    note.textContent='基础指标截至 '+evalDay+'　'+(pageCounts.total?'本页 '+pageCounts.total+' 项需核对'+(allTotal?' / 全库 '+allTotal+' 项降级':''):'本页未发现异常，全库共 '+allTotal+' 项降级/留值');
    detail.className='degraded-explain';
    detail.textContent=parts.length?'（'+parts.join('、')+(parts.length>1?'，原因可重叠':'')+'）':'';
    copy.append(note,detail);copy.title=evalDay+' 降级快照 · '+summaryText;
    var action=document.createElement('button');action.type='button';action.className='degraded-banner-btn';
    if(pageCounts.total){action.setAttribute('data-open-degraded','1');action.textContent='查看明细';action.title='仅列出本页 '+pageCounts.total+' 项需要核对的基础指标';}
    else {action.textContent='查看本页来源';action.addEventListener('click',function(){document.getElementById('provbtn')?.click()});}
    banner.appendChild(icon);banner.appendChild(copy);banner.appendChild(action);
    var cov=hero.querySelector('.coverage-summary');
    if(cov&&cov.parentNode===hero)hero.insertBefore(banner,cov.nextSibling);
    else hero.appendChild(banner);
  }

  // ===== Wave 1 · FE-B4 128 键 SLA 时效与治理健康矩阵条（附录顶部） =====
  function buildFallbackHealthSummary(){
    var fMap=(typeof DDATA!=='undefined'&&DDATA&&DDATA._freshness&&typeof DDATA._freshness==='object')?DDATA._freshness:null;
    var snap=(typeof DDATA!=='undefined'&&DDATA&&DDATA._snapshot&&typeof DDATA._snapshot==='object')?DDATA._snapshot:SNAPSHOT;
    var statuses=['fresh','stale','static','pending','source_silent','exempt','unknown'];
    var byStatus={fresh:0,stale:0,static:0,pending:0,source_silent:0,exempt:0,unknown:0};
    var items=Object.create(null);
    var retained=0,frozen=0,blockedUnion=0;
    if(fMap&&Object.keys(fMap).length){
      var keys=Object.keys(fMap).sort(function(a,b){return Number(a.slice(1))-Number(b.slice(1));});
      keys.forEach(function(pid){
        var f=fMap[pid]||{};
        var st=statuses.indexOf(f.freshness_status)>=0?f.freshness_status:'unknown';
        var isRet=f.retained_previous===true;
        var isFrz=typeof isFrozenPid==='function'?isFrozenPid(pid):false;
        byStatus[st]++;
        if(isRet)retained++;
        if(isFrz)frozen++;
        if(isRet||isFrz||st==='unknown')blockedUnion++;
        items[pid]={onboard:!isFrz&&st!=='exempt',frozen:isFrz,retained:isRet,status:st};
      });
      var regCount=(snap&&snap.counts&&Number.isInteger(snap.counts.registered_item_count))?snap.counts.registered_item_count:keys.length;
      var onbCount=(snap&&snap.counts&&Number.isInteger(snap.counts.onboard_item_count))?snap.counts.onboard_item_count:Object.keys(items).filter(function(k){return items[k].onboard;}).length;
      return {
        mode:'freshness_fallback',
        registered:regCount,
        onboard:onbCount,
        by_status:byStatus,
        retained:retained,
        unknown:byStatus.unknown,
        frozen:frozen,
        blocked_union:blockedUnion,
        items:items
      };
    }
    var provList=(typeof PROV!=='undefined'&&Array.isArray(PROV))?PROV:[];
    provList.forEach(function(p){
      var pid='P'+p.id;
      var isFrz=p.status==='暂停采集'||(typeof isFrozenPid==='function'&&isFrozenPid(pid));
      var st=p.status==='静态维护'?'static':((isFrz||p.status==='停显保留'||p.status==='入口/受限')?'exempt':(p.status==='成功'?'fresh':'unknown'));
      byStatus[st]++;
      if(isFrz)frozen++;
      if(isFrz||st==='unknown')blockedUnion++;
      items[pid]={onboard:!isFrz,frozen:isFrz,retained:false,status:st};
    });
    return {
      mode:'prov_fallback',
      registered:provList.length,
      onboard:provList.length-frozen,
      by_status:byStatus,
      retained:0,
      unknown:byStatus.unknown,
      frozen:frozen,
      blocked_union:blockedUnion,
      items:items
    };
  }

  function mountSlaHealthMatrix(){
    var app=document.getElementById('appendix');
    if(!app||app.querySelector('#slaHealthMatrix'))return;
    var body=app.querySelector('.prov-body');
    if(!body)return;
    var analyticsHs=(window.DNSAnalytics&&DNSAnalytics.isAvailable())?DNSAnalytics.getHealthSummary():null;
    var hs=analyticsHs?Object.assign({mode:'analytics'},analyticsHs):buildFallbackHealthSummary();
    if(!hs||!hs.registered)return;

    var provList=(typeof PROV!=='undefined'&&Array.isArray(PROV))?PROV:[];
    var localPidSet=Object.create(null);
    provList.forEach(function(p){localPidSet['P'+p.id]=true;});
    var localCounts={fresh:0,stale:0,static:0,exempt:0,unknown:0,pending:0,source_silent:0,degraded:0};
    provList.forEach(function(p){
      var pid='P'+p.id;
      var it=hs.items&&hs.items[pid];
      var st=it?it.status:((typeof DDATA!=='undefined'&&DDATA&&DDATA._freshness&&DDATA._freshness[pid]&&DDATA._freshness[pid].freshness_status)||'unknown');
      if(localCounts[st]!==undefined)localCounts[st]++;
      if(typeof isPidDegraded==='function'&&isPidDegraded(pid))localCounts.degraded++;
    });

    var statusDefs=[
      {key:'fresh',label:'新鲜在期',tone:'is-fresh'},
      {key:'stale',label:'超期留值/待更',tone:'is-stale'},
      {key:'static',label:'静态维护',tone:'is-static'},
      {key:'exempt',label:'豁免/未上板',tone:'is-exempt'},
      {key:'unknown',label:'时钟待核',tone:'is-unknown'},
      {key:'pending',label:'待接入',tone:'is-pending'},
      {key:'source_silent',label:'源静默',tone:'is-silent'}
    ];

    var panel=document.createElement('div');
    panel.id='slaHealthMatrix';
    panel.className='sla-health-matrix';
    panel.setAttribute('role','region');
    panel.setAttribute('aria-label','全库 SLA 时效与治理健康矩阵');

    var head=document.createElement('div');
    head.className='sla-matrix-head';
    var titleWrap=document.createElement('div');
    titleWrap.className='sla-matrix-title-group';
    var kicker=document.createElement('span');
    kicker.className='sla-matrix-kicker';
    kicker.textContent='SLA GOVERNANCE MATRIX';
    var title=document.createElement('strong');
    title.className='sla-matrix-title';
    var evalDay=(SNAPSHOT&&SNAPSHOT.as_of)||getSnapshotDate();
    title.textContent='全库 '+hs.registered+' 键时效矩阵（在板 '+hs.onboard+' · 本页溯源 '+provList.length+' 键）';
    titleWrap.appendChild(kicker);
    titleWrap.appendChild(title);
    head.appendChild(titleWrap);

    var metaRight=document.createElement('div');
    metaRight.className='sla-matrix-meta';
    var clockTag=document.createElement('span');
    clockTag.className='sla-clock-tag';
    clockTag.textContent='评估日 '+evalDay;
    metaRight.appendChild(clockTag);
    if(hs.mode!=='analytics'){
      var fbTag=document.createElement('span');
      fbTag.className='sla-fallback-tag';
      fbTag.textContent=hs.mode==='freshness_fallback'?'基础快照只读模式（无 _analytics）':'登记表基础只读模式';
      metaRight.appendChild(fbTag);
    }
    head.appendChild(metaRight);
    panel.appendChild(head);

    // 128 键极简色块矩阵条（留值/未知/冻结以中性灰/斜纹硬隔离，不可点击，不计入故障率）
    var bar=document.createElement('div');
    bar.className='sla-wafer-strip';
    bar.setAttribute('aria-hidden','true');
    var allPids=Object.keys(hs.items||{}).sort(function(a,b){return Number(a.slice(1))-Number(b.slice(1));});
    if(allPids.length){
      allPids.forEach(function(pid){
        var it=hs.items[pid];
        var cell=document.createElement('span');
        var cls='sla-wafer';
        var tip=pid+' · ';
        if(it.frozen){
          cls+=' is-neutral-locked is-frozen';
          tip+='尚未获批接入（冻结，不计入故障率）';
        }else if(it.retained){
          cls+=' is-neutral-locked is-retained';
          tip+='触发降级留值保护（'+it.status+'，已隔离出当前排名）';
        }else if(it.status==='unknown'){
          cls+=' is-neutral-locked is-unknown';
          tip+='日期依据不足（已隔离出当前排名）';
        }else{
          cls+=' is-'+it.status;
          tip+=it.status;
        }
        if(!localPidSet[pid])cls+=' is-offpage';
        cell.className=cls;
        cell.title=tip;
        bar.appendChild(cell);
      });
    }else{
      statusDefs.forEach(function(sd){
        var cnt=hs.by_status[sd.key]||0;
        if(!cnt)return;
        var seg=document.createElement('span');
        seg.className='sla-seg '+sd.tone;
        seg.style.flexGrow=String(cnt);
        seg.title=sd.label+'：'+cnt;
        bar.appendChild(seg);
      });
    }
    panel.appendChild(bar);

    // 七态互斥计数 + 一键筛选本页 PROV
    var filterRow=document.createElement('div');
    filterRow.className='sla-status-pills';
    filterRow.setAttribute('role','toolbar');
    filterRow.setAttribute('aria-label','按 SLA 时效状态筛选本页溯源词条');

    function setHealthFilter(filterVal,activeBtn){
      var selSt=document.getElementById('pfStatus');
      if(filterVal==='__degraded__'){
        app.removeAttribute('data-health-filter');
        if(selSt)selSt.value='__degraded__';
      }else{
        if(selSt)selSt.value='';
        if(filterVal)app.setAttribute('data-health-filter',filterVal);
        else app.removeAttribute('data-health-filter');
      }
      filterRow.querySelectorAll('[data-sla-filter]').forEach(function(b){
        var on=b===activeBtn;
        b.classList.toggle('is-active',on);
        b.setAttribute('aria-pressed',on?'true':'false');
      });
      app.setAttribute('data-open','true');
      if(typeof renderProv==='function')renderProv();
    }

    function makeFilterBtn(filterKey,label,globalCount,localCount,toneCls){
      var btn=document.createElement('button');
      btn.type='button';
      btn.className='sla-pill '+toneCls+(filterKey===''?' is-active':'');
      btn.setAttribute('data-sla-filter',filterKey);
      btn.setAttribute('aria-pressed',filterKey===''?'true':'false');
      var nameSpan=document.createElement('span');
      nameSpan.className='sla-pill-label';
      nameSpan.textContent=label;
      var numSpan=document.createElement('b');
      numSpan.className='sla-pill-count';
      numSpan.textContent=String(globalCount);
      btn.appendChild(nameSpan);
      btn.appendChild(numSpan);
      if(provList.length!==hs.registered&&filterKey!==''){
        var sub=document.createElement('small');
        sub.className='sla-pill-local';
        sub.textContent='本页'+localCount;
        btn.appendChild(sub);
      }
      if(filterKey!==''&&localCount===0){
        btn.disabled=true;
        btn.title='本页无此状态词条（全库 '+globalCount+' 项）';
      }else{
        btn.title=filterKey===''?'显示本页全部 '+provList.length+' 项溯源词条':'筛选本页「'+label+'」词条（本页 '+localCount+' / 全库 '+globalCount+'）';
        btn.addEventListener('click',function(){
          var current=app.getAttribute('data-health-filter')||'';
          var selSt=document.getElementById('pfStatus');
          var isSame=(filterKey===''&&!current&&(!selSt||!selSt.value))||(filterKey==='__degraded__'&&selSt&&selSt.value==='__degraded__')||(filterKey&&current===filterKey);
          if(isSame&&filterKey!==''){
            setHealthFilter('',filterRow.querySelector('[data-sla-filter=""]'));
          }else{
            setHealthFilter(filterKey,btn);
          }
        });
      }
      return btn;
    }

    filterRow.appendChild(makeFilterBtn('','全部七态合计',hs.registered,provList.length,'is-all'));
    statusDefs.forEach(function(sd){
      var gCnt=hs.by_status[sd.key]||0;
      var lCnt=localCounts[sd.key]||0;
      // 零计数状态（如 pending 0 / source_silent 0）同样诚实列出以证七态互斥完备
      filterRow.appendChild(makeFilterBtn(sd.key,sd.label,gCnt,lCnt,sd.tone));
    });
    if(localCounts.degraded>0){
      filterRow.appendChild(makeFilterBtn('__degraded__','本页过期/降级',localCounts.degraded,localCounts.degraded,'is-degraded-only'));
    }
    panel.appendChild(filterRow);

    // 独立附加治理标签（中性灰格不可点，与七态互斥计数严格分离，冻结不计入故障率）
    var addonRow=document.createElement('div');
    addonRow.className='sla-addon-row';
    var addonLead=document.createElement('span');
    addonLead.className='sla-addon-lead';
    addonLead.textContent='独立治理标签（正交附加 · 不与七态重复相加）：';
    addonRow.appendChild(addonLead);

    [
      {label:'留值保护',count:hs.retained,note:'已保留上期有效记录，硬隔离出当前异动与排名',cls:'is-addon-retained'},
      {label:'时钟待核',count:hs.unknown,note:'日期依据不足，暂不标绿、禁入当前排名',cls:'is-addon-unknown'},
      {label:'未获批冻结',count:hs.frozen,note:'尚未获批上板（归属豁免分桶），不计入采集故障率',cls:'is-addon-frozen'},
      {label:'禁排隔离并集',count:hs.blocked_union,note:'留值 ∪ 时钟待核 ∪ 冻结去重并集，一律禁入当前业务榜单',cls:'is-addon-union'}
    ].forEach(function(tag){
      var chip=document.createElement('span');
      chip.className='sla-addon-tag '+tag.cls;
      chip.setAttribute('aria-disabled','true');
      chip.title=tag.note;
      var tName=document.createElement('span');
      tName.textContent=tag.label;
      var tVal=document.createElement('b');
      tVal.textContent=String(tag.count);
      chip.appendChild(tName);
      chip.appendChild(tVal);
      addonRow.appendChild(chip);
    });
    panel.appendChild(addonRow);

    var tools=body.querySelector('.prov-tools');
    if(tools)body.insertBefore(panel,tools);
    else body.insertBefore(panel,body.firstChild);
  }

  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mountSlaHealthMatrix,{once:true});
  else setTimeout(mountSlaHealthMatrix,0);
})();
