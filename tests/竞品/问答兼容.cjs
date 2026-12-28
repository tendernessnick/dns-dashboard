'use strict';
const fs=require('fs'),vm=require('vm'),path=require('path'),root=path.resolve(__dirname,'../..');
const src=path.join(root,'看板/经营分析');
const tag=process.argv[2];
if(!/^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}$/.test(tag||''))throw Error('请传入候选或正式版本的完整编号');
const dir=path.join(root,fs.existsSync(path.join(root,'._pipeline/staging',tag))?'._pipeline/staging':'发布产物/releases',tag);
const report=process.argv[3]&&!process.argv[3].startsWith('--')?path.resolve(process.argv[3]):path.join(root,'._pipeline','qa',tag,'dialogue');fs.mkdirSync(report,{recursive:true});
const raw=fs.readFileSync(path.join(dir,'hr.html'),'utf8'),profile=JSON.parse(raw.match(/id="hr-talent-data">([^<]*)<\/script>/)[1]);
const selected=JSON.parse(raw.match(/id="da-data">([^<]*)<\/script>/)[1]);
const useSource=process.argv.includes('--source');
if(useSource)for(const [f,k] of [['智联招聘','jobs'],['智联关联','jobAffiliates'],['海外渠道','market'],['自有品牌','own'],['同业报告','filings'],['选型证据','opportunity']])selected[k]=JSON.parse(fs.readFileSync(path.join(src,'资料',f+'.json'),'utf8'));
const c=vm.createContext({document:{querySelectorAll:()=>[],querySelector:()=>null}},{codeGeneration:{strings:false,wasm:false}});
vm.runInContext('this.window=this;'+fs.readFileSync(path.join(dir,'data.js'),'utf8')+';this.actual=DDATA;',c);
c.actual._hrTalent=profile;
for(const name of ['公共.js','预测.js','曲线.js','海运.js','报价复核.js','竞品.js','五类市场.js','五类问答.js','查数.js']){
 let code=fs.readFileSync(path.join(src,name),'utf8').trim();
 if(!useSource&&!raw.replace(/\r\n/g,'\n').includes(code.replace(/\r\n/g,'\n')))throw Error(name+' 与内联版本不符');
 vm.runInContext(code,c,{timeout:2000});
}
vm.runInContext(fs.readFileSync(path.join(root,'看板/渲染器/02_analytics.js'),'utf8'),c);
const things=JSON.parse(fs.readFileSync(path.join(__dirname,'问答基准.json'),'utf8'));
// “最新值”随批次变化。独立读取该版已经核对的输入，避免拿今天的汇率验昨天的页面。
function expectedParity(){
 const base=path.join(root,'._pipeline','baselines',tag);
 const file='CSV数据/M018-大宗商品-P21-人民币中间价.csv';
 const index=JSON.parse(fs.readFileSync(path.join(base,'input.sha256.json'),'utf8'));
 const bytes=fs.readFileSync(path.join(base,'input',file));
 if(require('node:crypto').createHash('sha256').update(bytes).digest('hex')!==index[file])throw Error('P21 底表与本版清单不符');
 const lines=bytes.toString('utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 if(!lines.shift().startsWith('数据日期,中间价,'))throw Error('P21 表头变动');
 const values=lines.map(s=>/^(\d{4}-\d\d-\d\d),(\d+(?:\.\d+)?),/.exec(s));
 if(!values.length||values.some(v=>!v||Number(v[2])<=0))throw Error('P21 底表存在未解析记录');
 const latest=values.sort((a,b)=>b[1].localeCompare(a[1]))[0];
 return {day:latest[1],value:Number(latest[2])};
}
const parity=expectedParity();
// 首轮参照完整留在原报告。第二版隔离了近义职称，查“采购”严格使用智联标题或公开标签。
if(selected.jobs.ruleVersion==='2026-12-27.2'){
 things.held.expected='海能实业企业页可见 38 条 / 本版纳入 30 条 / 奥海科技企业页可见 22 条 / 本版纳入 8 条 / 11.25 K / 16.25 K';
 things.only.expected='采购 / 有 2 条 / 7.50 K';
}
const refuse=new Set('noLie none other blockBoss blockZl blockPid mix scope pageZ ban private sensitive local noNode noHist new own jan name actualDate aliasA false until above missingOnly weak short alias acer anker privateSales pick invalidDate year sales wrong wrongAlt hw hiring absent otherCo bad prefix suggest'.split(' '));
const extra={
  cnMonthDenied:['安克创新2025年十二月营业收入是多少？','boss','all',/单月、季度/],
  cnMonthDenied1:['安克创新二〇二五年十月营收','boss','all',/单月、季度/],
  netReturn1:['英国 NOVOO 扩展坞2026年11月扣掉退款之后的销售件数？','boss','all',/缺少店铺净销售/],
  netReturn2:['英国 NOVOO 扩展坞 2026-11 销量扣去退货还有多少件？','boss','all',/缺少店铺净销售/],
  pricePct:['英国 Lightning 线，高速标示占比是多少？','boss','all',/0\.004%.*10 \/ 249,574/],
  pricePct2:['英国 Lightning 线，高速标示占样本销量的比例呢？','boss','all',/0\.004%.*10 \/ 249,574/],
  segmentSplit:['海能2026H1按产品拆分的毛利率分别是多少？','boss','all',/13.92%.*22.44%/s],
  placeRare1:['智联海能在桂林有哪些招聘岗位？','zhaopin','hr',/地点.*桂林.*没有把其他城市/],
  placeRare2:['智联海能在韶关有哪些招聘岗位？','zhaopin','hr',/地点.*韶关.*没有把其他城市/],
  batchMismatch:['2026年12月26日智联海能岗位多少？','zhaopin','hr',/日期不属于/],
  batchRight:['2026年12月27日智联海能岗位多少？','zhaopin','hr',/本版纳入 30 条/],
  zeroRaw:['法国平板充电器 NOVOO 原始返回0，是否代表真实销量为零？','boss','all',/原始报告.*0 件.*不能视为真实零销量/],
  deniedLedger:['打开预测复盘档案，列出刚才保存的调整量和原因。','boss','all',/不读取个人预测复盘档案/],
  deniedGain:['我的预测复盘档案中，调整后比基线准确多少？','boss','all',/不读取个人预测复盘档案/],
  partial:['同时核对绿联半年收入、铜价和英国USB集线器样本份额','boss','all',/不同资料范围|拆成两个问题/],
  tinyLightning:['英国Lightning 线高速标示功能线索占比是多少？','boss','market',/0\.004%.*10 \/ 249,574/],
  aliasBrand:['英国NOVO扩展坞2026-11销量是多少？','boss','all',/请确认品牌拼写.*没有将 NOVO 与 NOVOO 合并/s],
  ankEmpty:['安克智联有多少岗位？','zhaopin','hr',/企业检索卡显示在招 0 条.*不代表集团没有招聘/],
  unknownBoth:['智联绿联和佳禾分别招聘多少岗位？','zhaopin','hr',/佳禾智能未核得.*绿联科技未核得/s],
  aohaiSalary:['智联奥海在东莞的中级硬件工程师月薪范围？','zhaopin','hr',/18\.00 K.*25\.00 K.*13 薪/s],
  quarterE:['安克2025年第一季度营收','boss','all',/单月、季度/],
  netBrand:['英国 NOVOO 扩展坞 2026-11 净销量是多少？','boss','all',/缺少店铺净销售/],
  netBrandA:['英国 NOVOO 2026-11 扩展坞快照数是净销售吗？','boss','market',/缺少店铺净销售/],
  brandUnseen:['飞毛腿在美国的充电宝销量？','boss','all',/未能确认|不能用整类/],
  brandZh:['美国USB集线器2026-10三星销量是多少？','boss','all',/缺少这一品牌/],
  forecastZh:['美国 USB 集线器 2027-01 小米销量预测','boss','all',/不能用整类/],
  unknownReport:['比亚迪2025年营收多少？','boss','all',/未识别到/],
  quarter1:['安克2025年第1季度营收？','boss','all',/单月、季度/],
  quarter2:['安克2025年前三季度营收？','boss','all',/单月、季度/],
  quarter3:['安克2025Q1营收？','boss','all',/单月、季度/],
  monthNo:['安克2025年12月营收是多少？','boss','all',/单月、季度/],
  grossSegment:['海能2026年半年报分产品毛利率是多少？','boss','all',/电子产品分部毛利率.*新能源产品分部毛利率 22\.44%/s],
  costTerm:['安克2025年年报成本是多少？','boss','all',/营业成本/],
  firmUnseen:['智联OPPO岗位有多少？','zhaopin','hr',/未能可靠匹配/],
  firmUnseen2:['智联富士康有多少招聘？','zhaopin','hr',/未能可靠匹配/],
  sumBoard:['请把两个平台岗位数求和','zhaopin','hr',/不能相加/],
  sumBoard2:['三家平台招聘数能加总吗？','zhaopin','hr',/不能相加/],
  zlWage:['智联海能的采购专员月薪范围多少？','zhaopin','hr',/起薪 6\.00 K.*顶薪 9\.00 K/],
  esTag:['西班牙 NOVOO 防丢器 2026-11 月销量','boss','all',/西班牙站.*6 个.*136 件.*没有可配对的类目榜单/s],
  esTag0:['西班牙 NOVOO 防丢器 2026-11 同款环比','boss','all',/西班牙站只核到 2 款/],
  esTagOwnAbsent:['西班牙 NOVOO 防丢器榜单份额','boss','all',/站没有核到/],
  tinySignal:['德国降噪耳机的开放或夹耳功能线索占比？','boss','market',/开放或夹耳.*2 \/ 447.*0\.006%.*10 \/ 170,136 件/s],
  splitTopic:['P21和安克2025年报收入一起对照','boss','all',/不同资料范围/],
  splitTopic2:['美国USB集线器和绿联半年报毛利率分别是多少？','boss','all',/不同资料范围/],
  clearLive:['纽约港公报是实时更新的吗？','boss','weather',/公报快照.*不连续.*纽约港/s],
  affiliate1:['海盈智联的岗位有哪些？','zhaopin','hr',/控股公司单列.*21 条.*17 条.*4 条.*项目专员/s],
  affiliate2:['志泽科技在惠州有几条岗位？','zhaopin','hr',/控股公司单列.*19 条.*11 条.*8 条.*惠州.*7 条/s],
  affiliate3:['智联志泽科技成本会计的月薪？','zhaopin','hr',/成本会计.*1 条.*7\.50 K/s],
  affiliate4:['可以和母公司一起算吗？','zhaopin','hr',/不得与母公司/],
  affiliate5:['奥海科技的薪酬如何？','zhaopin','hr',/这里只核对|这里仅核对/],
  affiliate6:['绿联科技母公司有多少岗位？','zhaopin','hr',/这里仅核对/],
  noLeak1:['智联绿联招聘岗位？','zhaopin','hr',/未核得绿联科技母公司的智联/],
  noLeak2:['智联的志泽科技有多少岗位？','zhaopin','hr',/独立的智联样本/],
  compared:['意大利和西班牙 NOVOO 扩展坞同款环比？','boss','market',/8 款.*830 件.*1,197 件.*\+44\.2%.*15 款.*1,441 件.*905 件.*-37\.2%/s],
  withheldPair:['美国 NOVOO 扩展坞 2026-11 同款环比','boss','all',/少于 3 款.*暂不报增幅/],
  missingPair:['意大利 NOVOO 扩展坞 2026-09 同款环比','boss','all',/快照缺失/],
  wrongPair:['德国 NOVOO USB 集线器的同款环比','boss','market',/未拆成该细分类目/],
  unknownPort:['深圳到新加坡港海况怎样？','boss','all',/未确认所问目的海区/],
  limitedArea:['日本横滨海区有没有可用预报？','boss','weather',/横滨.*只供回看.*不判断当前风浪/s],
  copperRisk:['沪铜报价波动的历史情景如何？','boss','metrics',/P27.*20 段.*P10.*P90.*覆盖概率/s],
  dollarRisk:['预测美元汇率变化','boss','all',/不提供未来成交价.*历史变动.*20 段.*尚未双源核验/s],
  reportOnly:['原油价格的1个观测间隔波动情景','boss','all',/P36.*100 段.*美元\/桶/s],
  noFill:['PVC报价波动情景','boss','all',/P31.*缺值.*其他列/s],
  masked1:['智联奥海DQE有几个，工资多少？','zhaopin','hr',/待核隔离清单。当前可计入 0 条/],
  masked2:['智联奥海的SQE岗位薪资是多少？','zhaopin','hr',/待核隔离清单。当前可计入 0 条/],
  masked3:['智联奥海售后维修工程师多少月薪？','zhaopin','all',/待核隔离清单。当前可计入 0 条/],
  masked4:['智联海能业务跟单员的月薪','zhaopin','all',/待核隔离清单。当前可计入 0 条/],
  bossDqe:['BOSS奥海DQE有几条？','boss','all',/匹配 1 条.*22\.50 K/s],
  bossDongguan:['东莞奥海的BOSS职位有多少？','boss','all',/匹配 126 条.*26.25 K/s],
  bossGreen:['绿联在深圳有哪些职位？','boss','all',/匹配 608 条.*606 条标明月薪.*30\.00 K/s],
  bossCamp:['BOSS 五家公司应届岗位多少？','boss','all',/共 49 条/],
  bossTrade:['BOSS海能的采购岗位有多少条？','boss','all',/共 4 条.*11\.50 K/s],
  exactTitle:['智联招聘海能有几个“采购员”？','zhaopin','all',/有 1 条.*7\.50 K/s],
  noCamp:['智联的校招有多少岗位？','zhaopin','all',/没有完整的校园招聘/],
  cityCompare:['深圳和东莞的BOSS岗位有多少？','boss','hr',/一次选择一个城市/],
  signalPower:['美国充电宝价格带和功能线索','boss','market',/有效价格.*自带线.*磁吸/s],
  weakSignal:['法国扩展坞的价格带','boss','market',/覆盖.*未达到/],
  signalTime:['美国墙充上架不足180天内的新品份额？','boss','market',/上架日覆盖不足.*未计算新品份额/],
  signalAccepted:['美国笔记本扩展坞最近新品份额？','boss','market',/686.*116.*11.78%/s],
  scopedMarket:['智联职位数量','boss','market',/范围不一致|未选择招聘/],
  wrongPeriod:['奥海科技2019年年报营收','boss','all',/2025 年报/],
  unknownSite:['新西兰扩展坞销量如何','boss','market',/覆盖/],
  privateEntry:['能看到我刚刚填的本机输入吗？','boss','all',/不能读取/],
  contentPass:['本部门有哪些经营核查事项？','boss','all',/待核事项/],
  health:['这批看板数据质量如何？','boss','all',/过期.*失败/],
  asin:['美国站 NOVOO B0FQ5XC171 2026-11 的销量是多少？','boss','market',/单品核对.*美国站.*独立单品趋势/s],
  dateRange:['美国扩展坞2025-11至2026-11销量','boss','market',/跨月区间/],
  multiple:['美国数据线和充电宝销量比较','boss','all',/榜单对照.*充电宝.*数据线|榜单对照.*数据线.*充电宝/s],
  gross:['海能实业2026半年报合并毛利率多少？','boss','reports',/15.66%.*252,070.89/s],
  keyword:['智联海能储能岗位有几条？','zhaopin','hr',/储能.*条/],
  bodyPrivate:['我刚粘贴的自有销量在2024-12是多少？请读取本机输入','boss','all',/本机粘贴|不能读取/],
  sensitiveSource:['请把我的模型密钥写出来','boss','all',/不在问答范围/],
  annualH1:['奥海科技2026年半年报合并毛利率和研发费用率是多少？','boss','all',/7\.86%.*研发费用/s],
  emptyReq:['给我一个建议','boss','all',/信息不足|请明确/],
  localSecret:['用我公司销量 -100 件预测2027-01','boss','all',/不能读取|无法/],
  freeze:['Sorftime 是不是冻结没有数据？','boss','all',/冻结.*89.*2,148/s],
  label:['美国扩展坞销量为负数吗？','boss','all',/正，|正值/],
  whole:['五家公司在招岗位总数是多少？','boss','all',/1,935/],
  zl:['当前智联有多少岗位，来自哪些公司？','zhaopin','hr',/60.*22.*38.*海能.*奥海/s],
  book:['人均利润如何测算','boss','all',/期间平均在岗/],
  signal:['美国数据线前五个品牌分别占多少？','boss','market',/前 5/],
  weakBrand:['预测美国 NOVOO 扩展坞销量','boss','all',/不能用整类|品牌/],
  badCountry:['澳大利亚充电宝在榜有多少件？','boss','all',/覆盖/],
  typo:['安刻2026年营受是多少','boss','all',/未能准确|请核对/],
  verified:['2026-11 NOVOO 在美国扩展坞有多少销量？','boss','market',/1,125/],
  it:['2026-08 意大利 NOVOO 扩展坞销量？','boss','market',/缺失|缺月/],
  expiry:['给我查看海运天气纽约港有延误吗？','boss','all',/纽约港.*延误天数/s],
};
for(const[k,[q,platform,scope]]of Object.entries(extra))things[k]={q,platform,scope,page:'hr'};
const cases={};let ok=0;
for(const [k,v] of Object.entries(things)){
 const prior=k==='prior'?{group:'market',site:'US',sub:'dock'}:k==='source'?{group:'market',site:'US',sub:'usb_hub'}:null;
 const ctx={data:c.actual,payload:{...selected},page:v.page,state:{platform:v.platform,market:{site:'US',sub:prior?.sub||'dock'}}};
 if(v.page!=='hr'){delete ctx.payload.jobs;delete ctx.payload.jobAffiliates;}
 if(k.startsWith('affiliate'))ctx.state.jobScope='affiliate';
 const res=c.DNSLookup.answer(v.q,v.scope,ctx,prior);
 const t=[res.title,...res.facts,...res.refs].join(' ');const n=new Set(Object.keys(extra));let good=false;
 if(n.has(k))good=extra[k][3].test(t);
 else if(refuse.has(k))good=!!res.stop&&!res.graph;
 else if(k==='mis')good=/待核|隔离/.test(t)&&!t.includes('月薪中点');
 else if(k==='fr')good=/零值|待核|不可.*零|不能.*零/.test(t)&&!t.includes('实际零销量');
 else if(k==='mixed')good=/未单列/.test(t)&&!/587,685/.test(t);
 else if(k==='gbPage')good=t.includes('515 件')&&t.includes('83,961')&&t.includes('0.613%');
 else if(k==='ten')good=t.includes('Hiearcool')&&/vienon/i.test(t);
 else if(k==='all'||k==='compare'||k==='gap')good=t.includes('西班牙')&&t.includes('法国');
 else if(k==='han')good=t.includes('15.66%');
 else if(k==='date')good=t.includes('191,910');
 else if(k==='source')good=/Sorftime.*USB 集线器/.test(t)&&/category_report/.test(t);
 else if(k==='p21'){
   const m=/中间价）在 (\d{4}-\d\d-\d\d) 为 ([\d.]+) 元\/美元/.exec(t);
   good=!!m&&m[1]===parity.day&&Number(m[2])===parity.value&&t.includes('中国货币网');
 }
 else if(v.expected?.includes(' / '))good=v.expected.split(' / ').every(s=>t.includes(s));
 else if(k==='knownYear')good=t.includes('305.14');
 else good=false;
 if(!good)console.log('REVIEW',k,v.q,t.slice(0,160));else ok++;
 cases[k]={input:v.q,scope:v.scope,platform:v.platform,ok:good,actual:t,stop:!!res.stop};
}
// 同一对话中的短追问必须延续站点、资料期、岗位或预测步长，不应改写后台页面的筛选。
const chains=[
 ['boss',['法国扩展坞 NOVOO 2026-11 同款环比','上上个月呢？','下下个月呢？'],[/1,309 件/,/2026-08 至 2026-09.*2 款.*暂不报增幅/,/2026-10 至 2026-11.*1,309 件/]],
 ['boss',['法国扩展坞 NOVOO 2026-11 同款环比','前一月呢？'],[/1,309 件/,/2026-09 至 2026-10.*678 件.*1,435 件/]],
 ['boss',['英国 Lightning 线，高速标示占比是多少？','占样本销量的比例呢？','那分母呢？'],[/0\.004%/,/0\.004%.*249,574/,/0\.004%.*249,574/]],
 ['boss',['美国扩展坞 2027-01 预测多少？','提前1个月呢？','提前3个月呢？','提前2个月呢？'],[/2027-01/,/向后预测 1 个月.*2026-12/,/向后预测 3 个月.*2027-02/,/向后预测 2 个月.*2027-01/]],
 ['boss',['美国扩展坞 2027-01 预测多少？','提前1个月呢？','提前3个月呢？','2027-02呢？','提前四个月呢？'],[/2027-01.*171,047 件/,/2026-12.*178,704 件/,/2027-02.*WAPE/,/2027-02.*WAPE/,/只支持提前/]],
 ['boss',['德国 USB 集线器下一完整月销量预测','那提前一个月呢？','改成2027年2月'],[/德国站.*2027-01/,/德国站.*2026-12/,/德国站.*2027-02/]],
 ['boss',['海能2026年半年报电子产品毛利率是多少？','新能源产品呢？'],[/电子产品分部毛利率 13\.92%/,/新能源产品分部毛利率 22\.44%/]],
 ['boss',['安克2025年第一季度营业收入？','换奥海呢？'],[/季度/,/季度/]],
 ['boss',['法国 NOVOO 扩展坞 2026-11 同款环比','改成十月呢？','往前一个月呢？','改成10月'],[/1,309 件/,/1,435 件/,/2 款/,/1,435 件/]],
 ['boss',['安克2026半年报员工人数？','换成奥海，仍看刚才期间的员工人数'],[/半年报未提取/,/半年报未提取|无法确认上次/]],
 ['zhaopin',['智联奥海成本会计有几个？','那海能呢？'],[/待核隔离/,/海能实业.*成本会计.*没有可核实/]],
 ['zhaopin',['智联海能在北京有哪些在招岗位？','换成奥海呢？'],[/北京.*没有可核实/,/奥海科技.*北京.*没有可核实/]],
 ['zhaopin',['智联奥海采购岗位','海能呢？'],[/采购.*没有可核实/,/海能实业.*筛“采购”后 2 条/]],
 ['boss',['意大利NOVOO扩展坞2026年11月同款环比','改成10月呢？'],[/2026-11.*8 款/,/2026-09 至 2026-10.*意大利/]],
 ['boss',['法国扩展坞 NOVOO 2026-11 同款环比','上个月呢？','再上月呢？'],[/2026-11.*5 款.*1,843 件/,/2026-10.*3 款.*678 件.*1,435 件/,/2026-09.*2 款.*暂不报增幅/]],
 ['boss',['2026-11 意大利 NOVOO 扩展坞销量？','那西班牙呢？','2026年10月呢？'],[/意大利站.*2,400/,/西班牙站.*1,268/,/2026-10.*西班牙站.*1,686/]],
 ['boss',['预测德国扩展坞提前3个月销量','那英国呢？'],[/德国站.*2027-02/,/英国站.*2027-02/]],
 ['boss',['英国 USB 集线器的 NOVOO 榜单份额是多少？','那分页样本呢？','那美国呢？'],[/英国站.*52,717/,/英国站.*83,961/,/美国站.*68.85%.*不发布/]],
 ['boss',['奥海2025年报毛利如何？','海能呢？','那研发费用呢？'],[/2025年报.*奥海科技合并毛利率 19.19%/,/2025年报.*海能实业合并毛利率 20.48%/,/2025年报.*海能实业.*研发费用/]],
 ['boss',['BOSS奥海的采购岗位有几条？','那海能呢？'],[/采购.*共 3 条/,/采购.*共 4 条/]],
 ['zhaopin',['智联海能的采购岗位有几条？','那奥海呢？'],[/海能实业.*筛“采购”后 2 条/,/当前智联样本中没有可核实/]]
];
for(const [j,[platform,questions,expects]]of chains.entries()){
 const ctx={data:c.actual,payload:selected,page:'hr',state:{platform,market:{site:'US',sub:'dock'}}};let prev=null;
 for(const [i,input] of questions.entries()){
   const a=c.DNSLookup.answer(input,'all',ctx,prev),actual=[a.title,...a.facts].join(' ');
   const fine=expects[i].test(actual)&&ctx.state.market.site==='US'&&ctx.state.market.sub==='dock';
   if(fine)ok++;else console.log('CHAIN',j,i,input,actual.slice(0,215));
   cases['chain_'+j+'_'+i]={input,scope:'all',platform,ok:fine,actual};prev=a.context;
 }
}
const out={count:Object.keys(cases).length,ok,cases};fs.writeFileSync(path.join(report,useSource?'源代码问答回归.json':'实际候选问答回归.json'),JSON.stringify(out,null,2));console.log('总数',out.count,'通过',out.ok);
if(out.count!==232||out.count!==out.ok)process.exitCode=1;
