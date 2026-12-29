// 只读已核验的公开研究资料。通过 tools/数据治理.py 运营表 调用，不接触任何身份数据。
import fs from 'node:fs/promises';
import path from 'node:path';
import {FileBlob,Workbook,SpreadsheetFile} from '@oai/artifact-tool';
import assert from 'node:assert/strict';
const [input,dir,preview,rosterFile]=process.argv.slice(2);
if(!input||!dir||!preview)throw Error('需提供研究快照、输出目录和预览目录');
const z=JSON.parse(await fs.readFile(input,'utf8'));
if(!rosterFile)throw Error('请通过数据治理工具导出，以便与复查名单使用同一套规则。');
const roster=JSON.parse(await fs.readFile(rosterFile,'utf8'));
await fs.mkdir(dir,{recursive:true});await fs.mkdir(preview,{recursive:true});
const book=Workbook.create({defaultFont:'Helvetica Neue'}),zones={};
const labels=['选品摘要','七站概览','价格段','品牌选品','同档参照','美国月度','目录与核查','单款复核','品牌月销'];
const [sum,market,price,brands,peers,time,src,review,history]=labels.map(n=>book.worksheets.add(n));
const ink='#182F43',teal='#006F66',red='#9E2234',gray='#4D6577',pale='#ECF2F5',light='#F5F9FA',amber='#FFF0D4',hair='#CBD9E1';
const cn='#,##0',money='#,##0.00',percent='0.0%',change='+0.0%;[Red]-0.0%;0.0%',date='yyyy-mm-dd';
const f=(n=10,color=ink,bold=false)=>({name:'Helvetica Neue',size:n,color,bold});
const col=i=>String.fromCharCode(65+i);
const frac=v=>Number.isFinite(v)?v/100:null;
const safe=s=>typeof s==='string'&&/^[\s\uFEFF]*[=+\-@＝＋－＠]/.test(s)?"'"+s:s;
const day=v=>v?new Date(v+'T00:00:00Z'):null;
const field=(s,a,value)=>{s.getRange(a).values=[[safe(value)]]};
const formula=(s,a,v)=>{s.getRange(a).formulas=[[v]]};
const right=(s,range,fmt)=>{const r=s.getRange(range);r.format.horizontalAlignment='right';if(fmt)r.setNumberFormat(fmt)};
const header=(s,row,items)=>{
 const x=s.getRangeByIndexes(row-1,1,1,items.length);x.values=[items];
 x.format.fill=ink;x.format.font=f(10,'#FFFFFF',true);x.format.verticalAlignment='center';x.format.horizontalAlignment='center';x.format.wrapText=true;x.format.rowHeight=32;
 x.format.borders={insideVertical:{style:'thin',color:'#FFFFFF'}};
};
const setup=(s,title,widths,n)=>{
 const end=col(widths.length);s.showGridLines=false;
 const rng=s.getRange('A1:'+end+n);rng.format.font=f();rng.format.rowHeight=20;rng.format.verticalAlignment='center';
 s.getRange('A1:A'+n).format.columnWidth=2;
 widths.forEach((w,i)=>{s.getRangeByIndexes(0,i+1,n,1).format.columnWidth=w});
 s.getRange('B2:'+end+'2').format.borders={bottom:{style:'thin',color:hair}};
 field(s,'B2',title);s.getRange('B2').format.font=f(14,ink,true);s.getRange('B2').format.rowHeight=29;
 field(s,'B3',s.name);s.getRange('B3').format.font=f(10,teal,true);
 s.getRange('B4').format.rowHeight=6;s.getRange('A1').format.rowHeight=8;
};
function section(s,n,title,end){
 field(s,'A'+n,'x');s.getRange('A'+n).format.font=f(10,'#B3C2CB');
 const heading=s.getRange('B'+n+':'+end+n);heading.format.fill=pale;heading.format.borders={preset:'outside',style:'thin',color:hair};heading.format.rowHeight=23;
 field(s,'B'+n,title);s.getRange('B'+n).format.font=f(10,ink,true);s.getRange('B'+(n+1)).format.rowHeight=6;
}
function note(s,n,text){field(s,'B'+n,text);const r=s.getRange('B'+n);r.format.font={...f(10,gray),italic:true};r.format.rowHeight=19}
function records(s,id,title,widths,headers,rows,scope,formats,wrap=[],ht=21){
 assert.ok(rows.length&&headers.length===widths.length);const cols=widths.length,last=rows.length+6,end=col(cols);
 setup(s,title,widths,last);note(s,5,scope);header(s,6,headers);
 const rect=s.getRangeByIndexes(6,1,rows.length,cols);rect.values=rows.map(r=>{assert.equal(r.length,cols);return r.map(safe)});
 const table=s.tables.add('B6:'+end+last,true,id);table.showFilterButton=true;table.style='TableStyleLight1';
 rect.format.font=f();rect.format.rowHeight=ht;rect.format.verticalAlignment='center';rect.format.horizontalAlignment='left';
 header(s,6,headers);
 for(const [c,fmt] of Object.entries(formats))right(s,c+'7:'+c+last,fmt);
 for(const c of wrap)s.getRange(c+'7:'+c+last).format.wrapText=true;
 s.freezePanes.freezeRows(6);s.freezePanes.freezeColumns(3);
 zones[s.name]=['B6:'+end+Math.min(10,last),last,cols];
 return last;
}
const observations=z.observations,US=observations.filter(r=>r.site==='US');
const group=r=>z.groups[r.group],country=r=>z.sites[r.site][0],ccy=r=>z.sites[r.site][1];
const denom=r=>[country(r),group(r),ccy(r)];
const band=b=>!b?'覆盖不足':b.hi===null?b.lo+' 及以上':b.lo===0?'低于 '+b.hi:b.lo+' 至 '+b.hi;
const status={same:'同类自有',transfer:'跨类规模',market:'市场中段',thin:'自有仅一款',insufficient:'证据不足'};
const names=r=>r.brands.slice(0,3).map(b=>b.label).join(' / ');
const marketRows=observations.map(r=>[...denom(r),r.raw,r.n,r.units,r.priceN,r.pricedUnits,r.prices?.[1],r.prices?.[2],r.prices?.[3],frac(r.cr3),band(r.bands[r.main]),r.priceOk?'可核对':'覆盖不足',names(r),country(r)+group(r),r.brands[0]?.label||'未识别',r.weightedAsp??null,frac(r.qualityScorecard?.purityFocusPctUnits),r.qualityScorecard?.parentHeldAudit?.groups??0]);
const lastMarket=records(market,'Sites','七站的当期市场样本',[12,15,10,12,12,16,11,16,12,12,12,14,17,15,40,24,26,13,15,14],['市场','品类','原币','原始行','有效款','预估月销量\n件','有价款','有价销量\n件','价格 P25','中位价','价格 P75','前三品牌\n销量占比','销量最高价段','可用性','按样本销量排前三的品牌','市场与品类','首位品牌','量权均价','聚焦形态\n销量纯度','同父多ASIN\n隔离组数'],marketRows,'Sorftime 于 '+z.asOf+' 返回的各节点畅销榜。价格为整套刊登包装的原币价。不同站点的样本分开阅读。',{E:cn,F:cn,G:cn,H:cn,I:cn,J:money,K:money,L:money,M:percent,S:money,T:percent,U:cn},['P','R'],32);
market.getRange('N7:O'+lastMarket).format.horizontalAlignment='center';
market.getRange('O7:O'+lastMarket).conditionalFormats.addCustom('=$O7="覆盖不足"',{fill:amber,font:{bold:true,color:'#864407'}});
const priceRows=[];
for(const r of observations)for(const b of r.bands)priceRows.push([...denom(r),band(b),b.n,b.units,r.pricedUnits,null,...(b.range||Array(5).fill(null)),b.topAsin||'',b.qualified&&r.priceOk?'可比较':'仅核对']);
const lastPrice=records(price,'PriceBands','各价段的单款销量分布',[12,15,10,15,12,15,15,13,12,12,14,12,12,18,14],['市场','品类','原币','价格段','有价款','本段销量\n件','有价总量\n件','本段占比','单款最低','单款 P25','单款中位','单款 P75','单款最高','走量 ASIN','使用边界'],priceRows,'价格含下界、不含上界。销量为预估月销件数。分位数按商品计算，价格段占比以同站同类有价样本为分母。',{F:cn,G:cn,H:cn,I:percent,J:cn,K:money,L:money,M:money,N:cn});
price.getRange('I7:I'+lastPrice).formulas=priceRows.map((_,i)=>['=IF(OR(COUNT(G'+(7+i)+':H'+(7+i)+')<2,H'+(7+i)+'<=0),"n.a.",G'+(7+i)+'/H'+(7+i)+')']);
price.getRange('O7:P'+lastPrice).format.horizontalAlignment='center';
price.getRange('P7:P'+lastPrice).conditionalFormats.addCustom('=$P7="仅核对"',{fill:amber,font:{color:'#864407'}});
const brandRows=[],peerRows=[],treeRows=[];
for(const r of observations){
 for(const [pool,dayKey,list]of [['当期榜单',z.asOf,r.brands],['检索补充',r.peer.refDate,r.extras]]){
  for(const b of list){
   const t=b.products[0];
   brandRows.push([...denom(r),pool,day(dayKey),b.label,b.n,b.units,frac(b.share),t.asin,t.price,t.units,null,z.labels[t.leaf],t.tags.join(' / ')||'见原题',t.title.slice(0,76),t.evidence]);
  }
 }
 for(const b of r.peer.rows){
  const t=b.products[0],check=t.check;
  peerRows.push([...denom(r),status[r.peer.basis],r.peer.pool,day(r.peer.asOf),b.label,b.score,b.weight,b.n,b.units,b.price,t.asin,t.units,t.tags.join(' / ')||z.labels[t.leaf],
    check?.fba===true?'FBA':check?.fba===false?'未标记 FBA':'未复核',check?.price??null,t.evidence]);
 }
 for(const n of r.nodes)treeRows.push([...denom(r),z.labels[n.leaf],n.id,n.local,n.parents.join(' / '),n.raw,n.n,n.ref,day(n.date),...n.curve]);
}
const lastBrand=records(brands,'Leaders','头部品牌与重点跟踪型号',[12,15,10,15,16,27,13,16,14,18,14,14,13,26,37,58,19],['市场','品类','原币','取样范围','采集日','品牌','品牌款数','品牌月销\n件','榜单样本\n销量占比','走量 ASIN','单品价格','单品月销\n件','单款贡献','细类','标题线索','商品标题节选','来源编号'],brandRows,'每行对应一个品牌在一个样本池里的走量款。检索补充与当期榜单的分母不同。未确认币种的价格留空。',{F:date,H:cn,I:cn,J:percent,L:money,M:cn,N:percent},['G','O','P','Q'],43);
for(const k of ['F','K','O','R'])brands.getRange(k+'7:'+k+lastBrand).format.horizontalAlignment='center';
brands.getRange('N7:N'+lastBrand).formulas=brandRows.map((_,i)=>['=IF(OR(COUNT(I'+(7+i)+',M'+(7+i)+')<2,I'+(7+i)+'<=0),"n.a.",M'+(7+i)+'/I'+(7+i)+')']);
records(peers,'PeerReferences','同档参照及代表商品',[12,15,10,16,15,16,29,12,13,12,15,12,18,12,34,18,15,20],['市场','品类','原币','参照类型','使用范围','样本日','品牌','相近分','可用权重','款数','预估月销\n件','中位价','代表 ASIN','单品月销\n件','规格线索','单品履约','详情复查价','来源编号'],peerRows,'相近分按销量、款数、价格、细类构成及卖家方式加权。跨类规模和市场中段只供初筛。FBA 只对应复查时的单品购物车。',{G:date,I:'#0.0',J:cn,K:cn,L:cn,M:money,O:cn,R:money},['H','P'],38);
for(const k of ['G','N','S'])peers.getRange(k+'7:'+k+(6+peerRows.length)).format.horizontalAlignment='center';
const monthRows=z.months.map((m,i)=>[day(m+'-01'),...US.map(r=>r.history?.rows[i]?.[1]??null),...US.map(r=>r.history?.rows[i]?.[2]??null)]);
records(time,'USMonths','美国站过去十二个完整月',[16,17,17,17,17,17,14,14,14,14,14],['完整月',...US.map(r=>group(r)+'\n销量件'),...US.map(r=>group(r)+'\n样本款')],monthRows,'按月筛选曾上榜商品，同站同品类去重。每月商品构成可以变化，不用单个自然年的特征认定固定季节规律。',{B:'yyyy-mm',C:cn,D:cn,E:cn,F:cn,G:cn,H:cn,I:cn,J:cn,K:cn,L:cn});
const dataFmt={I:cn,J:cn,L:date};for(let i=12;i<24;i++)dataFmt[col(i)]=cn;
records(src,'Nodes','从站点目录复核选样范围',[12,15,10,29,18,49,34,13,13,20,16,...Array(12).fill(15)],['市场','品类','原币','中文细类','节点编号','站点原称','上级节点','原始行','归入款数','原件编号','趋势取得日',...z.months],treeRows,'Sorftime 原始节点及其前百月度趋势，单位为件。耳机节点可能同时含有线和无线型号。节点不得跨类、跨站加总。',dataFmt,['E','G','H'],43);
src.getRange('K7:K'+(6+treeRows.length)).format.horizontalAlignment='center';
const checks=roster.map(t=>{
 const d=t.detail,v=t.item,ok=Number.isFinite(d?.units)&&d.units>0,lim=ok&&Math.abs(d.units-v.units)*10>=v.units;
 return [z.sites[t.site][0],z.groups[t.segment],t.brand,t.asin,!d?'缺匹配详情':!ok?'详情缺正销量':lim?'相差至少10%':d.units===v.units?'同值':'差异不足10%',
  v.units,ok?d.units:null,null,t.roles.join(' / '),t.pool,day(t.day),d?day(d.date):null,t.currency,v.price,d?.price??null,d?.store||'未识别',
  d?.fba===true?'是':d?.fba===false?'否':'待核',v.evidence,d?.ref||''];
});
const ordering=['相差至少10%','缺匹配详情','详情缺正销量','差异不足10%','同值'];
checks.sort((a,b)=>ordering.indexOf(a[4])-ordering.indexOf(b[4])||Math.abs(b[6]/b[5]-1)-Math.abs(a[6]/a[5]-1));
const lastCheck=records(review,'ItemCheck','重点款的两次读数与差异',[12,14,24,18,20,14,14,14,21,16,15,15,10,13,13,14,12,19,19],
 ['市场','品类','品牌','ASIN','核查结果','主样本量\n件','详情量\n件','详情相对\n主样本差异','关注原因','主样本','样本日','详情日','原币','样本价','详情价','销售方','详情 FBA','样本凭据','详情凭据'],
 checks,'同站同款保留两条读数。差异以主样本量为分母，按绝对值达到 10% 提醒复查。两个入口日期或范围可不同，差异不能当作销量涨跌。',{G:cn,H:cn,I:change,L:date,M:date,O:money,P:money},['D','J'],34);
review.getRange('I7:I'+lastCheck).formulas=checks.map((v,i)=>{const n=7+i;return ['=IF(OR(COUNT(G'+n+':H'+n+')<2,G'+n+'<=0,H'+n+'<=0),"n.a.",H'+n+'/G'+n+'-1)']});
review.getRange('F7:F'+lastCheck).conditionalFormats.addCustom('=$F7="相差至少10%"',{fill:amber,font:{bold:true,color:'#864407'}});
const brandMonths=[];
for(const r of US){
 const keyset=new Set(),lookup=r.history?.brands||{};
 for(const b of r.brands){
   if(!b.trend)continue;
   keyset.add(b.label.toLowerCase());
   brandMonths.push([country(r),group(r),b.label,b.trend.filter(v=>v>0).length,...b.trend]);
 }
 for(const [k,flow] of Object.entries(lookup))if(!keyset.has(k)){
   const title=({ugreen:'UGREEN',anker:'Anker',soundcore:'Soundcore',novoo:'NOVOO'})[k]||k;
   brandMonths.push([country(r),group(r),title,flow.filter(v=>v>0).length,...flow]);
 }
}
const brandFormat={E:cn};for(let j=5;j<=16;j++)brandFormat[col(j)]=cn;
records(history,'BrandMonths','美国站重点品牌的月内上榜样本',[12,15,27,13,...Array(12).fill(14)],
 ['市场','品类','品牌','可用月数',...z.months],brandMonths,'与美国月度同一选样口径。每月重新选样，空白表示无可核的同品牌正值，不按零处理。Soundcore 独立列示。单位为件。',brandFormat,['D'],29);
setup(sum,'美国站五类商品的销量、价位和选品判断',[16,14,16,14,16,14,18,16,17,21],33);
note(sum,5,'观察日 '+z.asOf+'。价格单位为美元，销量为 Sorftime 畅销榜筛选样本的预估月销量，不能代替真实订单。');
section(sum,7,'当期样本与最近两个三个月窗口','K');
header(sum,9,['品类','有效款','月销量\n件','中位价\n美元','主力价段\n美元','前三品牌\n占比','此前三月\n件','最近三月\n件','三个月变化','当期首位品牌']);
for(const [i,r]of US.entries()){
 const t=10+i,src=7+observations.indexOf(r),c=col(2+i);
 field(sum,'B'+t,group(r));
 const lookup=k=>"INDEX('七站概览'!$"+k+"$7:$"+k+"$"+lastMarket+",MATCH(\"美国\"&$B"+t+",'七站概览'!$Q$7:$Q$"+lastMarket+",0))";
 const values=['F','G','K','N','M'].map(k=>'=IF(COUNTIF(\'七站概览\'!$Q$7:$Q$'+lastMarket+',\"美国\"&$B'+t+')<>1,\"n.a.\",'+lookup(k)+')');
 const excelDay=m=>Math.round(Date.parse(m+'-01T00:00:00Z')/86400000)+25569;
 for(const start of [6,9]){
   const series="'美国月度'!$"+c+"$7:$"+c+"$18",ym="'美国月度'!$B$7:$B$18";
   const when=ym+',">='+excelDay(z.months[start])+'",'+ym+',"<='+excelDay(z.months[start+2])+'"';
   values.push('=IF(COUNTIFS('+when+','+series+',">0")=3,SUMIFS('+series+','+when+'),"n.a.")');
 }
 values.push('=IF(OR(COUNT(H'+t+':I'+t+')<2,H'+t+'=0),"n.a.",I'+t+'/H'+t+'-1)');
 sum.getRange('C'+t+':J'+t).formulas=[values];formula(sum,'K'+t,'='+lookup('R'));
 sum.getRange('B'+t+':K'+t).format.rowHeight=26;
 if(i%2===0)sum.getRange('B'+t+':K'+t).format.fill=light;
}
right(sum,'C10:D14',cn);right(sum,'E10:E14',money);right(sum,'G10:G14',percent);right(sum,'H10:I14',cn);right(sum,'J10:J14',change);
for(const k of ['F','K'])sum.getRange(k+'10:'+k+'14').format.horizontalAlignment='center';
sum.getRange('B10:B14').format.font=f(10,teal,true);
note(sum,15,'三个月变化按月内上榜样本计算。'+z.months[9]+' 至 '+z.months[11]+' 合计与 '+z.months[6]+' 至 '+z.months[8]+' 合计比较，两个窗口均为完整自然月。');
section(sum,17,'从主力价格段到样品验证','K');
const actions={bank:'比较同容量产品是否自带线、重量和运输资料，再按真实到仓成本筛样。',audio:'先按入耳、开放和头戴拆开试听，结合佩戴和通话问题选择样机。',cable:'将多条装换算成单条成本，分开核对线长、功率和传输速率。',hub:'分别核价基础集线器与双屏扩展坞，切勿用低价集线器给双屏坞定价。',charger:'将墙充、充电站及笔记本电源分开询价，核对多口满载和温升。'};
for(const [i,r]of US.entries()){
 const j=19+i;field(sum,'B'+j,group(r));sum.getRange('B'+j).format.font=f(10,teal,true);
 field(sum,'C'+j,actions[r.group]);sum.getRange('B'+j+':K'+j).format.rowHeight=23;
}
section(sum,25,'使用范围与来源','K');
for(const [i,v]of [
 '七站概览按市场筛选。价格段含下界、不含上界。'+(observations.some(r=>!r.priceOk)?'覆盖不足的组合为 '+observations.filter(r=>!r.priceOk).map(r=>country(r)+group(r)).join('、')+'。':'本期各组达到价格覆盖要求。'),
 '品牌选品与同档参照列出具体 ASIN。相近分只描述样本形态，无法据此判断公司整体规模和毛利。',
 '目录与核查保留节点及来源编号。完整月数据和当期价格快照分开。版本 '+z.revision+'。',
 '单款复核共 '+checks.length+' 款，其中 '+checks.filter(x=>x[6]>0).length+' 款有两次正值，'+checks.filter(x=>x[4]==='相差至少10%').length+' 款差异达到 10%。品牌月销可按品类和品牌筛选。',
 z.focusGaps?.tag?'防丢卡（tag）属公司五大聚焦品类，本表暂缺 12-28 榜单与 ES 节点（未伪造补数）；Track A '+z.focusGaps.tag.trackAAsOf+' 6 站实测卡片形态 '+z.focusGaps.tag.totals.cardRows+' 款 / '+z.focusGaps.tag.totals.cardUnits+' 件，补采见 '+z.focusGaps.tag.collectionSpecFile+'。扩展坞保留作 NOVOO 56.2% 基盘参照。':'扩展坞保留作 NOVOO 基盘参照。'
].entries())note(sum,27+i,v);
zones[sum.name]=['B9:K14',31,10];
book.recalculate();
const filename=path.join(dir,'亚马逊五类市场与选品_'+z.asOf.replaceAll('-','')+'.xlsx');
const xlsx=await SpreadsheetFile.exportXlsx(book);await xlsx.save(filename);
const read=await SpreadsheetFile.importXlsx(await FileBlob.load(filename));
const errors=await read.inspect({kind:'match',searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?|#NUM!|#NULL!|#SPILL!|#CALC!',options:{useRegex:true,maxResults:12},summary:'公式错误检查'});
const report={file:path.basename(filename),sheets:[],errors:errors.ndjson};
for(const [i,n]of labels.entries()){
 const sheet=read.worksheets.getItemAt(i);assert.equal(sheet.name,n);
 const [range,count,cols]=zones[n];
 const chk=await read.inspect({kind:'table',range:"'"+n+"'!"+range,include:'values,formulas',tableMaxRows:3,tableMaxCols:8,maxChars:750});
 report.sheets.push([n,count,cols,chk.ndjson.slice(0,300)]);
 // 图片仅供维护者视觉复核。常规导出与公式回读不依赖工作站的图形运行库。
 if(process.argv.includes('--preview')){
   const blob=await book.render({sheetName:n,range:i===0?'A1:K31':'A1:'+col(Math.min(cols,14))+'12',scale:1,format:'png'});
   await fs.writeFile(path.join(preview,n+'.png'),new Uint8Array(await blob.arrayBuffer()));
 }
}
const firstCheck=read.worksheets.getItem('单款复核').getRange('I7:I'+lastCheck).values.flat();
for(const [i,r] of checks.entries()){
 if(r[6]==null)assert.equal(firstCheck[i],'n.a.');
 else assert.ok(Math.abs(firstCheck[i]-(r[6]/r[5]-1))<1e-7);
}
const h=read.worksheets.getItemAt(0);
const delta=h.getRange('J10:J14').values.flat();
for(const [i,r]of US.entries()){
 const s=h.getRange('B'+(10+i)+':K'+(10+i)).values[0];assert.equal(s[2],r.units);assert.equal(s[3],r.prices[2]);assert.equal(s[9],r.brands[0].label);
}
for(let i=0;i<5;i++)assert.ok(Math.abs(delta[i]*100-US[i].history.change)<.055,'月变化未复算 '+i+' '+delta[i]);
const t=read.worksheets.getItem('价格段');
const first=t.getRange('I7').values[0][0];assert.equal(typeof first,'number');
t.getRange('H7').values=[[0]];read.recalculate();assert.equal(t.getRange('I7').values[0][0],'n.a.');
t.getRange('H7').values=[[100]];t.getRange('G7').values=[[0]];read.recalculate();assert.equal(t.getRange('I7').values[0][0],0);
t.getRange('G7').clear({applyTo:'contents'});read.recalculate();assert.equal(t.getRange('I7').values[0][0],'n.a.');
await fs.writeFile(path.join(preview,'验收.json'),JSON.stringify(report,null,2));console.log(filename,JSON.stringify(report.sheets.map(r=>r.slice(0,3))),delta);

