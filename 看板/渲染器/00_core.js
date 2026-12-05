// 00_core.js —— 核心层：根节点/数据契约/格式化/取数/快照时钟与降级分类（渲染器的公共依赖）
// 契约：ACCENT/DDATA 由 data.js 先行加载；本文件只定义变量与纯函数，无DOM副作用
// P0：保留 DDATA._snapshot 与 DDATA._freshness 不删除，供治理/骨架/详情统一消费
var root=document.getElementById('dns-dash');
if(!root)throw new Error('root missing');
var BIND=DDATA._bind||{};delete DDATA._bind;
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
  data_stale:'数据超SLA',
  collection_stale:'采集超SLA',
  source_silent:'来源静默',
  clock_unknown:'日期依据缺失',
  collection_clock_unknown:'采集时间缺失',
  no_payload:'暂无载荷'
};
function formatDegradedReasons(reasons){
  if(!Array.isArray(reasons)||!reasons.length)return '';
  return reasons.map(function(code){return DEGRADED_REASON_TEXT[code]||String(code)}).join('、');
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
  var reasonText=formatDegradedReasons(f.degraded_reasons);
  var retainedNote=f.retained_previous?('已保留上期旧值'+(f.retained_from_build_id?'（'+f.retained_from_build_id+'）':'')):'';
  var detail=[reasonText,retainedNote,clocks.join(' · ')].filter(Boolean).join('；');
  if(fs==='static'){
    return{level:'neutral',tone:'c-static',shortLabel:'静态维护',appendixLabel:'静态说明 · 待人工核查',appendixCls:'static-review',isDegraded:false,kind:'static',clocksText:clocks.join(' · '),reasonText:reasonText,tooltip:'静态维护 · '+clocks.join(' · '),raw:f};
  }
  if(fs==='exempt'){
    return{level:'neutral',tone:null,shortLabel:'豁免',appendixLabel:'',appendixCls:'',isDegraded:false,kind:'exempt',clocksText:clocks.join(' · '),reasonText:reasonText,tooltip:detail,raw:f};
  }
  if(fs==='pending'){
    return{level:'neutral',tone:'c-static',shortLabel:'待更新',appendixLabel:'待接入',appendixCls:'ovd ovd-muted',isDegraded:false,kind:'pending',clocksText:clocks.join(' · '),reasonText:reasonText,tooltip:detail,raw:f};
  }
  if(cs==='failed'){
    return{level:'err',tone:'c-warn c-err',shortLabel:'旧值·采集异常',appendixLabel:'采集失败·保留旧值'+(ovd?'（超'+ovd+'天）':''),appendixCls:'ovd ovd-err',isDegraded:true,kind:'failed',clocksText:clocks.join(' · '),reasonText:reasonText||'采集失败',tooltip:'采集异常，保留上期旧值；'+detail,raw:f};
  }
  if(vs==='deviation'){
    return{level:'err',tone:'c-warn c-err',shortLabel:'旧值·双源偏差',appendixLabel:'双源偏差·保留旧值'+(ovd?'（超'+ovd+'天）':''),appendixCls:'ovd ovd-err',isDegraded:true,kind:'deviation',clocksText:clocks.join(' · '),reasonText:reasonText||'双源偏差',tooltip:'双源对照偏差，保留上期旧值；'+detail,raw:f};
  }
  if(vs==='fetch_failed'||vs==='pending_alignment'||vs==='expired'){
    return{level:'err',tone:'c-warn c-err',shortLabel:'旧值·核验异常',appendixLabel:(vs==='expired'?'核验过期':'核验异常')+(ovd?'·超'+ovd+'天':''),appendixCls:'ovd ovd-err',isDegraded:true,kind:'deviation',clocksText:clocks.join(' · '),reasonText:reasonText||'核验异常',tooltip:'核验未在有效期内通过，保留上期旧值；'+detail,raw:f};
  }
  if(fs==='stale'){
    var lbl=ovd>0?('旧值·超期'+ovd+'天'):'旧值·已超期';
    return{level:'warn',tone:'c-warn',shortLabel:lbl,appendixLabel:ovd>0?('逾期'+ovd+'天·旧值'):'已超期·旧值',appendixCls:'ovd',isDegraded:true,kind:'stale',clocksText:clocks.join(' · '),reasonText:reasonText||'数据超期',tooltip:'超过数据更新SLA，保留上期旧值；'+detail,raw:f};
  }
  if(fs==='source_silent'){
    return{level:'warn',tone:'c-warn',shortLabel:'源静默',appendixLabel:'源静默',appendixCls:'ovd',isDegraded:true,kind:'silent',clocksText:clocks.join(' · '),reasonText:reasonText||'源静默',tooltip:'本轮未检测到新增条目；'+detail,raw:f};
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
