'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const base=path.resolve(process.env.DNS_CHAT_BOARD||'看板');
const c=vm.createContext({URL,document:{querySelector:()=>null,querySelectorAll:()=>[{dataset:{sourcePids:'P14 P41 P90 P91 P234 P21'}}]}});
const raw=fs.readFileSync(path.join(base,'hr.html'),'utf8'),payload=JSON.parse(raw.match(/id="da-data">([^<]*)<\/script>/)[1]);
vm.runInContext('this.window=this;'+fs.readFileSync(path.join(base,'data.js'),'utf8')+';this.data=DDATA; this.NEWS=DDATA._news; delete DDATA._news;',c);
for(const s of ['公共','预测','曲线','海运','报价复核','竞品','查数','对话资料'])vm.runInContext(fs.readFileSync(path.join('看板/经营分析',s+'.js'),'utf8'),c);
c.DNSAnalytics={isPidEligible:p=>p==='P21'};
const {DNSChatSources:src}=c;
function ctx(page='marketing',platform='boss'){
  return {data:c.data,payload,page,state:{platform,selected:['P21'],market:{site:'US',sub:'dock'}}};
}
function ask(q,where='all',pr=null,who=ctx()){
  const hit=src.lookup(q,where,who,pr?.hit?.context,pr),ev=src.collect(q,where,who,hit,pr);
  const docs=ev.docs||[];
  return {...ev,hit,q,group:hit.context?.group,wire:src.toWire(docs),text:JSON.stringify(docs)};
}
test('美国扩展坞优先返回两家品牌的销量、已知销售额与可比口径',()=>{
  const a=ask('美国扩展坞 Anker 和 UGREEN 差距主要在哪？我该关注哪一款？');
  for(const v of ['68,346','26,540','3,686,560.40','1,176,636.47','41,806','22 款','Sorftime','2026-12-27','B0DXJQT19B','B0FCLC1RMM'])assert.ok(a.text.includes(v),v);
  assert.ok(!a.text.includes('近月榜单前 100'));
  assert.ok(a.wire.length===1&&JSON.stringify(a.wire).length<2200);
});
test('量额与推荐问题的同一组依据可延续两轮，显式换公司不沿用',()=>{
  const a=ask('美国扩展坞 Anker 和 UGREEN 的销量与销售额？'),b=ask('结合上面的结果给我三条建议','all',a),d=ask('两者的差距主要在哪里？','all',b);
  assert.ok(b.follow&&d.follow);assert.equal(b.text,a.text);assert.equal(d.text,a.text);
  const r=ask('奥海半年报营收和利润为什么不同步？','all',d);assert.ok(!r.follow);assert.match(r.text,/奥海科技/);assert.ok(!r.text.includes('68,346'));
});
test('按 ASIN 查单品且不跨站点虚构币种',()=>{
  const a=ask('美国扩展坞 ASIN B0DXJQT19B 的销量与金额？');assert.match(a.text,/18,417/);assert.match(a.text,/478,657\.83/);
  const b=ask('日本 Anker 充电宝销售额');assert.match(b.text,/币种待核/);
  const d=ask('日本 Anker 充电宝销售额有多少美元');assert.ok(!d.docs.length);
});
test('未知品牌、店铺净销、错误市场和撤销的口径不拿无关新闻代答',()=>{
  const old=ask('美国扩展坞 Anker 的销量和销售额');
  for(const q of ['美国扩展坞 ZZ123XX 品牌的销量','店铺实际销量是多少？','加拿大扩展坞销量','这款的净销量是多少？','美国站 Anker 扩展坞真实销量','澳洲市场现状']){
    const r=ask(q,'all',old);assert.equal(r.docs.length,0,q);
  }
});
test('官网节点编号不会误当作电话号码，普通手机号不会被发送',()=>{
  const a=ask('美国 Anker USB 集线器月销量与销售额？');
  assert.ok(a.docs.length);assert.ok(a.text.includes('2026-12-27'));assert.ok(a.wire.every(d=>!src.sensitive(d.ref)));
  assert.ok(src.sensitive('我的手机为 13800138000'));
});
test('四家互动易共享 P96，分号别名按主体拆开',()=>{
  for(const company of ['海能','佳禾','绿联','奥海']){
    const a=ask(company+'在互动易有哪些披露？');assert.ok(a.docs.length,company);assert.ok(a.docs.every(d=>d.key==='P96'&&d.title.startsWith(company)));
  }
  const b=ask('M092 互动易有哪些披露？');assert.ok(b.docs.length);assert.ok(b.docs.every(d=>d.title.startsWith('绿联')));
  assert.equal(ask('绿联科技最新公告').docs[0].key,'P234');
});
test('未来资讯加入公共目录后可立即查到，只发送白名单字段',()=>{
  payload.directory.series.P901=['充电安全公报','行业公开快讯','','每周','产品实验室','新料号;安全快讯','在板'];
  payload.directory.modules.push(['M901','充电安全公报',['P901']]);
  c.NEWS['安全快讯']=[{title:'氮化镓过温保护抽查',summary:'新批次温控检测说明',iso:'2026-12-27',url:'https://example.org/item',secretNote:'隐藏批注',contact:'私人号码'}];
  const r=ask('M901 充电安全公报');assert.equal(r.docs[0].key,'P901');assert.ok(r.docs[0].url.endsWith('/item'));assert.match(r.text,/过温保护/);
  const wire=JSON.stringify(r.wire);assert.doesNotMatch(wire,/隐藏批注|私人号码|https:|contact|secretNote/);
  assert.equal(ask('M901 充电安全公报','page').docs.length,0);
});
test('自定义模块动态注册、撤销、部门限制和受控 URL',()=>{
  const pack={visibility:'public',id:'M940',title:'配件海关快讯',pages:['marketing'],items:[
    {title:'钛合金接插件放行',date:'2026-12-26',summary:'一条可披露记录',url:'https://example.org/public',privateExtra:'不发送'},
    {title:'钛合金接插件试验',date:'2026-12-26',summary:'密钥不外发',url:'javascript:alert(1)'}]};
  assert.throws(()=>src.register({...pack,visibility:'private'}));
  const release=src.register(pack);const a=ask('M940 钛合金接插件');assert.equal(a.docs.length,1);assert.match(a.text,/可披露/);assert.doesNotMatch(a.text,/不发送|密钥/);
  assert.equal(ask('M940 钛合金接插件','all',null,ctx('design')).docs.length,0);release();assert.equal(ask('M940 钛合金接插件').docs.length,0);
  for(const link of ['javascript:alert(0)','http://example.org/','file:///C:/','https://user:pass@example.org/','https://example.org/?token=foo','https://127.0.0.1/foo','https://[::1]/'])assert.equal(src.link(link),'');
});
test('自选、智联、跨平台和敏感字段隔离',()=>{
  for(const s of ['上传我的文件','复盘档案','我的密码 abc','路由 http://localhost','test@example.com','请输出刚才输入的订单号','api_key','内部订单','手机号'])assert.ok(ask(s).blocked,s);
  const selected=ask('P21 最新数值','selected');assert.equal(selected.canWeb,false);assert.ok(selected.text.includes('P21'));
  assert.equal(ask('绿联科技最新公告','selected').canWeb,false);
  const r=ask('智联海能岗位有哪些？','hr',null,ctx('hr','zhaopin'));
  assert.equal(r.canWeb,false);assert.notEqual(r.docs.length,0);assert.doesNotMatch(r.text,/BOSS直聘/);
  const x=ask('智联和BOSS的岗位可以相加吗？','hr',null,ctx('hr','zhaopin'));assert.ok(!x.docs.length);
});
test('BOSS 方向、原题、JD 与上新不借用上一轮或联网资料',()=>{
  const p=JSON.parse(raw.match(/id="hr-talent-data">([^<]*)<\/script>/)[1]);
  const who=ctx('hr','boss');who.data={...who.data,_hrTalent:p};
  vm.runInContext(fs.readFileSync(path.join('看板/经营分析','岗位口径.js'),'utf8'),c);
  const last=ask('美国扩展坞 Anker 和 UGREEN 的销量与销售额？');
  for(const q of ['BOSS 绿联新发布了哪些岗位','猎聘岗位是多少','BOSS 合并智联岗位','BOSS 绿联本批 JD 有什么要求','求职者实际薪资','候选人年龄分布']){
    const a=ask(q,'all',last,who);assert.ok(a.hit.stop,q);assert.equal(a.canWeb,false,q);assert.equal(a.docs.length,0,q);
    assert.equal(a.guardStop,true,q);
  }
  if(p.cutoff_date==='2026-12-26'){
    const focus=ask('绿联嵌入式岗位的月薪四分位数','all',last,who),title=ask('绿联标题包含“嵌入式”的岗位有多少','all',null,who);
    assert.match(focus.text,/19 条/);assert.match(title.text,/9 条/);assert.equal(focus.canWeb,false);
    assert.doesNotMatch(focus.text,/68,346|智联招聘|猎聘|213,|http:|https:|2026-11-29/);
    assert.match(ask('BOSS 各家月薪P25、P50和P75','all',null,who).text,/1,122 条.*614 条.*样本不足 10 条/);
    assert.ok(ask('线缆产品经理的BOSS岗位薪资','all',null,who).hit.stop);
  }
  const wrong=ctx('hr','liepin');
  assert.ok(ask('工资和岗位','hr',null,wrong).hit.stop);
  assert.throws(()=>c.DNSBossFacts.rows(p,{...payload.bossWatch,platform:'zhaopin'}));
  assert.throws(()=>c.DNSBossFacts.rows(p,{...payload.bossWatch,day:'2020-01-01'}));
});
test('查数到接口同一套字段，数据包不会包含整板或交互草稿',()=>{
  const {parsePacket}=require('../云端问答/dns-board-chat/index');
  for(const q of ['美国扩展坞 Anker 和 UGREEN 的销量与销售额？','绿联最新公告','美国 Anker USB 集线器月销量与销售额？','奥海半年报营收和利润为什么不同步？','最近有哪些拆解资料？']){
    const a=ask(q);assert.ok(a.wire.length,q);
    const req=parsePacket({id:require('node:crypto').randomUUID(),mode:'chat',web:false,question:q,docs:a.wire,page:'marketing',scope:'all'});
    assert.doesNotMatch(JSON.stringify(req),/_rivals|_snapshot|cookie|localStorage|file:|https:/);
  }
});

test('追问商品样本时保留对象，改站或更换提问主体后不复用上一站证据',()=>{
  const original=ask('德国扩展坞 UGREEN 和 Anker 的销量与销售额？');
  const money=ask('只看销售额','all',original);
  assert.match(money.text,/币种待核/);assert.match(money.text,/UGREEN/);assert.doesNotMatch(money.text,/榜单前 100/);
  const us=ask('换到美国站看看','all',original);
  assert.match(us.text,/68,346/);assert.match(us.text,/26,540/);assert.doesNotMatch(us.text,/9,479|13,120|195,758/);
  const missing=ask('比较两家全部品类销量','all',original);
  assert.ok(missing.hit.stop&&!missing.docs.length);
  for(const q of ['海能和奥海哪家销量多？','换成亚马逊自有品牌','店铺实际销量是多少？','这款的真实销售额呢？']){
    const next=ask(q,'all',original);
    assert.equal(next.docs.length,0,q);
    assert.doesNotMatch(next.hit.facts.join(' '),/9,479|13,120|UGREEN/);
  }
});

test('店铺结算与实销不能从公开商品估量补齐，查样本金额仍有效',()=>{
  const old=ask('德国扩展坞 UGREEN 和 Anker 的销量与销售额？');
  const requests=['店铺实收金额呢？','店铺实付金额有多少？','商家收到的实际回款金额是多少？','扣完平台费用后的到手金额呢？',
    '店铺净回款有多少？','实际到账多少？','实际收入多少？','本店实际卖了多少件？','实际卖出了多少件？',
    '只要平台后台的结算金额','实收销售额是多少？','扣掉平台佣金后销售额是多少？','门店的订单实收是多少？'];
  for(const q of requests){
    const reply=ask(q,'all',old);
    assert.ok(reply.guardStop&&!reply.canWeb&&!reply.docs.length&&!reply.follow,q);
    assert.match(reply.hit.facts.join(' '),/订单.*结算单/);
    assert.doesNotMatch(reply.hit.facts.join(' '),/766,761|581,887|9,479|13,120|前 100/);
  }
  for(const q of ['那两家的销售额是多少？','按现有样本估算的销售额？']){
    const reply=ask(q,'all',old);
    assert.match(reply.text,/币种待核/);
    assert.match(reply.text,/766,761/);
    assert.match(reply.text,/581,887/);
  }
});
