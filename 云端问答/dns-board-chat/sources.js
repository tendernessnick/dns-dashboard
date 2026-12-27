'use strict';
// 出站地址、查询字段均来自固定目录。搜索方不会收到问题、看板摘要、会话或任何密钥。
const stocks=[
  [/安克|anker|300866/i,'300866','安克创新','gfbj0839473'],
  [/绿联|ugreen|301606/i,'301606','绿联科技','9900055793'],
  [/奥海|002993/,'002993','奥海科技','9900038941'],
  [/佳禾|300793/,'300793','佳禾智能','9900037230'],
  [/海能|300787/,'300787','海能实业','9900030659']
];
const categories=[
  [/扩展坞|拓展坞|扩充坞|dock/i,'docking-stations','docking station','扩展坞'],
  [/集线器|hub/i,'hubs-and-docks','usb hub','集线器'],
  [/充电宝|移动电源|power\s*bank/i,'power-banks','power bank','移动电源'],
  [/充电器|充电头|墙充|charger|氮化镓/i,'chargers','charger','充电器'],
  [/数据线|充电线|线缆|cable/i,'cables','usb c cable','数据线']
];
const ecbURL='https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
const szURL='https://www.szse.cn/api/disc/announcement/annList';
const cnURL='https://www.cninfo.com.cn/new/hisAnnouncement/query';
const feedURL='https://www.prnewswire.com/rss/consumer-technology-latest-news/consumer-technology-latest-news-list.rss';
const text=(v,n=110)=>String(v||'').replace(/<!\[CDATA\[|\]\]>/g,' ').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&#39;|&apos;/g,"'").replace(/&quot;/g,'"').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const day=t=>new Date(t.getTime()+28800000).toISOString().slice(0,10);
const memo=new Map();
async function read(fetchImpl,address,options,signal,max=310000,until=null){
  const r=await fetchImpl(address,{...options,signal,redirect:'error',credentials:'omit'});
  if(!r.ok||!r.body)throw Error('source');
  const reader=r.body.getReader(),decoder=new TextDecoder();
  let n=0,s='';
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      n+=value.length;
      if(n>max)throw Error('size');
      s+=decoder.decode(value,{stream:true});
      if(until&&until(s))break;
    }
    return s+decoder.decode();
  }finally{await reader.cancel().catch(()=>{})}
}
async function companyNews(co,q,env){
  const [,code,company,org]=co,end=day(env.now),start=day(new Date(env.now.getTime()-100*86400000));
  const topic=[/回购/,/募集|募投/,/季度报告|季报/,/股东会|股东大会/,/可转债|可转换/,/减持/,/业绩预告/,/半年度报告|半年报/,/年度报告|年报/,/分红|权益分派/].find(t=>t.test(q));
  let items=[];
  const add=(title,dt,url,src)=>{
    const t=text(title);
    if(!t||!dt||!/^\d{4}-\d\d-\d\d$/.test(dt)||dt>end||dt<start||(topic&&!topic.test(t)))return;
    items.push({title:t.includes(company)?t:company+' · '+t,ref:src+' · '+code+' · '+dt,
      fact:'公告标题为“'+t+'”。仅核对发布主体、标题和日期，条款及金额请查原文。',url});
  };
  try{
    const raw=await read(env.fetchImpl,szURL,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},
      body:JSON.stringify({seDate:[start,end],stock:[code],pageSize:30,pageNum:1,channelCode:['listedNotice_disc']})},env.signal);
    for(const a of JSON.parse(raw).data||[]){
      if(!Array.isArray(a.secCode)||!a.secCode.includes(code)||!/^\/disc\/disk\d+\/finalpage\/\d{4}-\d\d-\d\d\/[a-z0-9-]+\.pdf$/i.test(a.attachPath))continue;
      add(a.title,String(a.publishTime).slice(0,10),'https://disc.static.szse.cn/download'+a.attachPath,'深交所');
    }
  }catch{}
  if(!items.length&&!env.signal.aborted){
    const body=new URLSearchParams({pageNum:'1',pageSize:'30',column:'szse',tabName:'fulltext',plate:'',stock:code+','+org,searchkey:'',secid:'',category:'',trade:'',seDate:start+'~'+end,sortName:'time',sortType:'desc',isHLtitle:'false'});
    const raw=await read(env.fetchImpl,cnURL,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Referer':'https://www.cninfo.com.cn/new/fulltextSearch'},body:body.toString()},env.signal);
    for(const a of JSON.parse(raw).announcements||[]){
      if(a.secCode!==code||!/^finalpage\/\d{4}-\d\d-\d\d\/\d+\.pdf$/i.test(a.adjunctUrl))continue;
      add(a.announcementTitle,a.adjunctUrl.split('/')[1],'https://static.cninfo.com.cn/'+a.adjunctUrl,'巨潮资讯');
    }
  }
  return items.sort((a,b)=>b.ref.slice(-10).localeCompare(a.ref.slice(-10))).slice(0,4);
}
async function currency(q,env){
  const currencies=[[/美元|美金|USD/i,'USD'],[/人民币|CNY|RMB/i,'CNY'],[/欧元|EUR/i,'EUR'],[/英镑|GBP/i,'GBP'],[/日元|JPY/i,'JPY'],[/港币|港元|HKD/i,'HKD'],[/加元|CAD/i,'CAD'],[/澳元|AUD/i,'AUD']];
  const named=currencies.map(([r,k])=>[q.search(r),k]).filter(([i])=>i>=0).sort((a,b)=>a[0]-b[0]).map(a=>a[1]);
  if(!named.length&&/(?:韩元|台币|新币|瑞郎|越南|泰铢|卢布|离岸)/.test(q))return [];
  const from=named[0]||'USD',to=named[1]||(from==='CNY'?'USD':'CNY');
  let date,rate,source='欧洲央行',url=ecbURL;
  try{
    const xml=await read(env.fetchImpl,ecbURL,{},env.signal,55000);
    date=xml.match(/\btime=['"](\d{4}-\d\d-\d\d)['"]/)?.[1];
    const values={EUR:1};
    for(const r of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g))values[r[1]]=Number(r[2]);
    rate=values[to]/values[from];
    if(!date||!Number.isFinite(rate)||rate<=0)throw Error();
  }catch{
    url='https://api.frankfurter.dev/v2/providers/ecb/rate/'+from+'/'+to;
    const v=JSON.parse(await read(env.fetchImpl,url,{},env.signal,2000));
    if(v.base!==from||v.quote!==to)return [];
    date=v.date;rate=Number(v.rate);source='欧洲央行 · Frankfurter 转引';
  }
  if(!/^\d{4}-\d\d-\d\d$/.test(date)||date>day(env.now)||!Number.isFinite(rate)||rate<=0)return [];
  return [{title:from+' 兑 '+to+' 参考汇率',ref:source+' · '+date,
    fact:'1 '+from+' 约合 '+Number(rate.toFixed(6))+' '+to+'。按欧洲央行同日欧元参考汇率折算，非中国外汇交易中心中间价，也非实时成交价。',url}];
}
async function products(brand,cat,env){
  const [,slug,term,label]=cat;
  if(brand==='UGREEN'){
    const url='https://www.ugreen.com/search/suggest.json?q='+encodeURIComponent(term)+'&resources[type]=product&resources[limit]=5';
    const payload=JSON.parse(await read(env.fetchImpl,url,{},env.signal,110000));
    return (payload.resources?.results?.products||[]).filter(x=>/^[a-z0-9-]{3,150}$/i.test(x.handle)&&x.title&&/ugreen/i.test(x.vendor+' '+x.title))
      .slice(0,4).map(x=>({title:text(x.title),ref:'UGREEN 美国官网 · '+label+' · 查询于 '+day(env.now),fact:text(x.title,190)+'。仅为官网产品检索结果，不代表上新时间、销量或销量排名。',url:'https://www.ugreen.com/products/'+x.handle}));
  }
  const url='https://www.anker.com/collections/'+slug;
  const html=await read(env.fetchImpl,url,{},env.signal,6500000,s=>{const i=s.indexOf('"ItemList"');return i>=0&&s.indexOf('</script>',i)>0});
  const items=[];
  for(const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
    let rows;try{rows=JSON.parse(m[1])}catch{continue}
    for(const list of [].concat(rows)){
      if(list?.['@type']!=='ItemList')continue;
      for(const row of list.itemListElement||[]){
        const p=row.item;
        if(!p?.name||p['@type']!=='Product'||!/^https:\/\/www\.anker\.com\/products\/[a-z0-9-]+\/?$/i.test(p.url))continue;
        items.push({title:text(p.name),ref:'Anker 美国官网 · '+label+' · 查询于 '+day(env.now),
          fact:text(p.name,190)+'。官网产品标题中的规格为品牌标称，收录顺序不代表销量或新品排名。',url:p.url});
      }
    }
  }
  return items.slice(0,4);
}
async function headlines(env){
  const xml=await read(env.fetchImpl,feedURL,{},env.signal,230000);
  const items=[];
  for(const group of xml.matchAll(/<item>([\s\S]{1,18000}?)<\/item>/g)){
    const title=text(group[1].match(/<title>([\s\S]*?)<\/title>/)?.[1]),url=text(group[1].match(/<link>([^<]+)<\/link>/)?.[1],500);
    const date=new Date(group[1].match(/<pubDate>([^<]+)<\/pubDate>/)?.[1]);
    if(!title||!Number.isFinite(date.getTime())||date.getTime()>env.now.getTime()+60000||!/^https:\/\/www\.prnewswire\.com\/news-releases\/[a-z0-9-]+\.html$/i.test(url))continue;
    items.push({title,ref:'美通社 · 消费科技 · '+day(date),fact:'企业发布的新闻稿标题为“'+title+'”。仅作选题线索，未经独立验证。',url});
  }
  return items.slice(0,4);
}
async function searchPublic(question,{fetchImpl=globalThis.fetch,signal,now=new Date()}={}){
  const q=String(question).normalize('NFKC').slice(0,460);
  const deadline=AbortSignal.timeout(7200);
  const env={fetchImpl,now,signal:signal?AbortSignal.any([deadline,signal]):deadline};
  const jobs=[],cos=stocks.filter(([r])=>r.test(q)).slice(0,2),cat=categories.find(([r])=>r.test(q));
  const add=(key,fn)=>jobs.push({key,fn});
  if(/(?:汇率|兑人民币|央行外汇|美元兑|欧元兑|中间价|FX\b|USD\s*\/\s*CNY)/i.test(q)){
    add('',()=>currency(q,env));
  }else if(cos.length&&/公告|披露|回购|减持|年报|董事会|股东|季报|募投|分红|财报|业绩|募集|可转债|定期报告|投资者关系/.test(q)){
    for(const co of cos)add('',()=>companyNews(co,q,env));
  }else if(cat&&(!/销量|月销|卖了|销售额|市占|净销|排名|成交额/.test(q)||/官网|规格|型号|产品页|参数|在售/.test(q))){
    const names=cos.filter(c=>['300866','301606'].includes(c[1])).map(c=>c[1]==='300866'?'Anker':'UGREEN');
    if(!names.length&&!cos.length&&/对比两家|两家官网|安克和绿联|两个品牌/.test(q))names.push('Anker','UGREEN');
    for(const name of names)add(name+cat[1],()=>products(name,cat,env));
  }else if(!cos.length&&/消费(?:电子|科技).*(?:动态|新闻|快讯)|美通社|消费科技新闻/.test(q)){
    add('prnews',()=>headlines(env));
  }
  if(!jobs.length)return {items:[],note:'当前联网范围可查五家公司公告、欧洲央行汇率、Anker 和 UGREEN 官网规格及消费科技快讯。公开网页无法补齐店铺实销。'};
  const out=await Promise.all(jobs.map(async j=>{
    const cacheable=j.key&&fetchImpl===globalThis.fetch,cached=cacheable&&memo.get(j.key);
    if(cached&&Date.now()-cached.time<600000)return cached.items;
    try{
      const items=await j.fn();
      if(cacheable&&items.length)memo.set(j.key,{time:Date.now(),items});
      return items;
    }catch{return []}
  }));
  const items=out.flatMap(a=>a.slice(0,out.length>1?2:4)).slice(0,4);
  const note=!items.length?'所查的公开来源暂未返回匹配记录，无法据此判断没有相关动态。':
    out.some(a=>!a.length)?'部分来源未返回可核对的记录，仅列出已取得的原文。':'';
  return {items,note};
}
module.exports={searchPublic};
