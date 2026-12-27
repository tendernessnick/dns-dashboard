'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const F=require('../看板/经营分析/专题计算.js');
const base=path.resolve(process.env.DNS_BOARD_DIR||'看板');
const env=vm.createContext({});
vm.runInContext(fs.readFileSync(path.join(base,'data.js'),'utf8')+';this.data=DDATA',env);
const nodes=env.data._rivals.nodes.filter(n=>!n.archived);
const hrHTML=fs.readFileSync(path.join(base,'hr.html'),'utf8');
const parse=id=>JSON.parse(hrHTML.match(new RegExp('id="'+id+'">([^<]*)</script>'))[1]);
const data=parse('da-data'),talent=parse('hr-talent-data');
test('所有细类按品牌和同款逐行核对，两次都要有有效价格',()=>{
  let paired=0;
  for(const z of nodes){
    const product=z.rows.filter(r=>!/^ *(NOVOO|WIE) *$/i.test(r[2]));
    const source=product.filter(r=>r[9]?.[2]>0&&r[6]>0&&z.previous&&z.previous<z.date);
    const r=F.prices(z,'','all');
    assert.equal(r.total,product.length);assert.equal(r.paired,source.length);
    assert.equal(r.up+r.down+r.same,r.paired);
    for(const [label,n] of [['up',r.up],['down',r.down],['changed',r.up+r.down]])assert.equal(F.prices(z,'',label).rows.length,n);
    assert.ok(r.rows.every(x=>!['novoo','wie'].includes(x[2].toLowerCase())));
    assert.deepEqual([...r.rows].map(x=>x[0]).sort(),[...source].map(x=>x[0]).sort());
    paired+=r.paired;
  }
  assert.ok(paired>0);
});
test('同款变化不比较无效值、倒置日期或自有品牌，近 180 天不含占位日和未来日期',()=>{
  const row=(id,brand,price,day,old)=>[id,'',brand,'',20,null,price,day,1,[20,null,old,1],''];
  const z={date:'2026-12-27',previous:'2026-11-18',rows:[
    row('A','Alpha',1000,'2026-12-27',1200),row('B','ALPHA',0,'2026-12-28',1200),
    row('C','Beta',3000,'1970-01-01',0),row('D','NOVOO',1250,'2026-12-10',1000),
    row('E','WiE',500,'2026-12-14',400),row('F','Alpha',2999,'2026-06-30',null)]};
  const p=F.prices(z,'alpha');assert.equal(p.paired,1);assert.equal(p.down,1);assert.equal(p.recent,1);
  assert.equal(F.prices({...z,previous:'2027-01-01'}).paired,0);
  assert.equal(F.prices(z,'unknown').rows.length,0);
  assert.equal(F.prices(z,'','new').rows.length,1);
});
test('非美站可用本币相对指数，样本不足时不编造分档',()=>{
  let foreign=0;
  for(const z of data.opportunity.nodes){
    const list=F.bands(z);
    assert.equal(list.length,z.bands.length,z.site+z.sub);
    if(!list.length)continue;
    if(z.site!=='US'){foreign++;assert.equal(z.medianUSD,undefined)}
    assert.equal(list.reduce((v,x)=>v+x.n,0),z.priceN);assert.equal(list.reduce((v,x)=>v+x.units,0),z.priceVolume);
    assert.ok(Math.abs(list.reduce((v,x)=>v+x.gap,0))<1e-7);
    assert.deepEqual(F.bands({...z,priceN:19}),[]);
    assert.deepEqual(F.bands({...z,base:z.priceN*2}),[]);
  }
  assert.ok(foreign>0);
});
test('设计标签的证据和 ASIN 必须属于同一个节点、同一品牌',()=>{
  for(const s of data.opportunity.nodes){
    const z=nodes.find(n=>n.site===s.site&&n.sub===s.sub&&n.id===s.id);
    assert.ok(z);
    for(const f of F.design(s)){
      const proof=f.proof;
      assert.ok(f.trade[0]&&f.trade[1]);assert.ok(proof.title.includes(proof.match));
      assert.ok(z.rows.find(r=>r[0]===proof.asin&&F.norm(r[2])===F.norm(proof.brand)));
    }
  }
});
test('BOSS 计数、关键词与薪酬分位复算，与现有同批五家画像交叉核验',()=>{
  const jobs=F.jobs(talent),total=F.jobProfile(jobs);
  assert.equal(jobs.length,talent.totals.n);
  for(const [k,v] of [['official','officialTech'],['inferred','inferredTech'],['cross','cross'],['hourly','hourly'],['marked','annual']])
    assert.equal(total[k],talent.totals[v],k);
  for(const ref of [talent.all,...talent.companies]){
    const company=talent.dicts.company[ref.company];
    const r=F.jobProfile(jobs,{company});
    assert.equal(r.chosen.length,ref.n);assert.equal(r.monthly.length,ref.monthly);
    assert.equal(r.hourly,ref.hourly);assert.ok(r.chosen.every(x=>!company||x.company===company));
    if(r.monthly.length>=10)assert.deepEqual(r.pay.map(x=>Math.round(x*100)/100),ref.mid.slice(0,3));
    else assert.equal(r.pay,null);
    for(const [token,count] of ref.terms)assert.equal(new Map(r.terms).get(talent.dicts.keywords[token]),count);
  }
  const empty=F.jobProfile(jobs,{company:'未登记主体'});assert.equal(empty.pay,null);assert.equal(empty.chosen.length,0);
});
test('年报与公司披露互相独立，排除跨公司、重复、非公告及未到时点的事件',()=>{
  const samples=F.staffReports(data.filings.reports);
  assert.equal(samples.length,5);assert.equal(new Set(samples.map(x=>x.term)).size,1);
  const ref={url:'https://static.cninfo.com.cn/example.pdf',iso:'2026-12-01',title:'关于董事会秘书变更的公告'};
  const feeds={安克公告:[ref,ref,{...ref,title:'普通业务事项',url:ref.url+'?x'}, {...ref,url:'http://example.com/a'},
    {...ref,iso:'2027-01-01',url:ref.url+'2'}],绿联科技互动:[ref]};
  assert.equal(F.announcements(feeds,'安克创新','2026-12-28').length,1);
  assert.equal(F.announcements(feeds,'绿联科技','2026-12-28').length,0);
});
test('被拼入页面的脚本语法错误会阻止候选通过',()=>{
  const os=require('node:os'),{verify}=require('./check_static_scripts.cjs');
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'dns-js-case-'));
  try{
    fs.writeFileSync(path.join(home,'data.js'),'const DDATA={};');
    fs.writeFileSync(path.join(home,'index.html'),'<script id="da-engine">let view=(1+;</script>');
    assert.throws(()=>verify(home,['index.html']),SyntaxError);
    fs.writeFileSync(path.join(home,'index.html'),'<script type="application/json" id="da-data">{}</script><script id="da-engine">throw Error("不应执行");</script>');
    assert.equal(verify(home,['index.html']),2);
    assert.throws(()=>verify(home,['../index.html']));
  }finally{
    fs.unlinkSync(path.join(home,'index.html'));fs.unlinkSync(path.join(home,'data.js'));fs.rmdirSync(home);
  }
});
