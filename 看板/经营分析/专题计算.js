/* 专题的纯计算层。只接受已通过构建校验的本地资料，不读 DOM、网络或浏览器存储。 */
(function (g) {
  'use strict';
  const byName=(a,b)=>String(a).localeCompare(String(b),'zh-CN');
  const norm=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
  const valid=n=>Number.isFinite(n)&&n>0;
  const own=k=>['novoo','wie'].includes(norm(k));
  const countBy=(items,label)=>{
    const counts=new Map();
    for(const item of items){const k=label(item);if(k)counts.set(k,(counts.get(k)||0)+1)}
    return [...counts].sort((a,b)=>b[1]-a[1]||byName(a[0],b[0]));
  };
  const groupLabels=Object.freeze({
    '多屏输出':['屏幕数量与带宽、发热的取舍','同时连接两台显示器，记录系统、刷新率与休眠唤醒结果。'],
    '高速接口':['接口密度与传输稳定性','连接移动硬盘和显示器，同时传输大文件，观察掉速和温升。'],
    '有线网络':['网口空间与机身厚度','比较插拔空间、侧边线缆干涉和连续传输稳定性。'],
    '卡槽':['卡槽可达性与壳体强度','分别插入两种存储卡，检查盲插方向、取卡空间和误触。'],
    '氮化镓':['体积与持续散热','固定环境温度，比较相近功率样机的满载温升与持续输出。'],
    '多口':['端口间距与功率分配','同时接入宽插头和两台设备，观察互相遮挡和重新分配时的断充。'],
    '高功率标示':['标称功率与连续使用','分别核对单口和多口功率，在持续负载下记录降功率时点。'],
    '自带线':['收纳便利性与耐久性','核对线长、连接器收纳方式和弯折后的连接稳定性。'],
    '磁吸':['定位力度与带壳使用','对比不同厚度保护壳的对位偏移、滑脱和充电温升。'],
    '容量标示 ≥ 20,000 mAh':['续航与携带负担','在相同放电条件下比较可用能量、机身重量和握持舒适度。'],
    '降噪':['隔音效果与佩戴压力','在可重复的噪声场景比较耳压、通透模式与通话表现。'],
    '开放或夹耳':['开放听感与佩戴稳定性','对比不同耳形的夹持压力、运动滑移和近距离漏音。'],
    '防水或防汗':['密封与日常维护','核对防护声明适用部位与检测报告，检查汗液接触后的清洁难度。'],
    '可充电':['续航与补能便利性','比较充电触点、线材兼容性和低电量提醒。'],
    '卡片形态':['厚度与抗弯能力','装入常用卡包，检查局部凸起、弯折和提示音遮挡。'],
    '双生态':['跨系统兼容与配对流程','分开测试两套系统的配对、解绑和切换，记录是否支持同时使用。'],
    '编织外被':['耐磨与柔韧性','按同线长对比收纳半径、回弹、接头应力和磨损。'],
    '高速标示':['速率与线长、兼容性的关系','固定接口和设备，对比同线长样品的持续传输与发热。']
  });
  function recent(r,z){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(r[7]||'')||r[7]==='1970-01-01')return false;
    const days=(Date.parse(z.date)-Date.parse(r[7]))/86400000;
    return days>=0&&days<180;
  }
  function prices(z,brand='',kind='changed'){
    const base=z.rows.filter(r=>!own(r[2]));
    const brands=[...new Map(base.map(r=>[norm(r[2]),r[2]])).entries()].sort((a,b)=>byName(a[1],b[1]));
    const candidates=brand?base.filter(r=>norm(r[2])===norm(brand)):base;
    const comparable=candidates.filter(r=>z.previous&&z.previous<z.date&&r[9]&&valid(r[9][2])&&valid(r[6]));
    const fresh=candidates.filter(r=>recent(r,z));
    const up=comparable.filter(r=>r[6]>r[9][2]).length;
    const down=comparable.filter(r=>r[6]<r[9][2]).length;
    const rows=kind==='new'?fresh:comparable.filter(r=>kind==='all'||(kind==='up'?r[6]>r[9][2]:kind==='down'?r[6]<r[9][2]:r[6]!==r[9][2]));
    rows.sort((a,b)=>(kind==='new'?b[7].localeCompare(a[7]):0)||b[4]-a[4]||byName(a[0],b[0]));
    return {brands,rows,up,down,same:comparable.length-up-down,paired:comparable.length,
      total:candidates.length,recent:fresh.length,knownDates:candidates.filter(r=>r[7]&&r[7]!=='1970-01-01'&&r[7]<=z.date).length};
  }
  function bands(z){
    // 非美站只有站内相对指数。未提供美元中位价不影响已经核对过的分档。
    if(!z?.bands?.length||!valid(z.base)||z.priceN<20||z.priceN/z.base<.8||!valid(z.priceVolume))return [];
    return z.bands.map(b=>({...b,gap:100*(b.units/z.priceVolume-b.n/z.priceN)}));
  }
  function design(z){
    return (z?.signals||[]).map(s=>({...s,trade:groupLabels[s.label]||['宣传表述与实际使用差异','保留原始标题，对比同类样机的声明与实测结果。']}));
  }
  function jobs(data){
    const cols=Object.fromEntries(data.recordFields.map((f,i)=>[f,i]));
    const fields=['company','title','function','scope','city','exp','edu','lo','hi','months','hlo','hhi'];
    if(fields.some(f=>!Number.isInteger(cols[f])))throw Error('招聘字段不完整');
    return data.records.map(row=>{
      const code=f=>row[cols[f]], read=f=>data.dicts[f][code(f)];
      const lo=code('lo'),hi=code('hi');
      return {company:read('company'),title:read('title'),role:read('function'),city:read('city'),
        scope:code('scope'),exp:read('exp'),edu:read('edu'),months:code('months'),lo,hi,
        hourly:valid(code('hlo'))&&valid(code('hhi')),mid:valid(lo)&&valid(hi)&&hi>=lo?(lo+hi)/2:null,
        terms:[...new Set((data.titleTerms[code('title')]||[]).map(i=>data.dicts.keywords[i]).filter(Boolean))]};
    });
  }
  function quantile(sorted,p){
    if(!sorted.length)return null;
    const i=(sorted.length-1)*p,lo=Math.floor(i);
    return sorted[lo]+(sorted[Math.ceil(i)]-sorted[lo])*(i-lo);
  }
  function jobProfile(rows,filter={}){
    const chosen=rows.filter(r=>['company','role','city'].every(k=>!filter[k]||filter[k]===r[k]));
    const monthly=chosen.filter(r=>r.mid!==null),mids=monthly.map(r=>r.mid).sort((a,b)=>a-b);
    const terms=countBy(chosen.flatMap(r=>r.terms),t=>t);
    const condition=countBy(monthly,r=>r.exp+' · '+r.edu);
    return {chosen,monthly,terms,condition,hourly:chosen.filter(r=>r.hourly).length,
      marked:monthly.filter(r=>valid(r.months)).length,official:chosen.filter(r=>r.scope===1).length,
      inferred:chosen.filter(r=>r.scope===2).length,cross:chosen.filter(r=>r.scope===3).length,
      pay:mids.length<10?null:[.25,.5,.75].map(p=>quantile(mids,p))};
  }
  function staffReports(reports){
    // 只取同一年报口径；不同公司使用各自原有分类，半年报不补人数。
    const annual=reports.filter(r=>r.staff&&/^\d{4}年报$/.test(r.term));
    const term=annual.map(r=>r.term).sort().at(-1);
    return annual.filter(r=>r.term===term);
  }
  function announcements(feeds,name,cutoff){
    const key=name==='安克创新'?'安克公告':name+'公告',seen=new Set();
    return (feeds[key]||[]).filter(row=>{
      if(!/^\d{4}-\d{2}-\d{2}$/.test(row.iso)||row.iso>cutoff||!/^https:\/\/(?:static\.cninfo\.com\.cn|disc\.static\.szse\.cn)\//i.test(row.url))return false;
      if(!/聘任|任免|换届|辞职|离任|董事会秘书变更|人事调整|员工持股|股权激励|人员变更|补选|增补|人才激励|选举/.test(row.title)||seen.has(row.url))return false;
      seen.add(row.url);return true;
    }).sort((a,b)=>b.iso.localeCompare(a.iso));
  }
  const api=Object.freeze({prices,bands,design,jobs,jobProfile,staffReports,announcements,recent,norm});
  if(typeof module==='object'&&module.exports)module.exports=api;
  else g.DNSLocalFacts=api;
})(typeof window!=='undefined'?window:globalThis);
