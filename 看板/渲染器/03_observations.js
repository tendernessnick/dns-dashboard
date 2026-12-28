/* 时间序列和一次性记录使用不同的读法。兼容未带 keyType 的历史快照。 */
(function(g){
  'use strict';
  const units={P21:'元/美元',P23:'离岸人民币/美元',P24:'元/欧元',P25:'元/英镑'};
  const fields={P5:'中国 CPI 同比',P6:'中国 PPI 同比',P21:'美元兑人民币中间价',P22:'美元指数 DXY',
    P23:'美元兑离岸人民币',P24:'欧元兑人民币',P25:'英镑兑人民币',P56:'Qi2 认证数'};
  const isSnapshot=(pid,data=DDATA)=>data._meta?.[pid]?.keyType==='快照'||
    /序号|排名|名次|编号|^id$|索引/i.test(data[pid]?.cols?.[0]||'');
  function unit(pid){
    const name=DDATA[pid]?.cols?.[0]||'';
    return units[pid]||BIND[pid]?.[0]||(/%$/.test(name)?'%':'');
  }
  function field(pid){
    const d=DDATA[pid],name=d?.cols?.[0];
    if(!name)return '';
    return fields[pid]||(d.cols.length>1?name.replace(/_/g,' ').replace(/均价USD$/,' 均价'):'');
  }
  function status(pid){
    const f=DDATA._freshness?.[pid]||{},info=typeof classifyFreshness==='function'?classifyFreshness(pid):null;
    const issues=[];
    if(f.freshness_status==='stale')issues.push('已超期');
    if(f.collect_status==='failed')issues.push('采集异常');
    if(f.retained_previous)issues.push('保留旧值');
    if(info?.isDegraded&&!issues.length)issues.push(info.shortLabel||'待核对');
    const blocked=issues.length>0||!!f.retained_previous;
    const label=issues.join('，')||({pending:'待下次发布',static:'静态维护',exempt:'暂停更新'})[f.freshness_status]||
      (f.verification_status==='not_checked'?'未双源核验':f.verification_status==='pass'?'已核验':info?.shortLabel||'见来源');
    return {label,blocked};
  }
  function comparable(pid){
    const d=DDATA[pid];
    if(!d?.rows?.length||isSnapshot(pid)||status(pid).blocked||!g.DNSAnalytics?.isPidEligible(pid))return false;
    const rows=d.rows.filter(r=>Number.isFinite(r[1]));
    return rows.length>=2&&rows.every((r,i)=>i===0||r[0]>rows[i-1][0]);
  }
  function snapshot(pid,data=DDATA){
    if(!isSnapshot(pid,data))return null;
    const pack=typeof TOPS==='object'?TOPS[pid]:null;
    const rec=data._records?.[pid]||{},s=pack?.sample_stats,day=pack?.date||rec.date||data[pid]?.rows?.at(-1)?.[0];
    const source=rec.source||data[pid]?.src||'来源见原始记录';
    if(s&&Number.isFinite(s.median_price)&&s.priced_count>0){
      const currency=s.currency==='USD'?'美元':s.currency||'';
      return {day,source,kind:'榜单快照',text:s.priced_count+' 款有价商品，中位价 '+s.median_price.toFixed(2)+' '+currency+'。这是同一天的榜单，名次不表示销量或涨跌。'};
    }
    const ordinal=/序号|编号/.test(data[pid]?.cols?.[0]||'');
    return {day,source,kind:ordinal?'公告快照':'资料快照',text:ordinal?
      '最近收录的公告来自'+source+'。序号只用于查找原件，不能据此计算涨跌。':'本项为单次记录，不能计算时间趋势。'};
  }
  g.DNSReadings=Object.freeze({isSnapshot,unit,field,status,comparable,snapshot});
})(window);

