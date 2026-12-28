// 00_core.js —— 核心层：根节点/数据契约/格式化/取数/快照时钟与降级分类（渲染器的公共依赖）
// 契约：ACCENT/DDATA 由 data.js 先行加载；本文件只定义变量与纯函数，无DOM副作用
// P0：保留 DDATA._snapshot 与 DDATA._freshness 不删除，供治理/骨架/详情统一消费
var root=document.getElementById('dns-dash');
if(!root)throw new Error('root missing');
var BIND=DDATA._bind||{};delete DDATA._bind;
// 报价在首屏、指标卡、趋势图和查数中保留同一精度，不改动观测值。
[['P26',2],['P36',3]].forEach(function(pair){
  var key=pair[0];if(BIND[key])BIND[key]=[BIND[key][0],pair[1]];
});
// 显示窗口：每词条默认截取最近N点（WIN），工具栏「周期」选择器可临时覆盖
var WIN=DDATA._win||{};delete DDATA._win;
var PSEL=null;
// 资讯/公告feed：由 DDATA._news（data.js）渲染进 data-news 锚点
var NEWS=DDATA._news||{};delete DDATA._news;
// 数据治理元数据与 P0 统一快照/三时钟契约（严禁 delete _snapshot/_freshness）
var META=DDATA._meta||{}, PEND=DDATA._pending||{}, ASOF=DDATA._asof||'';
var SNAPSHOT=(DDATA._snapshot&&typeof DDATA._snapshot==='object')?DDATA._snapshot:null;
var FRESHNESS=(DDATA._freshness&&typeof DDATA._freshness==='object')?DDATA._freshness:null;
function parseIsoDate(value){
  var m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(value||'').trim());
  return m?(m[1]+'-'+m[2]+'-'+m[3]):'';
}
// P0：快照评估基准日（as_of → generated_at → data_as_of/ASOF → 兜底本机时钟）
function getSnapshotDate(){
  var ref=(SNAPSHOT&&(parseIsoDate(SNAPSHOT.as_of)||parseIsoDate(SNAPSHOT.generated_at)||parseIsoDate(SNAPSHOT.data_as_of)))||parseIsoDate(ASOF);
  if(ref)return ref;
  var t=new Date();
  return t.getFullYear()+'-'+('0'+(t.getMonth()+1)).slice(-2)+'-'+('0'+t.getDate()).slice(-2);
}
function wind(pid,rows){
  if(PSEL==='all')return rows;
  if(PSEL&&PSEL.months){
    var ref=getSnapshotDate().split('-').map(Number);
    var t=new Date(ref[0],ref[1]-1,ref[2]);
    t.setMonth(t.getMonth()-PSEL.months);
    var cs=t.getFullYear()+'-'+('0'+(t.getMonth()+1)).slice(-2)+'-01';
    var f=rows.filter(function(r){return r[0]>=cs});
    if(f.length>=2)return f;
  }
  var n=WIN[pid];
  return (n&&rows.length>n)?rows.slice(-n):rows;
}
function escH(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;')
  .replace(/>/g,'&gt;').replace(/"/g,'&quot;')}
// 数值格式化：显式传入小数位时（即便 |v|>=1000）也严格保留精度，避免如 P37 SCFI 被截断取整
function fmtN(v,d){
  if(typeof v!=='number'||!Number.isFinite(v))return '—';
  var dec=(d===undefined||d===null)?(Math.abs(v)>=1000?0:2):Math.max(0,Math.min(6,Number(d)));
  if(!Number.isFinite(dec))dec=Math.abs(v)>=1000?0:2;
  return Math.abs(v)>=1000
    ?v.toLocaleString('en-US',{minimumFractionDigits:dec,maximumFractionDigits:dec})
    :v.toFixed(dec);
}
function fmtT(v){var a=Math.abs(v);if(a>=1000)return Math.round(v).toLocaleString('en-US');
  if(a>=100)return String(Math.round(v));if(a>=10)return String(Math.round(v*10)/10);
  return String(Math.round(v*100)/100)}
// 三态变动辅助：四舍五入后为 0 时返回中性 flat，避免误标红涨
function deltaState(diff,dec){
  if(typeof diff!=='number'||!Number.isFinite(diff))return null;
  var places=(dec===undefined||dec===null)?2:Math.max(0,Math.min(6,Number(dec)));
  var factor=Math.pow(10,places);
  var rounded=Math.round(diff*factor)/factor;
  if(rounded===0)rounded=0;
  var dir=rounded>0?'up':(rounded<0?'down':'flat');
  return{
    value:rounded,
    dir:dir,
    arrow:dir==='up'?'▲':(dir==='down'?'▼':'—'),
    sign:dir==='up'?'+':(dir==='down'?'-':''),
    absText:Math.abs(rounded).toFixed(places),
    signedText:(dir==='up'?'+':(dir==='down'?'-':''))+Math.abs(rounded).toFixed(places)
  };
}
// P0 统一新鲜度与降级态解释器（供 50_governance / 看板骨架 / 80_details 共享，无第二套阈值）
var DEGRADED_REASON_TEXT={
  collection_failed:'采集失败',
  verification_deviation:'双源偏差',
  verification_fetch_failed:'核验取数失败',
  verification_pending_alignment:'核验待对齐',
  verification_expired:'核验记录超7天过期',
  value_suspect:'数值存疑',
  data_stale:'数据超SLA',
  collection_stale:'采集超SLA',
  source_silent:'来源静默',
  retained_previous:'保留上期旧值',
  future_period_date:'所属期为未来日期',
  period_after_collection:'待核记录的期末日晚于采集日，重建不能代替收盘核验',
  future_published_at:'发布日为未来日期',
  future_collected_at:'采集时间为未来日期',
  invalid_period_date:'所属期格式异常',
  invalid_published_at:'发布日格式异常',
  invalid_collected_at:'采集时间格式异常',
  clock_unknown:'日期依据缺失',
  collection_clock_unknown:'采集时间缺失',
  publication_clock_unknown:'发布日缺失',
  aggregate_collection_unattributed:'合并采集未单列归属',
  waiting_source_publication:'等待源站发布',
  no_payload:'暂无载荷',
  not_onboard:'暂未上板',
  onboarding_not_approved:'尚未获批上板'
};
// 仅表示信息缺失或未上板的说明性原因码（不单独触发降级，仍遵循各状态主规则）
var NON_DEGRADED_REASONS={
  clock_unknown:1,collection_clock_unknown:1,publication_clock_unknown:1,
  aggregate_collection_unattributed:1,waiting_source_publication:1,
  no_payload:1,not_onboard:1,onboarding_not_approved:1
};
function uniqueReasonCodes(reasons){
  if(!Array.isArray(reasons)||!reasons.length)return [];
  var seen=Object.create(null),out=[];
  reasons.forEach(function(code){
    var key=String(code||'').trim();
    if(!key||seen[key])return;
    seen[key]=true;
    out.push(key);
  });
  return out;
}
function formatDegradedReasons(reasons){
  var codes=uniqueReasonCodes(reasons);
  if(!codes.length)return '';
  return codes.map(function(code){return DEGRADED_REASON_TEXT[code]||code}).join('、');
}
function classifyFreshness(pid){
  var map=(typeof DDATA!=='undefined'&&DDATA&&DDATA._freshness)?DDATA._freshness:FRESHNESS;
  var f=map&&map[pid];
  if(!f||typeof f!=='object')return null;
  var fs=f.freshness_status||'unknown';
  var cs=f.collect_status||'unknown';
  var vs=f.verification_status||'not_checked';
  var ovd=(typeof f.overdue_days==='number'&&Number.isFinite(f.overdue_days)&&f.overdue_days>0)?Math.round(f.overdue_days):0;
  var clocks=[
    '所属期：'+(f.period_date||'—'),
    '发布日：'+(f.published_at||'—'),
    '采集日：'+(f.collected_at?String(f.collected_at).slice(0,16).replace('T',' '):'—')
  ];
  if(typeof f.sla_days==='number'&&Number.isFinite(f.sla_days))clocks.push('SLA：'+f.sla_days+'天');
  var codes=uniqueReasonCodes(f.degraded_reasons);
  var hasSuspect=codes.indexOf('value_suspect')>=0;
  var substantive=codes.filter(function(code){return !NON_DEGRADED_REASONS[code]});
  var retained=!!f.retained_previous;
  var scoped=retained && Array.isArray(f.retained_fields) && f.retained_fields.length>0;
  var reasonText=formatDegradedReasons(codes);
  var retainedNote=retained?('已保留上期旧值'+(f.retained_from_build_id?'（'+f.retained_from_build_id+'）':'')):'';
  var detail=[reasonText,retainedNote,clocks.join(' · ')].filter(Boolean).join('；');
  if(fs==='static'){
    return{level:'neutral',tone:'c-static',shortLabel:'静态维护',appendixLabel:'静态说明 · 待人工核查',appendixCls:'static-review',isDegraded:false,kind:'static',clocksText:clocks.join(' · '),reasonText:reasonText,tooltip:'静态维护 · '+clocks.join(' · '),raw:f};
  }
  if(fs==='exempt'){
    return{level:'neutral',tone:null,shortLabel:'豁免',appendixLabel:'',appendixCls:'',isDegraded:false,kind:'exempt',clocksText:clocks.join(' · '),reasonText:reasonText,tooltip:detail,raw:f};
  }
  if(fs==='pending'){
    if(codes.indexOf('waiting_source_publication')>=0&&cs!=='failed'){
      return{level:'neutral',tone:'c-static',shortLabel:'待源站发布',appendixLabel:'待源站发布',appendixCls:'ovd ovd-muted',isDegraded:false,kind:'pending',clocksText:clocks.join(' · '),reasonText:reasonText,tooltip:detail,raw:f};
    }
    return{level:'neutral',tone:'c-static',shortLabel:'待更新',appendixLabel:'待接入',appendixCls:'ovd ovd-muted',isDegraded:false,kind:'pending',clocksText:clocks.join(' · '),reasonText:reasonText,tooltip:detail,raw:f};
  }
  if(cs==='failed'){
    return{level:'err',tone:'c-warn c-err',shortLabel:'旧值·采集异常',appendixLabel:'采集失败·保留旧值'+(ovd?'（超'+ovd+'天）':''),appendixCls:'ovd ovd-err',isDegraded:true,kind:'failed',clocksText:clocks.join(' · '),reasonText:reasonText||'采集失败',tooltip:'采集异常，保留上期旧值；'+detail,raw:f};
  }
  if(scoped){
    var notes=f.retained_futures?['期货核验未通过，保留上期旧值']:[];
    Object.keys(f.retained_dates||{}).forEach(function(col){
      var days=f.retained_dates[col];
      notes.push((col==='数值'?'现货':'期货')+' '+days.join('、')+' 存疑，沿用上期记录，缺值留空');
    });
    var explanation=notes.join('。')||'部分字段保留上期旧值';
    var short=vs==='deviation'?'期货旧值·双源偏差':f.retained_futures?'期货旧值·核验异常':'部分旧值·数值存疑';
    return {level:'err',tone:'c-warn c-err',shortLabel:short,
      appendixLabel:explanation,appendixCls:'ovd ovd-err',isDegraded:true,kind:'deviation',
      clocksText:clocks.join(' · '),reasonText:reasonText,tooltip:explanation+'。'+detail,raw:f};
  }
  if(vs==='deviation'){
    return{level:'err',tone:'c-warn c-err',shortLabel:'旧值·双源偏差',appendixLabel:'双源偏差·保留旧值'+(ovd?'（超'+ovd+'天）':''),appendixCls:'ovd ovd-err',isDegraded:true,kind:'deviation',clocksText:clocks.join(' · '),reasonText:reasonText||'双源偏差',tooltip:'双源对照偏差，保留上期旧值；'+detail,raw:f};
  }
  if(vs==='fetch_failed'||vs==='pending_alignment'||vs==='expired'){
    return{level:'err',tone:'c-warn c-err',shortLabel:'旧值·核验异常',appendixLabel:(vs==='expired'?'核验过期':'核验异常')+(ovd?'·超'+ovd+'天':''),appendixCls:'ovd ovd-err',isDegraded:true,kind:'deviation',clocksText:clocks.join(' · '),reasonText:reasonText||'核验异常',tooltip:'核验未在有效期内通过，保留上期旧值；'+detail,raw:f};
  }
  if(fs==='stale'){
    var lbl=ovd>0?('旧值·超期'+ovd+'天'+(hasSuspect?'·存疑':'')):(hasSuspect?'旧值·超期/存疑':'旧值·已超期');
    return{level:'warn',tone:'c-warn',shortLabel:lbl,appendixLabel:ovd>0?('逾期'+ovd+'天·旧值'):'已超期·旧值',appendixCls:'ovd',isDegraded:true,kind:'stale',clocksText:clocks.join(' · '),reasonText:reasonText||'数据超期',tooltip:'超过数据更新SLA，保留上期旧值；'+detail,raw:f};
  }
  if(fs==='source_silent'){
    return{level:'warn',tone:'c-warn',shortLabel:'源静默',appendixLabel:'源静默',appendixCls:'ovd',isDegraded:true,kind:'silent',clocksText:clocks.join(' · '),reasonText:reasonText||'源静默',tooltip:'本轮未检测到新增条目；'+detail,raw:f};
  }
  // P2-1：保持原始 freshness_status/三时钟不变；若存在数值存疑、其它实质降级原因或已触发保留旧值，绝不回落为绿态
  if(hasSuspect){
    return{level:'warn',tone:'c-warn',shortLabel:retained?'旧值·数值存疑':'数值存疑',appendixLabel:retained?'数值存疑·保留旧值':'数值存疑',appendixCls:'ovd',isDegraded:true,kind:'suspect',clocksText:clocks.join(' · '),reasonText:reasonText||'数值存疑',tooltip:(retained?'本轮数值存疑，保留上期旧值；':'本轮数值存疑，待人工核验；')+detail,raw:f};
  }
  if(substantive.length||retained){
    return{level:'warn',tone:'c-warn',shortLabel:retained?'保留旧值':'状态降级',appendixLabel:retained?'降级·保留旧值':'状态降级',appendixCls:'ovd',isDegraded:true,kind:'retained',clocksText:clocks.join(' · '),reasonText:reasonText||'保留上期旧值',tooltip:(retained?'触发降级保护，保留上期旧值；':'存在降级原因，暂不标绿；')+detail,raw:f};
  }
  if(fs==='unknown'){
    return{level:'unknown',tone:'c-static',shortLabel:'状态待核',appendixLabel:'日期依据不足',appendixCls:'ovd ovd-muted',isDegraded:false,kind:'unknown',clocksText:clocks.join(' · '),reasonText:reasonText||'时间依据不足',tooltip:'时间依据不足，暂不标绿；'+detail,raw:f};
  }
  return{level:'fresh',tone:'c-ok',shortLabel:'已接入',appendixLabel:'',appendixCls:'',isDegraded:false,kind:'fresh',clocksText:clocks.join(' · '),reasonText:'',tooltip:'数据新鲜 · '+clocks.join(' · '),raw:f};
}
function getSeries(pid,col){col=col||1;var d=DDATA[pid];if(!d||!d.rows||!d.rows.length)return null;
  var rows=d.rows.filter(function(r){return r[col]!==null&&r[col]!==undefined});
  rows=wind(pid,rows);
  return rows.length?{rows:rows,col:col,src:d.src}:null;}
// 累计财报/预测等不可直接以前一观测差值解释为涨跌，卡配置可显式关闭。
function canCompare(el){return !el.closest('[data-change="none"]');}

// ===== Wave 1 · FIX-FE 严格资格门禁、分列留值判定与折叠容器自动展开 =====
var FROZEN_PID_MAP={
  P275:1,P276:1,P277:1,P278:1,P279:1,P280:1,P281:1,P282:1,P283:1,P284:1,P285:1
};
function normalizePidKey(value){
  var m=/^P?([1-9]\d*)$/i.exec(String(value||'').trim());
  return m?('P'+m[1]):'';
}
function isFrozenPid(pid){
  var p=normalizePidKey(pid);
  if(!p)return true;
  if(FROZEN_PID_MAP[p])return true;
  var map=(typeof DDATA!=='undefined'&&DDATA&&DDATA._freshness)?DDATA._freshness:FRESHNESS;
  var f=map&&map[p];
  if(f&&Array.isArray(f.degraded_reasons)&&f.degraded_reasons.indexOf('onboarding_not_approved')>=0)return true;
  if(typeof PROV!=='undefined'&&Array.isArray(PROV)){
    for(var i=0;i<PROV.length;i++){
      if('P'+PROV[i].id===p&&PROV[i].status==='暂停采集')return true;
    }
  }
  return false;
}
function parseClockBeijing(val){
  if(typeof val!=='string')return '';
  var s=val.trim();
  if(s.length===10)return parseIsoDate(s);
  if(/(?:Z|[+-]\d{2}:\d{2})$/i.test(s)){
    var ms=Date.parse(s);
    if(!Number.isFinite(ms))return '';
    var bj=new Date(ms+8*3600000);
    return bj.getUTCFullYear()+'-'+('0'+(bj.getUTCMonth()+1)).slice(-2)+'-'+('0'+bj.getUTCDate()).slice(-2);
  }
  return parseIsoDate(s);
}
// 严格资格判定（FIX-FE）：仅 !isDegraded 不够，必须同时硬拒冻结/未知/豁免/静态/待接入/源静默/留值/超期/偏差/失败/存疑
function isAnalyticsEligible(pid,options){
  var p=normalizePidKey(pid);
  if(!p||isFrozenPid(p))return false;
  var snap=(typeof DDATA!=='undefined'&&DDATA&&DDATA._snapshot&&typeof DDATA._snapshot==='object')?DDATA._snapshot:SNAPSHOT;
  var map=(typeof DDATA!=='undefined'&&DDATA&&DDATA._freshness&&typeof DDATA._freshness==='object')?DDATA._freshness:FRESHNESS;
  if(!snap||!map)return false;
  var asOf=parseIsoDate(snap.as_of);
  if(!asOf)return false;
  var f=map[p];
  if(!f||typeof f!=='object')return false;
  if(f.freshness_status!=='fresh'||f.onboard===false||f.frozen===true||f.not_onboard===true)return false;
  var health=DDATA._analytics&&DDATA._analytics.health_summary;
  var item=health&&health.items&&health.items[p];
  if(item&&(item.onboard!==true||item.frozen||item.retained||item.status!=='fresh'))return false;
  if(f.retained_previous!==false)return false;
  if(Array.isArray(f.retained_fields)&&f.retained_fields.length>0)return false;
  if(f.retained_dates&&typeof f.retained_dates==='object'&&Object.keys(f.retained_dates).length>0)return false;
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
  var pDate=f.period_date?parseClockBeijing(f.period_date):'';
  var pubDate=f.published_at?parseClockBeijing(f.published_at):'';
  var colDate=f.collected_at?parseClockBeijing(f.collected_at):'';
  if((f.period_date&&(!pDate||pDate>asOf))||(f.published_at&&(!pubDate||pubDate>asOf))||(f.collected_at&&(!colDate||colDate>asOf)))return false;
  if(typeof DDATA!=='undefined'&&DDATA&&DDATA._verify&&DDATA._verify[p]){
    var v=DDATA._verify[p].s;
    if(v==='warn'||v==='sus')return false;
  }
  return true;
}
// 按 data-chart + data-col 精确识别当前曲线是否为留值/超期/部分留值（绝不把有效现货写成旧期货）
function inspectSeriesRetention(pid,colIndex,rows){
  var p=normalizePidKey(pid);
  var out={endpointRetained:false,endpointStale:false,badgeText:'',noteText:'',pointIndices:[],colName:'',lastDate:''};
  if(!p||typeof DDATA==='undefined'||!DDATA)return out;
  var map=DDATA._freshness||FRESHNESS;
  var f=map&&map[p];
  var d=DDATA[p];
  var ci=Number(colIndex)||1;
  var cols=(d&&Array.isArray(d.cols))?d.cols:[];
  var offset=(d&&Array.isArray(d.rows)&&d.rows[0]&&cols.length===d.rows[0].length)?0:1;
  var colName=String(cols[ci-offset]||'');
  out.colName=colName;
  var seriesRows=Array.isArray(rows)?rows:[];
  var lastDate=seriesRows.length?String(seriesRows[seriesRows.length-1][0]||''):'';
  out.lastDate=lastDate;
  if(!f||typeof f!=='object')return out;
  var retained=!!f.retained_previous;
  var rFields=Array.isArray(f.retained_fields)?f.retained_fields:[];
  var rDates=(f.retained_dates&&typeof f.retained_dates==='object')?f.retained_dates:{};
  var scoped=retained&&rFields.length>0;
  if(scoped){
    var inFields=(colName&&rFields.indexOf(colName)>=0)||(!!f.retained_futures&&/期货/.test(colName));
    var colDates=(colName&&Array.isArray(rDates[colName]))?rDates[colName]:null;
    if(colDates&&colDates.length){
      seriesRows.forEach(function(r,idx){
        if(colDates.indexOf(String(r[0]||''))>=0)out.pointIndices.push(idx);
      });
    }
    if(inFields){
      if(colDates&&colDates.length){
        if(colDates.indexOf(lastDate)>=0||f.freshness_status==='stale'){
          out.endpointRetained=true;
          out.badgeText='留';
          out.noteText='留值点 '+(lastDate||'旧期');
        }else if(out.pointIndices.length){
          out.noteText='含留值日 '+colDates.join('、');
        }
      }else{
        out.endpointRetained=true;
        out.badgeText='留';
        out.noteText=(/期货/.test(colName)?'期货留值 ':'保留旧值 ')+(lastDate||'');
      }
    }else if(f.freshness_status==='stale'){
      out.endpointStale=true;
      out.badgeText='旧';
      out.noteText='超期 '+(lastDate||'');
    }
  }else if(retained){
    out.endpointRetained=true;
    out.badgeText='留';
    out.noteText='保留旧值 '+(lastDate||'');
  }else if(f.freshness_status==='stale'){
    out.endpointStale=true;
    out.badgeText='旧';
    out.noteText='超期 '+(lastDate||'');
  }
  return out;
}
// 定位目标卡片前统一展开隐藏公司面板、紧凑路线图说明与人力暂停折叠带
function revealTargetCard(card){
  if(!card||!card.isConnected)return false;
  var scopeRoot=document.getElementById('dns-dash')||document;
  var panel=card.closest('[data-copanel]');
  if(panel&&panel.hidden){
    var mod=panel.closest('.mod')||scopeRoot;
    var co=panel.getAttribute('data-copanel');
    var tabs=mod.querySelectorAll('[data-cotab]');
    for(var i=0;i<tabs.length;i++){
      if(tabs[i].getAttribute('data-cotab')===co){tabs[i].click();break;}
    }
  }
  if(card.classList&&card.classList.contains('planned-card')){
    card.classList.add('is-plan-open');
    var pt=card.querySelector('.plan-toggle-btn');
    if(pt){pt.setAttribute('aria-expanded','true');pt.textContent='收起说明';}
    var pd=card.querySelector('details.plan-details');
    if(pd)pd.open=true;
  }
  var limited=card.closest('details.dept-restricted');
  if(limited)limited.open=true;
  var hrBand=card.closest('.hr-paused-band');
  if(hrBand&&hrBand.classList.contains('is-collapsed')){
    hrBand.classList.remove('is-collapsed');
    hrBand.classList.add('is-expanded');
    var ht=hrBand.querySelector('.hr-paused-toggle');
    if(ht){ht.setAttribute('aria-expanded','true');ht.textContent='收起逐家说明 ▴';}
  }
  return !panel||!panel.hidden;
}
window.DNSRevealCard=revealTargetCard;
// 打印纸面模式检测（双保险①）：兼容 beforeprint/afterprint 标志与 matchMedia('print')，不改写屏幕 data-theme。
if(typeof window!=='undefined'&&typeof window.__dnsPrintPaper!=='boolean'){
  window.__dnsPrintPaper=false;
}
function isPrintPaperMode(){
  if(typeof window!=='undefined'&&window.__dnsPrintPaper===true)return true;
  try{
    if(typeof window!=='undefined'&&window.matchMedia&&window.matchMedia('print').matches)return true;
  }catch(e){}
  return false;
}
function isDarkVisualMode(el){
  if(isPrintPaperMode())return false;
  var target=el||(typeof root!=='undefined'&&root)||document.getElementById('dns-dash');
  return !!(target&&target.getAttribute&&target.getAttribute('data-theme')==='dark');
}
window.DNSIsPrintPaper=isPrintPaperMode;
window.DNSIsDarkVisual=isDarkVisualMode;
