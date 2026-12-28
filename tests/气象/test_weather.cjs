'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),test=require('node:test');
const src=path.resolve(__dirname,'../../看板/经营分析'),ctx=vm.createContext({document:{}});
vm.runInContext('this.window=this;',ctx);
for(const k of ['公共','海运'])vm.runInContext(fs.readFileSync(path.join(src,k+'.js'),'utf8'),ctx);
const W=ctx.DNSMarine,d=JSON.parse(fs.readFileSync(path.join(src,'资料/物流气象.json'),'utf8')),t=d.thresholds;
const base=Date.parse('2026-12-28T11:00:00+08:00'),iso=m=>new Date(base+60000*m).toISOString();
const q=(s,p=null,when=Date.parse(d.readAt))=>W.answer(s,{payload:{weather:d,marine:d.marine}},p?.context,when);
const copy=o=>JSON.parse(JSON.stringify(o));
test('海区过期、更新失败、未来时刻均不得充当当前公报',()=>{
 assert.match(W.health({issued:iso(-100),expires:iso(0)},base),/过期/);
 assert.match(W.health({issued:iso(-20),retained:true},base),/更新失败/);
 assert.match(W.health({issued:iso(45)},base),/待核/);
 assert.equal(W.health({issued:iso(-20)},base),'只供回看');
});
test('机场预报检查计划时刻、变更组边界和独立实况',()=>{
 const a={obs:{issued:iso(-5),wx:'TSRA'},taf:{issued:iso(-30),validFrom:iso(-25),validTo:iso(560),groups:[
  {start:iso(-25),end:iso(560),wind:2},{start:iso(30),end:iso(150),wx:'FZRA',vis:.7}]}};
 assert.equal(W.airRisk(a,t,base+5*60000,base).risks.length,0);
 assert.match(W.airRisk(a,t,base+30*60000,base).risks.join(' '),/冰雪.*能见度/);
 assert.equal(W.airRisk(a,t,base+150*60000,base).risks.length,0);
 assert.match(W.airRisk(a,t,base+560*60000,base).reason,/未覆盖/);
 assert.match(W.airRisk(a,t,null,base).risks.join(' '),/雷暴/);
 assert.match(W.airRisk(a,t,null,base+600*60000).reason,/时限/);
 a.taf.cancelled=true;assert.match(W.airRisk(a,t,null,base).reason,/取消/);
 a.taf.cancelled=false;a.taf.retained=true;assert.match(W.airRisk(a,t,null,base).reason,/更新/);
});
test('筛查阈值含边界、云幕与可见度下限不误判',()=>{
 assert.ok(W.flag({wind:t.windKts,gust:t.gustKts,vis:t.visKm,cloud:t.ceilingFt},t).length===2);
 assert.ok(W.flag({vis:3,floor:true},t).length===0);
 assert.ok(W.flag({vis:0,cloud:0},t).length===2);
 assert.ok(W.flag({wx:'-SHRA'},t).length===0);
 assert.ok(W.flag({wx:'+TSRA'},t).length===2);
});
test('区分港口、机场、时点和组织范围',()=>{
 assert.equal(q('上月航空货运需求怎么看？'),null);
 assert.equal(q('华南到洛杉矶要复核哪些海况？'),null);
 assert.equal(q('请帮我查纽约港现在的公报'),null);
 assert.equal(q('阿姆斯特丹的电子商务销量变化'),null);
 assert.equal(q('芝加哥机场12月天气如何？').stop,true);
 assert.equal(q('洛杉矶历年12月的天气如何？').stop,true);
 assert.match(q('纽约机场12月通常天气如何？').facts.join(' '),/纽约肯尼迪.*12 月/);
 assert.match(q('纽约港入口浮标历年12月天气怎么样？').facts.join(' '),/纽约港入口.*有效浪高/);
 assert.match(q('深圳宝安机场历年十二月雷暴天气怎么样？').facts.join(' '),/深圳宝安机场 12 月报有雷暴/);
 assert.match(q('珠江口附近历年八月的台风情况').facts.join(' '),/气旋|风暴/);
 assert.equal(q('机场13月天气').stop,true);
 assert.equal(q('深圳机场12月和7月的天气').stop,true);
 assert.equal(q('预测深圳机场会延误几天').stop,true);
});
test('追问保留站点，不把当班实况用于未来判断',()=>{
 const a=q('法兰克福机场历年12月的雾日？');
 const b=q('5月呢？',a);assert.equal(b.context.wx.station,'EDDF');assert.equal(b.context.wx.metric,'fog');assert.equal(b.context.wx.month,5);
 assert.equal(q('美国CPI是多少？',a),null);
 const c=q('深圳宝安到纽约航班的天气？');
 assert.match(c.facts.join(' '),/深圳宝安.*纽约肯尼迪/);
 assert.match(q('纽约机场的实况',null,Date.parse(d.readAt)+80*3600000).facts.join(' '),/不作当前判断/);
 assert.match(q('明天纽约机场天气').facts.join(' '),/请在机场面板/);
 assert.match(q('机场天气什么时候延误几天').facts.join(' '),/不包含/);
});
test('海区更新失败、缺海区或时间倒退时保留可复核的较新一版',()=>{
 const before={items:[{code:'HKO',issued:iso(0)},{code:'RJTD',issued:iso(0)},{code:'ANZ338',issued:iso(-60)}]};
 const updated={items:[{code:'HKO',issued:iso(-30)},{code:'ANZ338',issued:iso(0)}],failed:['RJTD']};
 const answer=W.mergeSea(before,updated);
 assert.equal(answer.items.length,3);
 for(const code of ['HKO','RJTD']){
  const row=answer.items.find(v=>v.code===code);
  assert.equal(row.issued,iso(0));assert.equal(row.retained,true);assert.ok(answer.failed.includes(code));
 }
 assert.equal(answer.items.find(v=>v.code==='ANZ338').issued,iso(0));
 assert.equal(before.items[0].retained,undefined);
});
test('双站追问和机场四字码保持原气象口径',()=>{
 const a=q('KJFK和ZGSZ历年12月大风天气如何？');
 assert.match(a.facts.join(' '),/纽约肯尼迪.*深圳宝安/);
 const b=q('8月呢？',a);
 assert.match(b.facts.join(' '),/纽约肯尼迪.*8 月.*深圳宝安.*8 月/);
 assert.equal(q('深圳宝安到丹佛机场的天气？').stop,true);
 assert.match(q('KLAX机场最新实况',a).facts.join(' '),/洛杉矶/);
});
test('费用试算只计算已填情景',()=>{
 assert.equal(W.charge(['','','','']),null);
 assert.equal(W.charge(['-1','2','11.2','7']),false);
 assert.equal(W.charge(['1.2','2','12','7']),false);
 assert.equal(W.charge(['3','1','22.15','11.12']).total,55.42);
 assert.equal(W.charge(['0','2','25','4.12']).total,4.12);
 assert.equal(W.charge(['2','3','25','0']).total,0);
});
test('每一个在站问题都回到原测站和月份',()=>{
 const words={wind:'大风',wave:'浪高',rain:'降水',thunder:'雷暴',fog:'雾日',snow:'降雪',visibility:'能见度',heat:'高温天气',cold:'低温天气'};
 for(const [k,o]of Object.entries(d.climate)){
  const name=d.airports[k]?d.airports[k].name+'机场':d.buoys[k]?d.buoys[k].name+'浮标':d.coasts[k][0];
  for(const metric of Object.keys(o)){
   const ask=name+'历年12月'+words[metric]+'有哪些物流风险？';
   const res=q(ask);assert.equal(res?.context?.wx?.station,k,ask+' '+res?.title);assert.equal(res?.context?.wx?.metric,metric,ask);
  }
 }
});
