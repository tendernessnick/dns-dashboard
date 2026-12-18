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
  var seenPagePids=Object.create(null);
  var pageCounts={stale:0,failed:0,deviation:0,suspect:0,silent:0,other:0,total:0};
  function countPagePid(pid){
    if(!pid||seenPagePids[pid])return;
    seenPagePids[pid]=true;
    var info=typeof classifyFreshness==='function'?classifyFreshness(pid):null;
    if(!info||!info.isDegraded)return;
    pageCounts.total++;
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
  if(hero&&(pageCounts.total>0||isDegradedSnap)&&!hero.querySelector('.snapshot-degraded-banner')){
    var parts=[];
    if(pageCounts.failed)parts.push(pageCounts.failed+' 项采集异常');
    if(pageCounts.deviation)parts.push(pageCounts.deviation+' 项核验异常/过期');
    if(pageCounts.suspect)parts.push(pageCounts.suspect+' 项数值存疑');
    if(pageCounts.stale)parts.push(pageCounts.stale+' 项超期');
    if(pageCounts.silent)parts.push(pageCounts.silent+' 项源静默');
    if(pageCounts.other)parts.push(pageCounts.other+' 项保留旧值');
    var summaryText=parts.length
      ?('本页 '+pageCounts.total+' 项降级/保留旧值（'+parts.join(' · ')+'）')
      :('全库共 '+((SNAPSHOT&&SNAPSHOT.degraded_summary&&SNAPSHOT.degraded_summary.total_degraded_items)||0)+' 项处于降级/保留旧值状态');
    var evalDay=(SNAPSHOT&&SNAPSHOT.as_of)||getSnapshotDate();
    var banner=document.createElement('div');
    banner.className='snapshot-degraded-banner'+(pageCounts.failed||pageCounts.deviation?' is-err':'');
    banner.setAttribute('role','status');
    var icon=document.createElement('span');icon.className='degraded-banner-icon';icon.setAttribute('aria-hidden','true');icon.textContent='⚠';
    var copy=document.createElement('span');copy.className='degraded-banner-text';
    copy.textContent='降级快照（评估日 '+evalDay+'）：'+summaryText;
    var action=document.createElement('button');action.type='button';action.className='degraded-banner-btn';
    action.setAttribute('data-open-degraded','1');action.textContent='查看异常明细 ↓';
    banner.appendChild(icon);banner.appendChild(copy);banner.appendChild(action);
    var cov=hero.querySelector('.coverage-summary');
    if(cov&&cov.parentNode===hero)hero.insertBefore(banner,cov.nextSibling);
    else hero.appendChild(banner);
  }
})();
