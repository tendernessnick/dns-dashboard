// 02_analytics.js —— DDATA._analytics v1 只读访问与严格契约校验层
// 契约：按文件名顺序在 00_core.js 之后、所有视图消费层之前加载；
// 绝不使用 window.DDATA 覆盖顶层 const DDATA；旧包缺 _analytics 或版本/时钟不符时优雅退回空结果且零报错。
(function(){
  'use strict';

  var REQUIRED_METRIC_KEYS=[
    'id','pids','mids','label','value','unit','as_of','compare_period',
    'formula_version','sample_n','quality_flag','is_diagnostic_only',
    'evidence_refs','limitations','data_gaps'
  ];
  var QUALITY_FLAGS={pass:1,not_checked:1,diagnostic:1,insufficient:1,blocked:1};
  var DIAGNOSTIC_CASES={A24:1,A27:1};
  var HEALTH_STATUSES=['fresh','stale','static','pending','source_silent','exempt','unknown'];
  var EVENT_CATEGORIES={policy:1,rate:1,tariff:1,regulation:1,earnings:1,industry:1,tech:1,exhibition:1};
  var EVENT_STATUS_RANK={verified_local:0,verified_02_external:1,planned_calendar:2};
  var LOCAL_FROZEN_PIDS={
    P275:1,P276:1,P277:1,P278:1,P279:1,P280:1,P281:1,P282:1,P283:1,P284:1,P285:1
  };

  function hasOwn(obj,key){
    return !!obj&&Object.prototype.hasOwnProperty.call(obj,key);
  }
  function isPlainObject(val){
    return !!val&&typeof val==='object'&&!Array.isArray(val);
  }
  function isoDate(val){
    if(typeof val!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(val))return '';
    var parts=val.split('-').map(Number);
    var dt=new Date(Date.UTC(parts[0],parts[1]-1,parts[2]));
    if(dt.getUTCFullYear()!==parts[0]||dt.getUTCMonth()+1!==parts[1]||dt.getUTCDate()!==parts[2])return '';
    return val;
  }
  function clockDate(val){
    if(typeof val!=='string')return '';
    var s=val.trim();
    if(s.length===10)return isoDate(s);
    if(/(?:Z|[+-]\d{2}:\d{2})$/i.test(s)){
      var ms=Date.parse(s);
      if(!Number.isFinite(ms))return '';
      var bj=new Date(ms+8*3600000);
      return isoDate(bj.getUTCFullYear()+'-'+('0'+(bj.getUTCMonth()+1)).slice(-2)+'-'+('0'+bj.getUTCDate()).slice(-2));
    }
    var m=/^(\d{4}-\d{2}-\d{2})[T\s]/.exec(s);
    return m?isoDate(m[1]):'';
  }
  function normPid(val){
    if(typeof normalizePidKey==='function')return normalizePidKey(val);
    var m=/^P?([1-9]\d*)$/i.exec(String(val||'').trim());
    return m?('P'+m[1]):'';
  }
  function safeHttpUrl(val){
    if(typeof val!=='string')return '';
    var text=val.trim();
    if(!/^https?:\/\/[^\s<>\\\u0000-\u001f]+$/i.test(text))return '';
    try{
      var u=new URL(text);
      if(u.protocol!=='http:'&&u.protocol!=='https:')return '';
      if(u.username||u.password)return '';
      if(/\.(?:m?js|cjs)(?:[?#]|$)/i.test(u.pathname||''))return '';
      return u.href;
    }catch(_){
      return '';
    }
  }
  function getDData(){
    return (typeof DDATA!=='undefined'&&DDATA&&typeof DDATA==='object')?DDATA:null;
  }
  function checkFrozenPid(pid){
    var p=normPid(pid);
    if(!p||LOCAL_FROZEN_PIDS[p])return true;
    if(typeof isFrozenPid==='function'&&isFrozenPid(p))return true;
    var d=getDData();
    var f=d&&d._freshness&&d._freshness[p];
    if(f&&Array.isArray(f.degraded_reasons)&&f.degraded_reasons.indexOf('onboarding_not_approved')>=0)return true;
    var hs=d&&d._analytics&&d._analytics.health_summary&&d._analytics.health_summary.items;
    if(hs&&hs[p]&&hs[p].frozen===true)return true;
    return false;
  }

  // 严格资格判定：硬拒冻结/留值/未知/豁免/静态/待更新/源静默/超期/偏差/采集失败/未上板/未来时钟
  function isPidEligible(pid,options){
    var p=normPid(pid);
    if(!p||checkFrozenPid(p))return false;
    var d=getDData();
    if(!d||!isPlainObject(d._snapshot)||!isPlainObject(d._freshness))return false;
    var asOf=isoDate(d._snapshot.as_of);
    if(!asOf)return false;
    var f=d._freshness[p];
    if(!isPlainObject(f))return false;
    if(f.freshness_status!=='fresh'||f.onboard===false||f.frozen===true||f.not_onboard===true)return false;
    if(f.retained_previous!==false)return false;
    if(Array.isArray(f.retained_fields)&&f.retained_fields.length>0)return false;
    if(isPlainObject(f.retained_dates)&&Object.keys(f.retained_dates).length>0)return false;
    if(f.retained_futures===true||!!f.retained_from_build_id||f.value_suspect===true)return false;
    if(f.collect_status!=='success')return false;
    if(typeof f.overdue_days==='number'&&f.overdue_days!==0)return false;
    var vs=f.verification_status||'not_checked';
    var requirePass=!!(options&&options.requireVerifiedPass);
    if(requirePass){
      if(vs!=='pass')return false;
    }else{
      if(vs!=='pass'&&vs!=='not_checked')return false;
    }
    if(Array.isArray(f.degraded_reasons)&&f.degraded_reasons.length>0)return false;
    var pDate=f.period_date?clockDate(f.period_date):'';
    var pubDate=f.published_at?clockDate(f.published_at):'';
    var colDate=f.collected_at?clockDate(f.collected_at):'';
    if((f.period_date&&(!pDate||pDate>asOf))||(f.published_at&&(!pubDate||pubDate>asOf))||(f.collected_at&&(!colDate||colDate>asOf))){
      return false;
    }
    if(d._verify&&isPlainObject(d._verify[p])){
      var vState=d._verify[p].s;
      if(vState==='warn'||vState==='sus')return false;
    }
    var hsItems=d._analytics&&d._analytics.health_summary&&d._analytics.health_summary.items;
    if(isPlainObject(hsItems)&&isPlainObject(hsItems[p])){
      if(hsItems[p].onboard===false||hsItems[p].frozen===true||hsItems[p].retained===true||hsItems[p].status!=='fresh'){
        return false;
      }
    }
    if(typeof isAnalyticsEligible==='function'&&!isAnalyticsEligible(p,options))return false;
    return true;
  }

  function getValidRoot(){
    var d=getDData();
    if(!d||!isPlainObject(d._snapshot)||!isPlainObject(d._analytics))return null;
    var snap=d._snapshot;
    var asOf=isoDate(snap.as_of);
    var buildId=(typeof snap.build_id==='string'&&snap.build_id.trim())?snap.build_id.trim():'';
    if(!asOf||!buildId)return null;
    var a=d._analytics;
    if(a.version!==1)return null;
    if(a.generated_from_as_of!==snap.as_of||a.generated_from_as_of!==asOf)return null;
    if(a.source_build_id!==snap.build_id||a.source_build_id!==buildId)return null;
    if(!isPlainObject(a.metrics)||!isPlainObject(a.evidence_index))return null;
    return {ddata:d,snapshot:snap,analytics:a,asOf:asOf,buildId:buildId};
  }

  function isAvailable(){
    return !!getValidRoot();
  }

  function validateEvidenceRecord(ev,root){
    if(!isPlainObject(ev)||!root)return null;
    var pid=normPid(ev.pid);
    if(!pid||pid!==ev.pid||checkFrozenPid(pid))return null;
    if(!Array.isArray(ev.fields)||ev.fields.length===0)return null;
    var seenFields=Object.create(null);
    for(var i=0;i<ev.fields.length;i++){
      var col=ev.fields[i];
      if(typeof col!=='string'||!col.trim()||seenFields[col])return null;
      seenFields[col]=true;
    }
    var fromDay=isoDate(ev.from),toDay=isoDate(ev.to);
    if(!fromDay||!toDay||fromDay>toDay||toDay>root.asOf)return null;
    if(typeof ev.source_id!=='string'||!ev.source_id.trim())return null;
    if(ev.build_id!==root.buildId)return null;
    if(typeof ev.selector!=='string'||!ev.selector.trim())return null;
    var url=null;
    if(ev.source_url!==null&&ev.source_url!==undefined){
      url=safeHttpUrl(ev.source_url);
      if(!url)return null;
    }
    return {
      pid:pid,
      fields:ev.fields.slice(),
      from:fromDay,
      to:toDay,
      source_id:ev.source_id,
      build_id:ev.build_id,
      selector:ev.selector,
      source_url:url
    };
  }

  function getEvidence(ref){
    var root=getValidRoot();
    if(!root||typeof ref!=='string'||!ref.trim())return null;
    if(!hasOwn(root.analytics.evidence_index,ref))return null;
    return validateEvidenceRecord(root.analytics.evidence_index[ref],root);
  }

  // 严格证据校验：防 [].every() 空数组漏洞，要求非空、去重、逐条合法且完整覆盖全部 metric.pids
  function validateEvidenceRefs(metric){
    var root=getValidRoot();
    if(!root||!isPlainObject(metric))return false;
    var deps=metric.pids;
    var refs=metric.evidence_refs;
    if(!Array.isArray(deps)||deps.length===0)return false;
    if(!Array.isArray(refs)||refs.length===0)return false;
    if(new Set(refs).size!==refs.length)return false;
    var depMap=Object.create(null);
    for(var i=0;i<deps.length;i++){
      var p=deps[i];
      if(typeof p!=='string'||normPid(p)!==p||depMap[p]||checkFrozenPid(p))return false;
      depMap[p]=true;
    }
    var covered=Object.create(null);
    var idx=root.analytics.evidence_index;
    for(var j=0;j<refs.length;j++){
      var r=refs[j];
      if(typeof r!=='string'||!r.trim()||!hasOwn(idx,r))return false;
      var ev=validateEvidenceRecord(idx[r],root);
      if(!ev||!depMap[ev.pid])return false;
      covered[ev.pid]=true;
    }
    for(var k=0;k<deps.length;k++){
      if(!covered[deps[k]])return false;
    }
    return true;
  }

  function cloneComparePeriod(cp,asOf){
    if(cp===null)return null;
    if(!isPlainObject(cp))return undefined;
    var start=isoDate(cp.start),end=isoDate(cp.end);
    if(!start||!end||start>end||end>asOf)return undefined;
    if(typeof cp.kind!=='string'||!cp.kind.trim()||typeof cp.basis!=='string'||!cp.basis.trim())return undefined;
    return {kind:cp.kind,start:start,end:end,basis:cp.basis};
  }

  function validStringArray(arr){
    if(!Array.isArray(arr))return false;
    for(var i=0;i<arr.length;i++){
      if(typeof arr[i]!=='string')return false;
    }
    return true;
  }

  function getMetric(id){
    var root=getValidRoot();
    if(!root||typeof id!=='string'||!id.trim())return null;
    if(!hasOwn(root.analytics.metrics,id))return null;
    var m=root.analytics.metrics[id];
    if(!isPlainObject(m)||m.id!==id)return null;
    for(var i=0;i<REQUIRED_METRIC_KEYS.length;i++){
      if(!hasOwn(m,REQUIRED_METRIC_KEYS[i]))return null;
    }
    if(!Array.isArray(m.pids)||m.pids.length===0||new Set(m.pids).size!==m.pids.length)return null;
    for(var pIdx=0;pIdx<m.pids.length;pIdx++){
      var pid=m.pids[pIdx];
      if(typeof pid!=='string'||normPid(pid)!==pid||checkFrozenPid(pid))return null;
    }
    if(!Array.isArray(m.mids)||m.mids.length===0||new Set(m.mids).size!==m.mids.length)return null;
    for(var mIdx=0;mIdx<m.mids.length;mIdx++){
      if(typeof m.mids[mIdx]!=='string'||!/^M\d{3,}$/.test(m.mids[mIdx]))return null;
    }
    if(typeof m.label!=='string'||!m.label.trim())return null;
    if(typeof m.unit!=='string'||!m.unit.trim())return null;
    if(typeof m.formula_version!=='string'||!m.formula_version.trim())return null;
    if(typeof m.sample_n!=='number'||!Number.isInteger(m.sample_n)||m.sample_n<0)return null;
    if(!QUALITY_FLAGS[m.quality_flag])return null;
    if(typeof m.is_diagnostic_only!=='boolean')return null;
    var casePrefix=id.split('.')[0];
    if(m.is_diagnostic_only||m.quality_flag==='diagnostic'){
      if(!DIAGNOSTIC_CASES[casePrefix]||m.is_diagnostic_only!==true)return null;
    }else if(DIAGNOSTIC_CASES[casePrefix]){
      return null;
    }
    var asOfVal=null;
    if(m.as_of!==null){
      asOfVal=isoDate(m.as_of);
      if(!asOfVal||asOfVal>root.asOf)return null;
    }
    var cpVal=cloneComparePeriod(m.compare_period,root.asOf);
    if(cpVal===undefined)return null;
    if(!validStringArray(m.evidence_refs)||!validStringArray(m.limitations)||!validStringArray(m.data_gaps))return null;

    if(m.value!==null){
      if(typeof m.value!=='number'||!Number.isFinite(m.value))return null;
      if(!asOfVal)return null;
      if(!validateEvidenceRefs(m))return null;
      if(m.is_diagnostic_only){
        if(m.quality_flag!=='diagnostic')return null;
      }else{
        if(m.quality_flag!=='pass'&&m.quality_flag!=='not_checked')return null;
        var needPass=m.quality_flag==='pass';
        for(var dIdx=0;dIdx<m.pids.length;dIdx++){
          if(!isPidEligible(m.pids[dIdx],{requireVerifiedPass:needPass}))return null;
        }
      }
    }else{
      if(m.quality_flag!=='blocked'&&m.quality_flag!=='insufficient')return null;
    }

    return {
      id:m.id,
      pids:m.pids.slice(),
      mids:m.mids.slice(),
      label:m.label,
      value:m.value,
      unit:m.unit,
      as_of:asOfVal,
      compare_period:cpVal,
      formula_version:m.formula_version,
      sample_n:m.sample_n,
      quality_flag:m.quality_flag,
      is_diagnostic_only:m.is_diagnostic_only,
      evidence_refs:m.evidence_refs.slice(),
      limitations:m.limitations.slice(),
      data_gaps:m.data_gaps.slice()
    };
  }

  function getPercentile(pid){
    var root=getValidRoot();
    var p=normPid(pid);
    if(!root||!p||!isPidEligible(p))return null;
    var map=root.analytics.percentiles;
    if(!isPlainObject(map)||!isPlainObject(map[p]))return null;
    var slot=map[p];
    var wk=slot.window_kind;
    if(wk!=='observations'&&wk!=='calendar_months'&&wk!=='closes')return null;
    if(typeof slot.window!=='number'||!Number.isInteger(slot.window)||slot.window<=0)return null;
    var h=slot.h_id?getMetric(slot.h_id):null;
    var z=slot.z_id?getMetric(slot.z_id):null;
    if(!h||h.is_diagnostic_only||h.pids.length!==1||h.pids[0]!==p)return null;
    if(typeof h.value==='number'){
      if(h.value<0||h.value>100)return null;
      var validZ=(z&&typeof z.value==='number'&&!z.is_diagnostic_only)?z:null;
      return {
        pid:p,
        window:slot.window,
        window_kind:wk,
        h_id:slot.h_id,
        z_id:slot.z_id||null,
        h:h,
        z:validZ,
        z_raw:z,
        insufficient:false
      };
    }
    if(h.value===null&&h.quality_flag==='insufficient'){
      return {
        pid:p,
        window:slot.window,
        window_kind:wk,
        h_id:slot.h_id,
        z_id:slot.z_id||null,
        h:h,
        z:null,
        z_raw:z,
        insufficient:true
      };
    }
    return null;
  }

  function getBrandShares(pid){
    var root=getValidRoot();
    var p=normPid(pid||'P49');
    if(!root||!p||!isPidEligible(p))return [];
    var map=root.analytics.brand_shares;
    if(!isPlainObject(map)||!Array.isArray(map[p]))return [];
    var out=[];
    map[p].forEach(function(entry){
      if(!isPlainObject(entry))return;
      var pe=isoDate(entry.period_end);
      if(!pe||pe>root.asOf||!Array.isArray(entry.series)||!entry.series.length)return;
      var totalM=entry.total_id?getMetric(entry.total_id):null;
      var resM=entry.residual_id?getMetric(entry.residual_id):null;
      var rows=[],ok=true,validCount=0;
      entry.series.forEach(function(item){
        if(!isPlainObject(item)||typeof item.brand!=='string'||!item.brand.trim()){ok=false;return;}
        var shareM=item.share_id?getMetric(item.share_id):null;
        if(!shareM||shareM.is_diagnostic_only){ok=false;return;}
        var hasNum=typeof shareM.value==='number';
        if(!hasNum&&shareM.quality_flag!=='insufficient'){ok=false;return;}
        if(hasNum)validCount++;
        var qoqM=item.qoq_pp_id?getMetric(item.qoq_pp_id):null;
        var yoyM=item.yoy_pp_id?getMetric(item.yoy_pp_id):null;
        rows.push({
          brand:item.brand,
          share_id:item.share_id,
          qoq_pp_id:item.qoq_pp_id||null,
          yoy_pp_id:item.yoy_pp_id||null,
          share:hasNum?shareM:null,
          qoq_pp:(qoqM&&typeof qoqM.value==='number')?qoqM:null,
          yoy_pp:(yoyM&&typeof yoyM.value==='number')?yoyM:null
        });
      });
      if(!ok||!rows.length||!validCount)return;
      out.push({
        period_end:pe,
        total_id:entry.total_id||null,
        residual_id:entry.residual_id||null,
        total:(totalM&&typeof totalM.value==='number')?totalM:null,
        residual:(resM&&typeof resM.value==='number')?resM:null,
        series:rows
      });
    });
    out.sort(function(a,b){return a.period_end<b.period_end?-1:(a.period_end>b.period_end?1:0);});
    return out;
  }

  function getPeerMatrix(){
    var root=getValidRoot();
    if(!root||!Array.isArray(root.analytics.peer_matrix))return [];
    var allowedBasis={ytd:1,quarter:1,ttm:1,annual:1,segment:1};
    var out=[];
    root.analytics.peer_matrix.forEach(function(grp){
      if(!isPlainObject(grp)||!allowedBasis[grp.basis])return;
      var pe=isoDate(grp.period_end);
      if(!pe||pe>root.asOf||typeof grp.scope_id!=='string'||!Array.isArray(grp.rows))return;
      var rows=[],allComplete=grp.basis!=='segment'&&grp.rows.length===5&&grp.comparable===true;
      grp.rows.forEach(function(row){
        if(!isPlainObject(row)||typeof row.entity_id!=='string')return;
        var p=normPid(row.pid);
        if(!p||checkFrozenPid(p)||!isPlainObject(row.cells)){allComplete=false;return;}
        var pidOk=isPidEligible(p);
        if(!pidOk)allComplete=false;
        var cells=Object.create(null),metricsMap=Object.create(null),cellCount=0;
        Object.keys(row.cells).forEach(function(slot){
          var mid=row.cells[slot];
          if(typeof mid!=='string')return;
          var m=getMetric(mid);
          cells[slot]=mid;
          metricsMap[slot]=m;
          cellCount++;
          if(!m||m.value===null||m.is_diagnostic_only)allComplete=false;
        });
        if(cellCount===0)allComplete=false;
        rows.push({
          entity_id:row.entity_id,
          pid:p,
          eligible:pidOk,
          cells:cells,
          metrics:metricsMap
        });
      });
      if(rows.length!==5||new Set(rows.map(function(r){return r.entity_id;})).size!==5||
         new Set(rows.map(function(r){return r.pid;})).size!==5)allComplete=false;
      out.push({
        period_end:pe,
        basis:grp.basis,
        scope_id:grp.scope_id,
        comparable:allComplete,
        rows:rows
      });
    });
    return out;
  }

  function getFxCost(){
    var root=getValidRoot();
    if(!root||!isPlainObject(root.analytics.fx_cost))return null;
    var fx=root.analytics.fx_cost;
    var decIds=Array.isArray(fx.decomposition_ids)?fx.decomposition_ids:[];
    var volIds=Array.isArray(fx.volatility_ids)?fx.volatility_ids:[];
    var covIds=Array.isArray(fx.coverage_ids)?fx.coverage_ids:[];
    var dec=decIds.map(getMetric).filter(function(m){return !!m&&!m.is_diagnostic_only;});
    var vol=volIds.map(getMetric).filter(function(m){return !!m&&!m.is_diagnostic_only;});
    var cov=covIds.map(getMetric).filter(function(m){return !!m&&m.is_diagnostic_only===true;});
    if(!dec.length&&!vol.length&&!cov.length)return null;
    return {
      decomposition_ids:dec.map(function(m){return m.id;}),
      volatility_ids:vol.map(function(m){return m.id;}),
      coverage_ids:cov.map(function(m){return m.id;}),
      decomposition:dec,
      volatility:vol,
      coverage:cov
    };
  }

  function getTop30Strip(pid){
    var root=getValidRoot();
    var p=normPid(pid);
    if(!root||!p||!isPidEligible(p))return null;
    if(typeof TOPS==='undefined'||!TOPS||!isPlainObject(TOPS[p])||!isPlainObject(TOPS[p].sample_stats))return null;
    var strips=root.analytics.top30_strips;
    if(!isPlainObject(strips)||!isPlainObject(strips[p]))return null;
    var st=strips[p];
    var day=isoDate(st.date);
    if(!day||day>root.asOf||day!==TOPS[p].date)return null;
    if(!Array.isArray(st.points)||!st.points.length)return null;
    var seenRank=Object.create(null),seenAsin=Object.create(null),pts=[];
    for(var i=0;i<st.points.length;i++){
      var pt=st.points[i];
      if(!isPlainObject(pt))return null;
      var rk=pt.rank,asin=typeof pt.asin==='string'?pt.asin.trim().toUpperCase():'';
      if(typeof rk!=='number'||!Number.isInteger(rk)||rk<1||rk>30||seenRank[rk])return null;
      if(!/^[A-Z0-9]{10}$/.test(asin)||seenAsin[asin])return null;
      var pr=pt.price;
      if(pr!==null&&(typeof pr!=='number'||!Number.isFinite(pr)||pr<=0))return null;
      seenRank[rk]=true;seenAsin[asin]=true;
      pts.push({
        rank:rk,
        asin:asin,
        price:pr,
        brand:(typeof pt.brand==='string'&&pt.brand.trim())?pt.brand.trim():null
      });
    }
    pts.sort(function(a,b){return a.rank-b.rank;});
    var mids=Array.isArray(st.metric_ids)?st.metric_ids:[];
    var metrics=mids.map(getMetric).filter(function(m){return !!m&&typeof m.value==='number'&&!m.is_diagnostic_only;});
    return {
      pid:p,
      date:day,
      site:String(st.site||''),
      node:String(st.node||''),
      currency:String(st.currency||'USD'),
      points:pts,
      metrics:metrics
    };
  }

  function getCoverageAudit(){
    var root=getValidRoot();
    var out=Object.create(null);
    if(!root||!isPlainObject(root.analytics.coverage_audit))return out;
    Object.keys(root.analytics.coverage_audit).forEach(function(caseId){
      var ids=root.analytics.coverage_audit[caseId];
      if(!Array.isArray(ids))return;
      var list=ids.map(getMetric).filter(Boolean);
      if(list.length)out[caseId]=list;
    });
    return out;
  }

  function getEvents(pid,from,to){
    var root=getValidRoot();
    var p=normPid(pid);
    if(!root||!p||checkFrozenPid(p))return [];
    var events=root.analytics.events;
    var sources=isPlainObject(root.analytics.event_sources)?root.analytics.event_sources:{};
    if(!Array.isArray(events)||!events.length)return [];
    var fromDay=from?isoDate(String(from)):'';
    var toDay=to?isoDate(String(to)):'';
    var out=[];
    events.forEach(function(ev){
      if(!isPlainObject(ev)||hasOwn(ev,'local_path'))return;
      if(typeof ev.event_id!=='string'||!ev.event_id.trim())return;
      if(!EVENT_CATEGORIES[ev.category])return;
      if(!hasOwn(EVENT_STATUS_RANK,ev.verification_status))return;
      if(!Array.isArray(ev.target_pids)||ev.target_pids.indexOf(p)<0)return;
      for(var i=0;i<ev.target_pids.length;i++){
        if(checkFrozenPid(ev.target_pids[i]))return;
      }
      var start=isoDate(ev.date);
      var end=ev.end_date?isoDate(ev.end_date):start;
      if(!start||!end||start>end)return;
      var src=sources[ev.source_id];
      if(!isPlainObject(src)||typeof src.label!=='string'||!src.label.trim())return;
      var srcDay=isoDate(src.as_of);
      if(!srcDay)return;
      var labelShort=typeof ev.label_short==='string'?ev.label_short.trim():'';
      var summary=typeof ev.summary==='string'?ev.summary.trim():'';
      if(!labelShort||labelShort.length>12||!summary||summary.length>48)return;
      var url=null;
      if(ev.source_url!==null&&ev.source_url!==undefined){
        url=safeHttpUrl(ev.source_url);
        if(!url)return;
      }
      var isForecast=ev.verification_status==='planned_calendar'||start>root.asOf||srcDay>root.asOf;
      if(fromDay&&end<fromDay&&!isForecast)return;
      if(toDay&&start>toDay&&!isForecast)return;
      out.push({
        event_id:ev.event_id,
        date:start,
        end_date:ev.end_date?end:null,
        category:ev.category,
        label_short:labelShort,
        summary:summary,
        target_pids:ev.target_pids.slice(),
        source_id:ev.source_id,
        source_label:src.label,
        source_as_of:srcDay,
        source_url:url,
        verification_status:isForecast?'planned_calendar':ev.verification_status,
        is_forecast:isForecast,
        status_badge:isForecast?'预告/待核':(ev.verification_status==='verified_local'?'本地已核':'外部核查(02)')
      });
    });
    out.sort(function(a,b){
      if(a.is_forecast!==b.is_forecast)return a.is_forecast?1:-1;
      var ra=EVENT_STATUS_RANK[a.verification_status],rb=EVENT_STATUS_RANK[b.verification_status];
      if(ra!==rb)return ra-rb;
      if(a.date!==b.date)return a.date<b.date?-1:1;
      return a.event_id<b.event_id?-1:(a.event_id>b.event_id?1:0);
    });
    return out;
  }

  function getNewsThemes(){
    var root=getValidRoot();
    if(!root||!Array.isArray(root.analytics.news_themes))return [];
    var out=[],seen=Object.create(null);
    root.analytics.news_themes.forEach(function(th){
      if(!isPlainObject(th))return;
      var tid=typeof th.theme_id==='string'?th.theme_id.trim():'';
      var lbl=typeof th.label==='string'?th.label.trim():'';
      var mode=th.match_mode;
      if(!tid||seen[tid]||!lbl||(mode!=='all'&&mode!=='any_keyword_word_boundary'))return;
      if(!validStringArray(th.keywords_zh)||!validStringArray(th.keywords_en))return;
      seen[tid]=true;
      out.push({
        theme_id:tid,
        label:lbl,
        match_mode:mode,
        keywords_zh:th.keywords_zh.filter(function(s){return !!s.trim();}),
        keywords_en:th.keywords_en.filter(function(s){return !!s.trim();})
      });
    });
    return out;
  }

  function getHealthSummary(){
    var root=getValidRoot();
    if(!root||!isPlainObject(root.analytics.health_summary))return null;
    var hs=root.analytics.health_summary;
    if(typeof hs.registered!=='number'||!Number.isInteger(hs.registered)||hs.registered<0)return null;
    if(typeof hs.onboard!=='number'||!Number.isInteger(hs.onboard)||hs.onboard<0)return null;
    if(!isPlainObject(hs.by_status))return null;
    var sum=0,byStatus=Object.create(null);
    for(var i=0;i<HEALTH_STATUSES.length;i++){
      var st=HEALTH_STATUSES[i],cnt=hs.by_status[st];
      if(typeof cnt!=='number'||!Number.isInteger(cnt)||cnt<0)return null;
      byStatus[st]=cnt;
      sum+=cnt;
    }
    if(sum!==hs.registered)return null;
    var itemsClone=Object.create(null);
    if(isPlainObject(hs.items)){
      Object.keys(hs.items).forEach(function(k){
        var p=normPid(k),it=hs.items[k];
        if(!p||!isPlainObject(it))return;
        itemsClone[p]={
          onboard:!!it.onboard,
          frozen:!!it.frozen,
          retained:!!it.retained,
          status:HEALTH_STATUSES.indexOf(it.status)>=0?it.status:'unknown'
        };
      });
    }
    return {
      registered:hs.registered,
      onboard:hs.onboard,
      by_status:byStatus,
      retained:Number.isInteger(hs.retained)?hs.retained:0,
      unknown:Number.isInteger(hs.unknown)?hs.unknown:byStatus.unknown,
      frozen:Number.isInteger(hs.frozen)?hs.frozen:0,
      blocked_union:Number.isInteger(hs.blocked_union)?hs.blocked_union:0,
      items:itemsClone
    };
  }

  function getLens(pageId){
    var root=getValidRoot();
    var pid=typeof pageId==='string'?pageId.trim():'';
    if(!root||!pid||!isPlainObject(root.analytics.dept_lens)||!Array.isArray(root.analytics.dept_lens[pid]))return [];
    var out=[];
    root.analytics.dept_lens[pid].forEach(function(slot){
      if(!isPlainObject(slot))return;
      if(typeof slot.slot_id!=='string'||!slot.slot_id.trim())return;
      if(typeof slot.label!=='string'||!slot.label.trim())return;
      if(typeof slot.empty_text!=='string'||!slot.empty_text.trim())return;
      var target=(slot.target_mid===null||slot.target_mid===undefined)?null:(typeof slot.target_mid==='string'&&slot.target_mid.trim()?slot.target_mid.trim():null);
      var rawIds=Array.isArray(slot.metric_ids)?slot.metric_ids:[];
      var metrics=[];
      rawIds.forEach(function(mid){
        var m=getMetric(mid);
        if(!m||m.is_diagnostic_only||typeof m.value!=='number')return;
        metrics.push(m);
      });
      out.push({
        slot_id:slot.slot_id,
        label:slot.label,
        metric_ids:metrics.map(function(m){return m.id;}),
        metrics:metrics,
        target_mid:target,
        empty_text:slot.empty_text
      });
    });
    return out;
  }

  function getRoadmap(pageId){
    var root=getValidRoot();
    var pid=typeof pageId==='string'?pageId.trim():'';
    if(!root||!pid||!isPlainObject(root.analytics.roadmap)||!Array.isArray(root.analytics.roadmap[pid]))return [];
    var out=[];
    root.analytics.roadmap[pid].forEach(function(plan){
      if(!isPlainObject(plan))return;
      var mid=typeof plan.mid==='string'?plan.mid.trim():'';
      var modNo=typeof plan.module_number==='string'?plan.module_number.trim():'';
      var rPid=normPid(plan.reserved_pid);
      var grp=typeof plan.group==='string'?plan.group.trim():'';
      if(!mid||!/^M\d{3,}$/.test(modNo)||!rPid||checkFrozenPid(rPid))return;
      out.push({
        mid:mid,
        module_number:modNo,
        reserved_pid:rPid,
        group:grp||'规划预留'
      });
    });
    return out;
  }

  function getMovers(pageId){
    var root=getValidRoot();
    var pid=typeof pageId==='string'?pageId.trim():'';
    if(!root||!pid||!isPlainObject(root.analytics.movers)||!Array.isArray(root.analytics.movers[pid]))return [];
    var out=[],windowSig='';
    root.analytics.movers[pid].forEach(function(mid){
      var m=getMetric(mid);
      if(!m||typeof m.value!=='number'||!Number.isFinite(m.value))return;
      if(m.quality_flag!=='pass'||m.is_diagnostic_only)return;
      if(!m.compare_period||!validateEvidenceRefs(m))return;
      for(var i=0;i<m.pids.length;i++){
        if(!isPidEligible(m.pids[i],{requireVerifiedPass:true}))return;
      }
      var sig=m.compare_period.start+'|'+m.compare_period.end+'|'+m.compare_period.basis;
      if(!windowSig)windowSig=sig;
      else if(sig!==windowSig)return;
      out.push(m);
    });
    return out;
  }

  function getRules(targetId){
    var root=getValidRoot();
    if(!root||!Array.isArray(root.analytics.rules))return [];
    var want=targetId?String(targetId).trim():'';
    var out=[];
    root.analytics.rules.forEach(function(rule){
      if(!isPlainObject(rule)||rule.enabled===false)return;
      var tgt=typeof rule.target==='string'?rule.target.trim():'';
      if(!tgt||( /^P\d+$/i.test(tgt) && (!isPidEligible(tgt)) ))return;
      if(want&&tgt!==want)return;
      if(rule.kind!=='reference_line'&&rule.kind!=='context_note')return;
      if(typeof rule.threshold!=='number'||!Number.isFinite(rule.threshold))return;
      if(typeof rule.field!=='string'||!rule.field.trim())return;
      if(typeof rule.unit!=='string'||!rule.unit.trim())return;
      if(typeof rule.label!=='string'||!rule.label.trim())return;
      if(!Array.isArray(rule.evidence_refs)||rule.evidence_refs.length===0)return;
      for(var i=0;i<rule.evidence_refs.length;i++){
        if(!getEvidence(rule.evidence_refs[i]))return;
      }
      out.push({
        rule_id:String(rule.rule_id||''),
        revision:rule.revision||1,
        kind:rule.kind,
        target:tgt,
        field:rule.field,
        unit:rule.unit,
        op:String(rule.op||'reference'),
        threshold:rule.threshold,
        label:rule.label,
        evidence_refs:rule.evidence_refs.slice()
      });
    });
    return out;
  }

  window.DNSAnalytics=Object.freeze({
    isAvailable:isAvailable,
    isPidEligible:isPidEligible,
    getMetric:getMetric,
    getEvidence:getEvidence,
    validateEvidenceRefs:validateEvidenceRefs,
    getPercentile:getPercentile,
    getBrandShares:getBrandShares,
    getPeerMatrix:getPeerMatrix,
    getFxCost:getFxCost,
    getTop30Strip:getTop30Strip,
    getCoverageAudit:getCoverageAudit,
    getEvents:getEvents,
    getNewsThemes:getNewsThemes,
    getHealthSummary:getHealthSummary,
    getLens:getLens,
    getRoadmap:getRoadmap,
    getMovers:getMovers,
    getRules:getRules
  });
})();
