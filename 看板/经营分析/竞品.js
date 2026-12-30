/* Sorftime 逐品牌、逐商品视图。每次只读一个站点的一个类目，不拼接多口径销售额。 */
(function (global) {
  'use strict';
  const {el,put,div,txt,btn,select,anchor,summary,num,table,csv,pct} = global.DNSWorkbenchUI;
  const norm = s => String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
  const OWN = new Set(['novoo','wie']);
  const aliases = {安克:'anker',绿联:'ugreen',倍思:'baseus',贝尔金:'belkin',宏碁:'acer',宏基:'acer',声阔:'soundcore',
    苹果:'apple',戴尔:'dell',三星:'samsung',索尼:'sony',小米:'xiaomi',飞利浦:'philips',罗技:'logitech',漫步者:'edifier',
    联想:'lenovo',威迅:'vention',酷态科:'cuktech',爱沃可:'iwalk',亚马逊自营:'amazon basics',亚马逊倍思:'amazon basics'};
  const term = s => aliases[norm(s)] || norm(s);
  const label = (v, cls='') => el('span',cls,v);
  const int = x => num(x,0);
  const money = (v,z,exact=true) => v>0 ? (z.site==='US'?'$':'')+num(v/100,exact&&z.site!=='JP'?2:0) : '—';
  const unit = z => z.site==='US'?'美元':'币种待核';
  const source = z => z.archived ? '11 月清洗表' : '商品检索';
  const sourceLine = (z,r) => z.archived ? '清洗表第 '+r[8]+' 行' : '商品检索第 '+r[8]+' 页';
  const by = (metric='qty') => (a,b) => (metric==='money'?(b.amount||0)-(a.amount||0):b.units-a.units)
    || b.units-a.units || a.name.localeCompare(b.name,'zh-CN');
  const sortRows = metric => (a,b) => ((metric==='money'?b[5]-a[5]:metric==='price'?b[6]-a[6]:
    metric==='new'?b[7].localeCompare(a[7]):metric==='change'?(b[4]-b[9][0])-(a[4]-a[9][0]):b[4]-a[4])||b[4]-a[4]||a[0].localeCompare(b[0]));
  const cache = new WeakMap();
  function isFocusRow(r,z){
    const t=String(r[3]||'').normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015\u2212]/g,'-'),g=z.group;
    if(g==='tag'){
      if(/hidden camera|bug detector|anti[- ]?spy|camera detector|privacy pen|car gps|magnetic gps|vehicle tracker|みてねみまもり|kartenhalter|airtag[- ]?(?:brieftaschen[- ]?halter|kartenh[üu]lle)|(?:case|cover|holder|sleeve|pouch|keychain|strap|collar)\s+(?:compatible\s+|designed\s+)?(?:for|with)\s+(?:apple\s+)?(?:air ?tag|smart ?tag|tile)|airtag\s+(?:holder|case|keychain|strap)/i.test(t))return false;
      if(/(?:gps\s+tracker\s+for\s+(?:vehicles|cars?|trucks?|dogs?|cats?|pets?)|dog\s+collar|cat\s+collar)/i.test(t)&&!/(?:apple\s+find\s+my|google\s+find\s+hub|find\s+my\s+device|wallet\s+tracker\s+card|bluetooth\s+(?:air\s+)?tracker|bluetooth\s+smart\s+card|item\s+finder)/i.test(t))return false;
      if(/^apple\s+air ?tag\b/i.test(t))return false;
      return /\b(?:(?:wallet|geldb[öo]rsen|brieftaschen|tracker|tracking|locator|finder|smart[\s-]?track|smart[\s-]?tag|air[\s-]?tag|bluetooth|slim)[\s-]+(?:(?:tracker|tracking|locator|finder|smart|gps)[\s-]+)?(?:card|karte|carte|tarjeta|carta)|(?:card|credit[\s-]?card|karte|karten|carte|carta|tarjeta)[\s-]+(?:tracker|tracking|locator|finder|tag|traceur|localisateur|localizzatore|localizador|air[\s-]?tag|di\s+tracciamento)|carte[\s-]+(?:de[\s-]+(?:localisation|suivi)|traceur|ultra[\s-]?fine|air[\s-]?tag)|carta[\s-]+(?:di[\s-]+tracciamento|tracker)|tarjeta[\s-]+(?:de[\s-]+)?(?:localiza\w*|seguimiento|rastreador)|chipolo[\s-]+card|surefind[\s-]+carte|clip\s*\d+\s*&\s*card\s*\d+|tile[\s-]+slim|finetrack[\s-]+slim|trackcard|smarttrack[\s-]+card|eufy[\s-]+(?:security[\s-]+)?smarttrack[\s-]+card|wallet[\s-]+(?:finder|tracker)|kartenfinder|im[\s-]+kartenformat|kreditkartenformat|karte\s+f[üu]r\s+geldbeutel|format\s+carte\s+de\s+cr[ée]dit)\b|紛失防止カード|トラッカー\s*カード|カード型|(?:エアタグ|air\s?tag)\s*カード/i.test(t);
    }
    if(g==='audio'){
      if(/\bwired\b|\bearpods\b|kabelgebunden|mit kabel|\bfilaire|cablati|con\s+(?:il\s+)?cavo|con\s+cable|有線|replacement\s+(?:case|tips?|pads?|earpads?)|charging\s+case\s+only|headphone\s+stand|osha|nrr|earplugs?|gun\s+range/i.test(t))return false;
      if(/neckband|beats\s+flex|wi[- ]?c\d+|nackenband|tour\s+de\s+cou|ネックバンド|sleep\s+(?:headphones|mask|headband|earbuds)|sleepbuds|schlafkopfh[öo]rer|bandeau\s+bluetooth|cuffie\s+per\s+dormire|gaming[- ]?headset|kraken\s+kitty|jbl\s+quantum\s+\d+|beyerdynamic\s+mmx|jabra\s+evolve(?!\d*\s*buds)|poly\s+voyager|\bms\s+teams\b|\buc[- ]?headset\b|\bpc\s+headset\b|call\s*center|trucker|mono\s+headset|bone\s+conduction|knochenschall|骨伝導|openrun|openswim|openmove|opencomm/i.test(t))return false;
      if(/open[- ]?ear|clip[- ]?on|ear[- ]?clip|ear[- ]?cuff|ear[- ]?hook|openfit|aeroclip|aerofit|openfree|oreilles?\s+(?:libres?|ouvert\w*)|オープンイヤー|イヤーカフ|耳掛け|耳かけ/i.test(t))return true;
      const strictInEar=/in[- ]?ear|ear[- ]?buds?|true[- ]?wireless|\btws\b|airpods(?!\s+max)|galaxy\s+buds|freebuds|\bbuds\b|intra[- ]?auriculair|soundform\s+nano|\bliberty\s*\d|\btune\s+(?:flex|beam|buds)|\bwave\s+(?:beam|buds|flex)|\blive\s+(?:beam|buds|flex|pro)|\bvibe\s+(?:beam|buds|flex)|\bp[234]\d?i\b|earfun\s+(?:air|free)|tozo\s+(?:t\d|a\d|nc\d|crystal)|pixel\s+buds|redmi\s+buds|完全ワイヤレス|イヤホン/i.test(t);
      const strongInEar=strictInEar||/ohrh[öo]rer|earphones?/i.test(t);
      const explicitOver=/over[-\s]+ear(?!\s+(?:hook|earbud|ear\s+bud|bud|earphone|fit))|overear|on[-\s]+ear(?!\s+(?:hook|earbud|bud))|airpods\s+max|beats\s+solo(?!\s+buds)|beats\s+studio\s+pro|\bwh[- ]?(?:ch|1000|xb)\w*|\bq20i\b|\bq30\b|\bq31i\b|\bspace\s+(?:one|2|q45)\b|\bjbl\s+(?:tune\s+[567]\d0|live\s+[67]\d0)(?:nc|bt|btnc)?\b|\bjbl\s+(?:tour\s+one|junior\s+\d+)\b|\bsonos\s+ace\b|sennheiser\s+(?:momentum\s+[345](?!.*true\s+wireless)|accentum)|bowers\s*&\s*wilkins\s+px\d|nothing\s+headphone|cmf\s+headphone|earfun\s+wave|tozo\s+ht\d|marshall\s+(?:major|monitor|milton)|fofun\s+nc95|bose\s+quietcomfort(?!.*(?:earbuds?|ecouteurs|auricolari))|kinderkopfh[öo]rer|kopfh[öo]rer\s+(?:f[üu]r\s+)?kinder|kinder\s+kopfh[öo]rer|headphones\s+for\s+kids|kids\s+(?:wireless\s+)?headphones|オーバーイヤー|オンイヤー|ヘッドホン(?!.*イヤホン)/i.test(t);
      if(explicitOver&&!strictInEar)return false;
      if(['over_ear','on_ear','dac','moto','pc_headset','bt_single'].includes(z.sub)&&!strictInEar)return false;
      if(['anc','bluetooth'].includes(z.sub))return strongInEar;
      return true;
    }
    if(g==='cable'){
      if(['hdmi','displayport','dvi','vga','ethernet'].includes(z.sub))return false;
      return !/usb[ -]?c.{0,18}(?:to|a|auf|vers|-)\s*(?:hdmi|hdtv|display\s*port|dp\b|vga|dvi|aux)|printer\s+cable|usb[- ]?b\b|10\s*gigabit\s+ethernet|obd2|cigarette\s+lighter|car\s+phone\s+charger/i.test(t);
    }
    if(g==='charger'){
      if(/druckerpatrone|ink\s+cartridge|charging\s+cart|power\s+strip|surge\s+protector|car\s+charger|power\s?bank/i.test(t))return false;
      if((/3[- ]?in[- ]?1|2[- ]?in[- ]?1.{0,28}(?:watch|magsafe|wireless|foldable)|wireless\s+[23][- ]?in[- ]?1|magnetic\s+wireless\s+charg|wireless\s+charg(?:er|ing)\s+(?:stand|station|pad|dock)|magsafe\s+(?:compatible\s+)?(?:[23][- ]?in[- ]?1|stand|station|pad|dock|charger|foldable)|qi2(?:\.2)?\s+(?:\d{1,2}\s*w\s+)?(?:wireless|magsafe|stand|station|pad|foldable|charger)|charging\s+pad|ladepad|kabellose\s+ladestation|chargeur\s+sans\s+fil|caricatore\s+wireless|cargador\s+inal[áa]mbrico|ワイヤレス充電/i.test(t))&&!/\bwall\s+charger\b|\bgan\s+(?:ii|iii|prime|iv)?\s*\d{2,3}\s*w\b|\b\d{2,3}\s*w\s+gan\b/i.test(t))return false;
      const hasUsbc=/\b(?:usb[- ]?c|usbc|type[- ]?c|typ[- ]?c|gan|power\s+delivery|pd)\b|タイプ\s*c|\b[2-6][- ]?ports?\b|multi[- ]?port/i.test(t);
      const isBarrelProp=/\d[.,]\d\s*[*x×]\s*\d[.,]\d+\s*mm|\b(?:3[.,]0|4[.,]0|4[.,]5|5[.,]5|7[.,]4)\s*mm\b|barrel|round\s+tip|square\s+tip|slim\s+tip|blue\s+tip|blaue\s+spitze|青い先端|\b[tl][- ]?tip\b|\b2t[- ]?tip\b|magsafe\s*[12]\b|(?:charger|adapter|ladekabel|netzteil|ladeger[äa]t|chargeur).{0,35}surface\s+(?:pro|laptop|book|go)|surface\s+(?:pro|laptop|book|go|ladekabel|charger).{0,35}(?:15\s*v\s*4\s*a|charger|adapter|ladekabel|netzteil|ladeger[äa]t|chargeur|65\s*w)/i.test(t);
      const isOemBrand=!hasUsbc&&/(?:for|f[üu]r|pour|per|para|fit\s+for|compatible\s+(?:with|avec|mit)|passend\s+f[üu]r|対応)\s+(?:[a-z0-9./-]+\s+){0,3}(?:hp|dell|lenovo|asus|acer|toshiba|fujitsu|nec)\b.{0,35}(?:pavilion|inspiron|thinkpad|ideapad|latitude|probook|elitebook|vivobook|zenbook|aspire|swift|spin|chromebook|extensa|lifebook|lavie|v14|v15)|(?:lenovo|dell|hp|asus|acer)\s*[.,]?\s*(?:ideapad|inspiron|pavilion|elitebook|probook|vivobook|aspire|swift)|\b(?:16|18|19(?:\.5)?)\s*v\s+\d|\b20\s*v\s+3[.,]25\s*a\b/i.test(t);
      if((isBarrelProp&&!/\bgan\b|multi[- ]?port|\b[2-6][- ]?ports?\b/i.test(t))||isOemBrand)return false;
      return true;
    }
    if(g==='bank'){
      if(z.sub==='power_station')return false;
      return !/power\s+station|jump\s+start|hand\s+warmer|heated\s+(?:vest|jacket)|beheizbar|heizweste|gilet\s+chauffant|gilet\s+riscaldat|chaleco\s+calefact|(?:carrying|hard|silicone|protective|eva)\s+case\s+for/i.test(t);
    }
    if(g==='hub'){
      return !/faceplate\s+for\s+ps5|steam\s+deck|nintendo\s+switch|legion\s+go|zigbee|smart\s+home\s+hub|logi\s+bolt/i.test(t);
    }
    return true;
  }
  function brands(z) {
    if (cache.has(z)) return cache.get(z);
    const result = new Map();
    for(const row of z.rows) {
      const k=norm(row[2]);
      if(!result.has(k)) result.set(k,{key:k,name:row[2],rows:[],units:0,amount:null,covered:0,coveredUnits:0,matched:0,own:OWN.has(k)});
      const b=result.get(k);
      b.rows.push(row); b.units+=row[4];
      if(row[5]>0){b.amount=(b.amount||0)+row[5];b.covered++;b.coveredUnits+=row[4]}
      if(row[9])b.matched++;
    }
    for(const b of result.values()){
      b.volCovPct=b.units?100*b.coveredUnits/b.units:0;
      b.volumeTop=b.rows.slice().sort(sortRows('qty'))[0];
      b.amountTop=b.covered?b.rows.slice().sort(sortRows('money'))[0]:null;
    }
    cache.set(z,result); return result;
  }
  function features(r,z) {
    const raw=r[3], found=[];
    function add(re,fn) {
      const hit=raw.match(re);
      if(hit)found.push(fn?fn(hit):hit[0].replace(/\s+/g,'').toUpperCase());
    }
    if(z.group==='hub'){
      add(/(?<![\d.,])\b([1-9]\d?)\s*[- ]?in[- ]?\s*1\b/i,m=>m[1]+' 合 1');
      if(!found.length) add(/(?<![\d.,])\b([1-9]\d?)[ -]?ports?\b/i,m=>m[1]+' 口');
      add(/\b(?:4K|8K)(?:\s*[@x/]\s*\d{2,3}\s*Hz)?\b/i);
      if(/dual (?:monitor|display)/i.test(raw))found.push('双屏');
      else if(/dual hdmi/i.test(raw))found.push('双 HDMI');
    }
    if(z.group==='bank') add(/\b\d{1,3}(?:[,.]?\d{3})?\s*mAh\b/i);
    if(z.group==='audio'){
      if(/\b(?:ANC|active noise cancel(?:ing|ling|lation)?)\b/i.test(raw))found.push('主动降噪');
      if(/open[- ]ear/i.test(raw))found.push('开放式');
      if(/clip[- ]on|ear clip/i.test(raw))found.push('耳夹式');
      if(/bone conduction/i.test(raw))found.push('骨传导');
      add(/\bBluetooth\s*\d(?:\.\d)?\b/i,m=>m[0].replace(/bluetooth\s*/i,'蓝牙 '));
    }
    if(['cable','charger','bank','hub'].includes(z.group)){
      add(/\b\d{1,4}(?:\.\d+)?\s*W\b/i);
      if(z.group==='cable'){
        add(/\b(?:USB[- ]?[AC]|HDMI|CAT[ -]?[5-8]e?|Thunderbolt\s*[345])\b/i);
        add(/\b\d+(?:\.\d+)?\s*(?:ft|feet|meter|m)\b/i,m=>m[0].toLowerCase());
        add(/\b\d+\s*Gbps\b/i);
      }
      if(/\bGaN\b/i.test(raw)) found.push('GaN');
    }
    if(z.group==='tag'){
      if(/Find My/i.test(raw))found.push('Find My');
      if(/Android/i.test(raw))found.push('Android');
      if(/\bUWB\b/i.test(raw))found.push('UWB');
    }
    add(/(?<![\d.,])\b([1-9]\d*)[- ]?(?:pack|pcs)\b/i,m=>m[1]+' 件装');
    return [...new Set(found)].slice(0,4);
  }
  function productName(r,z) {
    const all=features(r,z);
    const model=r[3].slice(0,66).match(/\b(?:Nano|Prime|MagGo|PowerCore|Nexode|Rev[oO]dok|FineTrack|AirPods(?:\s+Pro)?|[A-Z]{1,5}[-]?\d{2,5}[A-Z]{0,3})\b/);
    const modelName=model&&!/^(?:USB|HDMI|CAT|[WH]\d|PD|QC)/i.test(model[0])?model[0]:'';
    const form=z.group==='hub'?(/docking station|\bdock\b/i.test(r[3])?'扩展坞':/\bhub\b/i.test(r[3])?'集线器':''):'';
    const concise=[[modelName,form].filter(Boolean).join(' '),...all].filter(Boolean).join(' · ');
    if(all.length>=2)return concise;
    return r[3].replace(new RegExp('^'+r[2].replace(/[.*+?^$()|[\]\\]/g,'\\$&')+'[\\s,–-]*','i'),'').slice(0,65)||r[0];
  }
  function bestText(b,z) {
    const q=b.volumeTop, a=b.amountTop;
    const first='走量款 '+productName(q,z)+'，月销 '+int(q[4])+' 件';
    return first+(a?(a[0]===q[0]?'，已知销售额也最高，'+money(a[5],z)+'。':'。已知销售额最高的是 '+productName(a,z)+'，'+money(a[5],z)+'。'):'。该品牌没有可核销售额。');
  }
  function current(data,site,sub) {return data?.nodes.find(n=>n.site===site&&n.sub===sub)}
  function altNode(data,site,group) {
    const list=data.nodes.filter(n=>n.site===site&&!n.archived);
    return list.find(n=>n.group===group&&n.rows.length)||list.find(n=>n.group===group)||list.find(n=>n.rows.length)||list[0];
  }
  function change(v,p) {return v>0&&p>0?(v>p?'+':'')+num((v/p-1)*100,1,'%'):'—'}
  function stamp(z) {return (z.archived?'历史样本 · ':'')+z.date+' 采集'}
  function rankedBoard(z,market,initial='',open=false){
    const sample=market.nodes.find(n=>n.site===z.site&&n.id===z.id)?.top;
    if(!sample?.volume||!z.ranked?.length)return null;
    const box=div('da-stack rv-ranked'),field=el('input','da-input'),slice=div('rv-ranked-list'),status=txt('','rv-small');
    field.type='search';field.value=initial;field.maxLength=90;
    field.placeholder='在榜单中查品牌';field.setAttribute('aria-label','按名称筛选独立榜单');
    const list=()=>{
      const name=term(field.value);
      return name?z.ranked.filter(r=>norm(r[0]).includes(name)):z.ranked;
    };
    const download=btn('导出榜单品牌',()=>csv(z.site+'_'+z.label+'_榜单品牌_'+z.date,
      [['来源','采集日','站点','细类','节点','品牌','预估月销量件','榜内商品数','前百总件数','榜内销量占比%'],
       ...list().map(([name,v,count])=>['Sorftime category_report',z.date,z.site,z.label,z.id,name,v,count,sample.volume,Number((v/sample.volume*100).toFixed(5))])]));
    function render(){
      const rows=list();download.disabled=!rows.length;
      status.textContent='匹配 '+rows.length+' / '+z.ranked.length+' 个品牌，分母固定为同榜 '+int(sample.volume)+' 件。';
      slice.replaceChildren(rows.length?table(['品牌','月销件数','榜内占比','商品数'],rows.map(([n,v,k])=>[n,int(v),pct(v,sample.volume,2),int(k)]),'类目前百报告中有正销量的可识别品牌'):
        txt('前百榜单没有匹配的品牌正值，不能据此记为零。','da-note'));
    }
    field.addEventListener('input',render);render();
    put(box,txt('这份报告仅提供品牌在类目前百商品中的销量。没有逐款量价，不能用于补齐商品检索或推算品牌销售额。'),
      div('da-row',put(el('label','da-field da-grow'),label('榜单品牌'),field),download),status,slice);
    const result=summary('查看前百榜单中的 '+z.ranked.length+' 个可识别品牌',box,open);
    result.classList.add('rv-rank-report');
    return result;
  }
  function sameItems(z,b) {
    const sample=b.rows.filter(r=>r[9]), paired=sample.filter(r=>r[5]&&r[9][1]);
    const sum=(rs,get)=>rs.length?rs.reduce((s,r)=>s+get(r),0):null;
    const amount=sum(paired,r=>r[5]), oldAmount=sum(paired,r=>r[9][1]);
    const units=sum(sample,r=>r[4]),oldUnits=sum(sample,r=>r[9][0]);
    return {sample,paired,amount,oldAmount,units,oldUnits,
      lead:sample.slice().sort((a,b)=>Math.abs(b[4]-b[9][0])-Math.abs(a[4]-a[9][0]))[0]};
  }
  function motion(z,b,link){
    const s=sameItems(z,b);
    if(!z.previous||!s.sample.length)return null;
    const body=div('da-stack'), lead=s.lead, diff=lead[4]-lead[9][0];
    const line=div('rv-motion-link',label(b.name+' · '+int(s.sample.length)+' 款可比，变化最大的是'),
      btn(lead[0],()=>link(lead),'rv-text-link'),label((diff>0?'+':'')+int(diff)+' 件'));
    body.append(line,table(['采集日','同款月销量（件）','同款月销售额（美元）'],[
      [z.previous,int(s.oldUnits),money(s.oldAmount,z)],[z.date,int(s.units),money(s.amount,z)],
      ['两次变化',s.sample.length>=3?change(s.units,s.oldUnits):'样本少',s.paired.length>=3?change(s.amount,s.oldAmount):'样本少']
    ],b.name+' 同款两次观察'),txt('销量只统计两次都有正值的 '+s.sample.length+' 款，销售额仅取其中两次都有金额的 '+s.paired.length+' 款。两次采集相隔 '+Math.round((Date.parse(z.date)-Date.parse(z.previous))/86400000)+' 天，不是自然月环比。','rv-small'));
    return body;
  }
  function rowCsv(z,rows,market,title) {
    const headers=['来源','采集日期','站点','类目','节点','品牌','角色','ASIN','父 ASIN','商品原题','预估月销量（件）','已知预估月销售额','页面价','货币口径','金额状态','上架日期','来源定位','前次采集','前次同款估量','前次同款销售额','前次同款页面价','前次清洗表行号','历史底表','商品链接'];
    csv(title+'_'+z.site+'_'+z.label+'_'+z.date,[headers,...rows.map(r=>[
      'Sorftime · '+source(z),z.date,market.sites[z.site],z.label,z.id,r[2],OWN.has(norm(r[2]))?'自有参照':'竞品',
      r[0],r[1],r[3],r[4],r[5]?r[5]/100:null,r[6]?r[6]/100:null,z.site==='US'?'USD':'检索原值，币种待核，不换算',
      r[10]||'有数值',r[7],sourceLine(z,r),r[9]?z.previous:'',r[9]?.[0],r[9]?.[1]?r[9][1]/100:null,
      r[9]?.[2]?r[9][2]/100:null,r[9]?.[3],r[9]||z.archived?z.book:'','https://'+market.domains[z.site]+'/dp/'+r[0]])]);
  }
  // 看板和对话复用同一张对照表。条长只表示两者预估量的相对大小，金额不补值。
  function rollup(b){
    return {name:b.name,units:b.units,amount:b.amount,covered:b.covered,count:b.rows.length,best:b.volumeTop[4]};
  }
  function comparison(z,first,second){
    const [more,less]=first.units>=second.units?[first,second]:[second,first];
    const diff=more.units-less.units;
    const panel=div('dv-compare');
    const verdict=el('p','dv-answer');
    if(diff)verdict.append(more.name+' 预估月销量比 '+less.name+' 多 ',el('b','',int(diff)+' 件'));
    else verdict.textContent='两品牌在当前样本的预估月销量相同';
    const labels=div('dv-head',label('品牌'),label('预估月销量（件）'),label('已知月销售额'+(z.site==='US'?'（美元）':'（原值）')));
    panel.append(verdict,labels);
    for(const b of [first,second]){
      const fill=el('i');fill.style.width=(100*b.units/Math.max(1,more.units))+'%';
      const bar=div('dv-rail',fill);bar.setAttribute('aria-hidden','true');
      const volume=div('dv-qty rv-measure',bar,el('strong','',int(b.units)+' 件'));
      const revenue=div('dv-amount rv-measure',el('strong','',money(b.amount,z)),el('small','',int(b.covered)+' / '+int(b.count)+' 款有金额'));
      panel.append(div('dv-line',div('dv-company',el('b','',b.name),el('small','',int(b.count)+' 款')),volume,revenue));
    }
    const unpriced=[first,second].filter(b=>b.covered<b.count);
    const guard=unpriced.length?unpriced.map(b=>b.name+' 有 '+int(b.count-b.covered)+' 款缺金额').join('，')+'，不比较总销售额差距。':
      z.site!=='US'?'销售额币种待核，仅列原值。':first.amount===second.amount?'样本销售额相同。':(first.amount>second.amount?first.name:second.name)+' 的已知月销售额高出 '+money(Math.abs(first.amount-second.amount),z)+'。';
    const focus='各品牌最畅销的一款占其样本销量的比例为 '+first.name+' '+pct(first.best,first.units,1)+'、'+second.name+' '+pct(second.best,second.units,1)+'。';
    panel.append(div('dv-boundary',el('span','',guard),el('span','',focus)));
    return panel;
  }
  // 按可见筛选取数，防止品牌中的空格、连字符或特殊字符被自然语言分词拆开。
  const detailSelections=new WeakMap();
  function selection(ctx){
    const root=document.querySelector('#dns-workbench[data-tool="market"] [data-view="rivals"] .rv-shell');
    const panel=root?.querySelector('.rv-body');
    if(!panel?.querySelector('.rv-detail')||ctx.state.platform==='zhaopin')return null;
    const [site,sub]=root.dataset.node.split('/'),z=current(ctx.data._rivals,site,sub);
    if(!z)return null;
    const slice=detailSelections.get(panel);
    if(!slice||!slice.rows.length)return null;
    const source=slice.restricted?brands({rows:slice.rows}):brands(z);
    const list=[panel.dataset.brand,panel.dataset.compare].filter(Boolean).map(k=>source.get(k)).filter(Boolean);
    if(!list.length)return null;
    const keys=list.map(b=>b.key);
    const category=ctx.payload.market.sites[site]+z.label,names=list.map(b=>b.name).join(' 和 ');
    const row=slice.restricted&&slice.rows.length===1?slice.rows[0]:null;
    const note=row?'商品 '+row[0]:slice.restricted?'当前筛选的 '+slice.rows.length+' 款（'+slice.scope+'）':'';
    return {z,keys,list,row,slice,note,label:[category,names,note].filter(Boolean).join(' · '),
      question:category+' '+names+(note?' '+note:'')+' 的销量与销售额？'};
  }
  function rivals(root,ctx,pick) {
    const db=ctx.data._rivals, state=ctx.state.market, market=ctx.payload.market;
    if(!db||db.asOf!==market.asOf){
      root.append(txt('本版未附同批商品明细，请核对资料版本。可查看独立的榜单报告。','da-alert'),btn('看榜单份额',()=>pick('brand')));return;
    }
    const st=state.rivalUI||(state.rivalUI={metric:'qty',sort:'qty',page:1,brand:'',other:'',filter:'',query:'',listPage:0});
    let z=current(db,state.site,state.archiveSub||state.sub);
    if(!z){root.append(txt('这个站点没有对应的商品检索。','da-alert'),btn('查看 NOVOO 月样本',()=>pick('own')));return}
    const shell=div('rv-shell'), filters=div('rv-filters'), body=div('rv-body'), live=el('div','da-hidden');
    live.setAttribute('aria-live','polite');
    const changeFilter=btn('',()=>{
      const next=changeFilter.getAttribute('aria-expanded')!=='true';
      changeFilter.setAttribute('aria-expanded',String(next));st.filtersOpen=next;
    },'rv-edit-filters');
    const currentScope=el('strong'),modify=el('span','','筛选与导出');
    filters.id='rv-filter-fields';changeFilter.setAttribute('aria-controls',filters.id);
    changeFilter.setAttribute('aria-expanded',String(!!st.filtersOpen));
    filters.addEventListener('focusin',()=>{
      st.filtersOpen=true;changeFilter.setAttribute('aria-expanded','true');
    });
    changeFilter.append(currentScope,modify);
    shell.dataset.rivalView='';put(shell,changeFilter,filters,body,live);root.append(shell);
    function chooseNode(n, keep=false) {
      if(!n)return;
      z=n;state.site=z.site; state.archiveSub=z.archived?z.sub:'';
      state.sub=z.archived?altNode(db,z.site,z.group).sub:z.sub;
      Object.assign(st,{other:'',brand:keep?st.brand:'',requested:keep?st.brand:'',filter:'',query:'',page:1,listPage:0,sort:st.metric,linkAsin:''});
      draw();
    }
    function returnFocus(selector) {
      const e=shell.querySelector(selector);if(e)e.focus({preventScroll:true});
    }
    function draw(){
      const list=db.nodes.filter(n=>n.site===z.site);
      const categories=Object.entries(market.groups).filter(([g])=>list.some(n=>n.group===g));
      const options=list.filter(n=>n.group===z.group).map(n=>[n.sub,n.label+(n.archived?'（11 月）':'')]);
      const site=select('站点',Object.entries(market.sites),z.site,v=>{
        const same=current(db,v,z.sub);
        chooseNode(same||altNode(db,v,z.group),!!same);returnFocus('#rv-site');
        if(!same)filters.append(txt('新站点没有原细类，已切到'+z.label+'。','rv-caution'));
      },'rv-site');
      const group=select('品类',categories,z.group,v=>{
        chooseNode(altNode(db,z.site,v));returnFocus('#rv-group');
      },'rv-group');
      const sub=select('细类',options,z.sub,v=>{chooseNode(current(db,z.site,v));returnFocus('#rv-sub')},'rv-sub');
      const find=el('input','da-input');find.type='search';find.id='rv-find';find.value=st.query;
      find.placeholder='品牌、ASIN 或标题词';find.autocomplete='off';find.maxLength=100;
      const field=put(el('label','da-field rv-find'),label('找品牌或商品'),find);
      find.addEventListener('input',()=>{st.query=find.value;st.listPage=0;st.page=1;st.filter='';paint(true)});
      find.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();body.querySelector('.rv-brand')?.click()}});
      const exportButton=btn('导出本类商品',()=>rowCsv(z,z.rows,market,'类目商品'),'da-button rv-download');
      exportButton.disabled=!z.rows.length;
      filters.replaceChildren(site,group,sub,field,exportButton);
      shell.dataset.node=z.site+'/'+z.sub;
      if(st.node!==shell.dataset.node){
        st.node=shell.dataset.node;
        if(!st.linkAsin&&!st.route){st.page=1;st.query='';find.value='';st.filter='';st.other='';st.listPage=0}
      }
      if(st.linkAsin){
        const r=z.rows.find(a=>a[0]===st.linkAsin);
        if(r){st.brand=norm(r[2]);st.query=r[0];find.value=st.query;st.page=1;st.filter='';st.other=''}
        else{st.query=st.linkAsin;find.value=st.query}
      }
      paint();st.route=false;st.linkAsin='';
    }
    function paint(searching=false) {
      detailSelections.delete(body);body.replaceChildren();
      const index=brands(z), raw=[...index.values()], all=raw.filter(b=>!b.own).sort(by(st.metric));
      const own=raw.filter(b=>b.own), wanted=term(st.query);
      const exactBrand=index.has(wanted);
      const matches=(r)=>!wanted||(exactBrand?norm(r[2])===wanted:
        norm(r[2]).includes(wanted)||norm(r[0]).includes(wanted)||norm(r[1]).includes(wanted)||norm(r[3]).includes(wanted));
      const filtered=all.filter(b=>!wanted||b.rows.some(matches));
      const focalOwn=own.filter(b=>!wanted||b.rows.some(matches));
      const visible=[...filtered,...focalOwn];
      const prev=st.brand;
      if(!visible.some(b=>b.key===st.brand))st.brand=visible[0]?.key||'';
      if(!index.has(st.other)||st.other===st.brand||searching||prev!==st.brand)st.other='';
      const selected=index.get(st.brand), right=index.get(st.other), a=z.audit;
      body.dataset.brand=st.brand;body.dataset.compare=st.other;
      const prefix=market.sites[z.site]+' · '+z.label;
      currentScope.textContent=prefix+(st.query?' / '+st.query:'');
      function profile(name, asin=''){
        const rows=[];
        for(const n of db.nodes){
          if(n.site!==z.site||n===z)continue;
          const b=asin?null:brands(n).get(name);
          const p=asin&&n.rows.find(r=>norm(r[0])===asin);
          if(!p&&!b)continue;
          const selectNode=btn(n.label,()=>{
            Object.assign(st,{brand:p?norm(p[2]):name,route:true,other:'',requested:'',filter:'',query:'',linkAsin:p?p[0]:'',page:1,listPage:0,sort:st.metric});
            z=n;state.site=z.site;state.archiveSub=z.archived?z.sub:'';
            state.sub=z.archived?altNode(db,z.site,z.group).sub:z.sub;
            draw();shell.scrollIntoView({block:'start'});returnFocus('#rv-find');
          },'da-link');
          rows.push([selectNode,n.date,p?'1':int(b.rows.length),int(p?p[4]:b.units),money(p?p[5]:b.amount,n),p?(p[5]?'1 / 1':'0 / 1'):b.covered+' / '+b.rows.length]);
        }
        if(!rows.length)return null;
        return div('da-stack',txt('同站点逐类查看。相邻类目可能包含同一父体，11 月补充类目使用独立底表，各行不能相加。'),
          table(['细类','采集日','款数','月销量','已知月销售额'+(z.site==='US'?'（美元）':'（原值）'),'金额覆盖'],rows,'本站同品牌其他细类'));
      }
      const meta=div('rv-meta',label(prefix,'rv-scope'),label(stamp(z)),label('Sorftime 预估月销量及销售额'),a.shown?label(unit(z)+' · '+int(a.withAmount)+' / '+int(a.shown)+' 款有金额'):null);
      body.append(meta);
      if(z.archived)body.append(txt('这个细类只收录了 '+z.date+' 的美国站清洗表，未并入 12 月快照。','rv-caution'));
      if(z.site!=='US'&&a.shown)body.append(txt('商品接口统一标注 USD，与站点口径存在疑点。价格和销售额显示原值，币种待核，不换算。'+(z.ext.length?'下方另有标明 '+market.currency[z.site]+' 的独立品牌报告。':''),'rv-caution'));
      if(!z.archived&&a.shown&&(a.eligible<20||a.eligible/a.parents<.8||!a.eligible)){
        body.append(txt('仅 '+int(a.eligible||0)+' / '+int(a.parents)+' 个父体有可用销量。样本覆盖不足，只能核对已收录商品，不能推断全类排名或份额。','rv-caution'));
        if(z.ranked?.length&&selected){
          const refs=z.ranked.filter(r=>!OWN.has(norm(r[0]))).slice(0,3);
          const jump=btn('核对独立榜单',()=>pick('brand',true),'da-link');
          body.append(div('rv-independent',label('前百榜单另报'),label(refs.map(r=>r[0]+' '+int(r[1])+' 件').join('，')),jump));
        }
      }
      const mismatch=st.requested&&st.requested!==st.brand;
      if(mismatch)body.append(txt('当前样本未找到 '+st.requested+'，以下展示可核对的其他品牌。','rv-caution'));
      st.requested='';
      if(!z.rows.length||!selected){
        const empty=div('rv-empty',el('strong','',!z.rows.length?'没有能归到品牌的正销量样本':'当前细类没有匹配的商品'),
          txt(!z.rows.length?'缺失不等于零销量。可以查看该站点的独立榜单，或选择其他站点。':'请检查品牌拼写，或切换站点、细类后再查。'));
        const elsewhere=wanted&&profile(wanted,/^[a-z0-9]{10}$/.test(wanted)?wanted:'');
        if(elsewhere)empty.append(el('strong','','在本站其他细类找到 “'+st.query+'”'),elsewhere);
        if(z.rows.length||wanted)empty.append(btn('清空搜索',()=>{st.query='';draw();returnFocus('#rv-find')}));
        const reportMatch=z.ranked?.some(r=>norm(r[0]).includes(wanted));
        if(!z.archived&&(!z.rows.length||reportMatch)){
          const panel=rankedBoard(z,market,st.query,true);
          if(panel)empty.append(panel);
        }
        body.append(empty);evidence(body,z,market);live.textContent='没有匹配的商品';return;
      }
      const grid=div('rv-grid'),rail=div('rv-rail'),detail=div('rv-detail');
      const toggleBrands=btn('',()=>{
        const next=toggleBrands.getAttribute('aria-expanded')!=='true';
        st.brandListOpen=next;toggleBrands.setAttribute('aria-expanded',String(next));
      },'rv-choose');
      toggleBrands.append(label('切换品牌'),el('strong','',selected.name),label(int(filtered.length)+' 个竞品'));
      toggleBrands.setAttribute('aria-expanded',String(!!st.brandListOpen));
      rail.id='rv-brand-options';toggleBrands.setAttribute('aria-controls',rail.id);
      grid.append(toggleBrands,rail,detail);body.append(grid);
      const sortgroup=div('rv-switch');
      sortgroup.setAttribute('role','group');sortgroup.setAttribute('aria-label','品牌排序依据');
      for(const [k,name] of [['qty','按销量'],['money','按已知销售额']]){
        const b=btn(name,()=>{st.metric=st.sort=k;st.page=1;st.listPage=0;st.filter='';paint();returnFocus('[data-rv-rank="'+k+'"]')},'rv-metric');
        b.dataset.rvRank=k;b.setAttribute('aria-pressed',String(k===st.metric));sortgroup.append(b);
      }
      const railtop=div('rv-rail-top',el('h3','','竞品品牌'),label(int(filtered.length)+' 个'));
      rail.append(railtop,sortgroup);
      const nPer=7, nPages=Math.max(1,Math.ceil(filtered.length/nPer));
      const pos=filtered.findIndex(b=>b===selected);
      if(!st.paging&&pos>=0)st.listPage=Math.floor(pos/nPer);
      st.paging=false;st.listPage=Math.max(0,Math.min(st.listPage,nPages-1));
      const max=Math.max(1, ...all.map(b=>st.metric==='money'?b.amount||0:b.units));
      const renderBrand=(b,i,ref=false)=>{
        const value=st.metric==='money'?b.amount:b.units;
        const active=b===selected;
        const line=btn('',()=>{
          if(st.brand===b.key&&st.other){st.other=''}
          if(b.key===st.other)st.other=st.brand;
          st.brand=b.key;st.page=1;st.filter='';st.brandListOpen=false;paint();
          returnFocus('.rv-brand[aria-pressed="true"]');
          if(matchMedia('(max-width:740px)').matches)shell.querySelector('.rv-detail')?.scrollIntoView({block:'start'});
        },'rv-brand'+(ref?' rv-ref':''));
        line.dataset.rival=b.key;line.setAttribute('aria-pressed',String(active));
        const bar=el('i','rv-bar');bar.style.width=Math.min(100,(value||0)/max*100)+'%';
        const name=label(b.name,'rv-bname');name.title=b.name;
        const val=label(st.metric==='money'?money(value,z,false)+(b.covered<b.rows.length&&value?'*':''):int(value)+' 件','rv-bval');
        put(line,div('rv-bline',name,val),div('rv-track',bar));
        return line;
      };
      const short=filtered.slice(st.listPage*nPer,(st.listPage+1)*nPer);
      const listing=div('rv-list',...short.map((b,i)=>renderBrand(b,st.listPage*nPer+i)));
      rail.append(listing);
      if(nPages>1)rail.append(pager(st.listPage+1,nPages,v=>{st.listPage=v-1;st.paging=true;paint();returnFocus('.rv-list .rv-brand')},'品牌'));
      if(focalOwn.length){
        rail.append(label('自有品牌参照','rv-ref-label'),...focalOwn.map(b=>renderBrand(b,0,true)));
      }
      if(st.metric==='money'){
        const lowCov=all.slice(0,7).filter(b=>b.volCovPct<70);
        rail.append(txt('* 只合计有金额的商品。'+(lowCov.length?'头部有 '+lowCov.length+' 个品牌按量加权金额覆盖不足 70%，销额排名易低估。':''),'rv-small'));
      }
      const compare=select('同类对照',[['','选择另一品牌'],...[...own,...all].filter(b=>b!==selected).map(b=>[b.key,b.name+(b.own?'（自有）':'')])],st.other,k=>{
        st.other=k;st.page=1;st.filter='';paint();returnFocus('#rv-vs');
      },'rv-vs');
      const ask=btn('问这组数据',()=>{
        const current=selection(ctx);
        if(current)ctx.ask('market',current.question);
      },'rv-ask');
      ask.title='将当前站点、细类和品牌填入对话，确认后发送';
      const top=div('rv-title',el('h3','',right?'品牌对照':selected.name),ask,compare);
      detail.append(top);
      if(right){
        detail.append(div('rv-pair',comparison(z,rollup(selected),rollup(right))));
      }else{
        const headline=div('rv-totals'),b=selected;
        const count=label(int(b.rows.length)+' 款','rv-count');
        const coverage=int(b.covered)+' / '+int(b.rows.length)+' 款有金额（按量覆盖 '+num(b.volCovPct,1,'%')+'）';
        const values=div('rv-measures',
          div('rv-measure',label('预估月销量'),el('strong','',int(b.units)+' 件')),
          div('rv-measure',label('已知月销售额'+(z.site==='US'?'（美元）':'（原值）')),el('strong','',money(b.amount,z))));
        const h=div('rv-total',div('rv-tname',count,label(coverage)),values);
        headline.append(h);detail.append(headline);
        if(b.units>0&&b.volCovPct<70)detail.append(txt('按销量加权的金额覆盖率仅 '+num(b.volCovPct,1,'%')+'（低于 70%），已知月销售额存在显著低估，不宜据此直接横向比较销售额排名。','rv-caution'));
        const otherNodes=profile(selected.key);
        if(otherNodes){
          const jump=summary('同品牌其他细类 · '+selected.name,otherNodes);
          jump.classList.add('rv-profile');detail.append(jump);
        }
      }
      if(!right){
        const lead=div('rv-observation');
        const q=selected.volumeTop, a=selected.amountTop;
        const jump=(r,tag)=>{
          const link=btn(productName(r,z),()=>{st.query=r[0];st.page=1;st.filter='';st.linkAsin=r[0];draw();returnFocus('.rv-item summary')},'rv-text-link');
          link.title=r[0]+' · '+r[3];link.setAttribute('aria-label',tag+' '+r[0]+' '+productName(r,z));return link;
        };
        lead.append(label('走量款','rv-lead-key'),jump(q,'走量款'),label(int(q[4])+' 件 · '+pct(q[4],selected.units,1)));
        if(a&&a!==q)lead.append(label('销额最高','rv-lead-key'),jump(a,'已知销售额最高款'),label(money(a[5],z)));
        else if(a)lead.append(label('该款已知销售额也最高，'+money(a[5],z)+'。','rv-lead-same'));
        else lead.append(label('暂无可核销售额','rv-lead-same'));
        detail.append(lead);
      }
      const set=[selected,right].filter(Boolean);
      if(z.previous&&set.some(b=>b.matched)){
        const inside=div('da-stack');
        for(const b of set){
          const panel=motion(z,b,r=>{
            Object.assign(st,{other:'',brand:b.key,linkAsin:r[0],query:r[0],page:1,sort:'qty',filter:''});
            draw();returnFocus('.rv-item summary');
            shell.querySelector('.rv-item')?.scrollIntoView({block:'center'});
          });
          if(panel)inside.append(panel);
        }
        const toggle=summary('同款变化 · '+z.previous.slice(5).replace('-','/')+' 至 '+z.date.slice(5).replace('-','/')+'　'+set.map(b=>b.name+' '+b.matched+' 款').join(' / '),inside);
        toggle.classList.add('rv-motion');detail.append(toggle);
      }
      let products=set.flatMap(b=>b.rows).filter(r=>!wanted||matches(r)||!!right);
      const options=[['qty','月销量从高到低'],['money','销售额从高到低'],['price','价格从高到低'],['new','上架日期从新到旧']];
      if(z.previous)options.push(['change','同款销量增量']);
      if(!options.some(([k])=>k===st.sort))st.sort=st.metric;
      const sort=select('商品排序',options,st.sort,k=>{st.sort=k;st.page=1;paint();returnFocus('#rv-sort')},'rv-sort');
      const filters=[['','全部商品'],['focus','仅聚焦纯净形态'],['amount','仅有销售额'],['new','近 180 天上架']];
      if(z.previous)filters.push(['match','两次均有销量']);
      if(!filters.some(([k])=>k===st.filter))st.filter='';
      const filter=select('商品范围',filters,st.filter,k=>{st.filter=k;st.page=1;paint();returnFocus('#rv-filter')},'rv-filter');
      products=products.filter(r=>(st.sort!=='change'||r[9])&&(!st.filter||st.filter==='focus'&&isFocusRow(r,z)||st.filter==='amount'&&r[5]||st.filter==='new'&&global.DNSLocalFacts.recent(r,z)||st.filter==='match'&&r[9])).sort(sortRows(st.sort));
      // 问答和导出使用筛选后的全部行，与翻页无关。关键词本身不进入发给模型的摘要。
      const criteria=[];
      if(wanted&&!exactBrand&&!right)criteria.push('匹配搜索条件');
      if(st.filter)criteria.push(filters.find(([key])=>key===st.filter)[1]);
      if(st.sort==='change'&&st.filter!=='match')criteria.push('两次均有销量');
      const restricted=!!criteria.length;
      detailSelections.set(body,{rows:products,restricted,scope:criteria.join('、')});
      ask.disabled=!products.length;
      ask.title=!products.length?'没有命中商品，请调整筛选':restricted?'询问当前明细的 '+products.length+' 款商品，含所有分页':'询问所选品牌的全部商品';
      if(restricted){
        ask.textContent=products.length===1?'问这款商品':'问筛选结果';
        ask.setAttribute('aria-label',ask.textContent+'，共 '+products.length+' 款');
      }
      const download=btn('导出明细',()=>rowCsv(z,products,market,set.map(b=>b.name).join('_')),'rv-export');
      download.disabled=!products.length;download.id='rv-export';
      detail.append(div('rv-actions',el('h4','','商品明细 · '+int(products.length)+' 款'),filter,sort,download));
      if(restricted){
        const units=products.reduce((sum,r)=>sum+r[4],0),priced=products.filter(r=>r[5]>0);
        const total=priced.reduce((sum,r)=>sum+r[5],0);
        const summary=products.length?'筛选后 '+int(products.length)+' 款合计预估月销 '+int(units)+' 件。'+
          (priced.length?int(priced.length)+' 款有金额，已知月销售额 '+money(total,z)+'。':'没有可核对的销售额。'):'当前筛选没有命中商品。';
        const reset=btn('重置筛选',()=>{
          st.query='';st.filter='';st.sort=st.metric;st.page=1;st.listPage=0;
          const findInput=shell.querySelector('#rv-find');
          if(findInput)findInput.value='';
          paint();
          returnFocus('#rv-find');
        },'rv-reset-filter');
        detail.append(div('rv-filter-total',el('span','',summary+' 上方品牌汇总仍含全部商品。'),reset));
      }
      if(st.filter==='new'||st.sort==='new')detail.append(txt('上架日按第三方记录，缺失日期不计入新品，不能据此认定正式发布日期。','rv-small'));
      if(st.sort==='change'||st.filter==='match')detail.append(txt('仅比较 '+z.previous+' 与 '+z.date+' 同一站点、细类、品牌、ASIN 和父体的商品。间隔不等于一个自然月。','rv-small'));
      const pageSize=6;
      const maxPage=Math.max(1,Math.ceil(products.length/pageSize));st.page=Math.max(1,Math.min(st.page,maxPage));
      const list=div('rv-items');list.setAttribute('aria-label','商品月销量与销售额');list.setAttribute('role','list');
      if(products.length) {
        const col=div('rv-item-head',label('商品 / ASIN'),label('月销量（件）'),label('月销售额'),label('页面价'));
        detail.append(col);
        for(const r of products.slice((st.page-1)*pageSize,st.page*pageSize)){
          const other=right&&norm(r[2])===right.key;
          const item=el('details','rv-item'+(other?' rv-alt':''));item.dataset.rvAsin=r[0];item.setAttribute('role','listitem');
          const name=el('strong','rv-name',productName(r,z));name.title=r[3];
          const info=div('rv-desc',name,div('rv-code',right?label(r[2],'rv-tag'):null,label(r[0]),r[9]?label('有前次记录','rv-prev'):null));
          const value=(tag,v,css)=>div('rv-value '+css,label(tag,'rv-mobile-key'),el('strong','',v));
          const values=put(el('summary','rv-line'),info,value('月销量（件）',int(r[4]),'rv-vqty'),
            value('月销售额',r[5]?money(r[5],z):'待核','rv-vmoney'),value('页面价',money(r[6],z),'rv-vprice'));
          if(st.sort==='change'||st.filter==='match')values.querySelector('.rv-vqty').append(label(change(r[4],r[9][0]),'rv-delta'));
          const proof=div('rv-proof',txt(r[3]||'原始标题缺失','rv-original'),
            div('rv-sources',label(r[2]),label('父体 '+(r[1]||'未单列')),label('上架日 '+(r[7]||'待核')),
              label('节点 '+z.id+' · '+sourceLine(z,r)),anchor('查看 Amazon 商品 ↗','https://'+market.domains[z.site]+'/dp/'+r[0])));
          if(r[10])proof.append(txt('销售额未计入，原因是'+r[10]+'。没有用页面价格乘销量补值。','rv-caution'));
          if(r[9]){
            const p=r[9];
            proof.append(table(['观察日期','预估月销量','已知月销售额','页面价'],[
              [z.previous,int(p[0]),money(p[1],z),money(p[2],z)],[z.date,int(r[4]),money(r[5],z),money(r[6],z)],
              ['两次变化',change(r[4],p[0]),change(r[5],p[1]),change(r[6],p[2])]],'同款两次快照变化'),
              txt('旧记录来自《'+z.book+'》清洗表第 '+p[3]+' 行。同款快照变化不等于自然月环比，无法分离促销、套装和库存影响。','rv-small'));
          }else if(z.previous)proof.append(txt('前次清洗表中没有匹配的同父同款正销量样本。','rv-small'));
          if(z.archived)proof.append(txt('底表《'+z.book+'》 · 去除无关品类后数据。','rv-small'));
          put(item,values,proof);if(st.linkAsin===r[0]||wanted===norm(r[0]))item.open=true;
          list.append(item);
        }
      }else list.append(txt('没有符合条件的商品。可选择“全部商品”或按销量排序。','rv-caution'));
      detail.append(list);
      if(maxPage>1)detail.append(pager(st.page,maxPage,v=>{st.page=v;paint();returnFocus('.rv-item summary')},'商品'));
      detail.append(txt('点开商品查看原题、上架日与来源。规格取自标题，销售额只合计有值款，未扣除退货或渠道费用。','rv-small'));
      evidence(body,z,market);
      live.textContent=prefix+'，'+filtered.length+' 个竞品品牌，当前 '+selected.name+'，'+products.length+' 款商品。';
    }
    draw();
  }
  function pager(p,total,go,what){
    const prev=btn('上一页',()=>go(p-1),'rv-pg'),next=btn('下一页',()=>go(p+1),'rv-pg');
    prev.disabled=p===1;next.disabled=p===total;prev.setAttribute('aria-label',what+'上一页');next.setAttribute('aria-label',what+'下一页');
    return div('rv-pager',prev,label(p+' / '+total),next);
  }
  function evidence(root,z,m){
    const a=z.audit;
    if(z.ext.length){
      const c=m.currency[z.site];
      root.append(summary('独立核对 · 扩展商品池的头部品牌（'+c+'）',div('da-stack',
        txt('另一份 Sorftime 扩展报告明确标注了币种。其选品池和更新时间不同，不能与上方逐款结果相加或相除。'),
        table(['报告中的品牌','商品数','预估月销量（件）','预估月销售额（'+c+'）'],z.ext.map(r=>[r[0],int(r[3]),int(r[1]),r[2]?num(r[2]/100,2):'—']),'扩展商品池原报品牌'))));
    }
    const focusRows=z.rows.filter(r=>isFocusRow(r,z));
    const focusUnits=focusRows.reduce((s,r)=>s+r[4],0),totalUnits=z.rows.reduce((s,r)=>s+r[4],0);
    const focusNote=z.rows.length?'纯度参考（无损标注，原表对账行数不变）：本细类聚焦纯净形态约 '+int(focusRows.length)+' / '+int(z.rows.length)+' 款（'+pct(focusRows.length,z.rows.length,1)+'），占本细类销量 '+pct(focusUnits,totalUnits,1)+'；可在“商品范围”切换“仅聚焦纯净形态”过滤杂项。':'';
    root.append(summary('样本范围、排除原因与来源',div('da-stack',
      txt((z.archived?'取自《'+z.book+'》中“去除无关品类后数据”工作表。':'Sorftime 商品检索共 '+int(z.pages)+' 页。')+'共 '+int(a.raw)+' 行，去重后 '+int(a.parents)+' 个父体，'+int(a.held||0)+' 个重复或冲突组、'+int(a.missing||0)+' 个无正销量组及 '+int(a.unattributed||0)+' 个品牌不明确的商品未进入品牌表。'),
      focusNote?txt(focusNote):null,
      txt('展示 '+int(a.shown)+' 款，'+int(a.withAmount)+' 款有可用金额。无正金额 '+int(a['缺额']||0)+' 款，负码 '+int(a['负码']||0)+' 款，金额异常或冲突 '+int((a['金额存疑']||0)+(a['版本冲突']||0))+' 款。不同类目可能出现同一商品，请勿相加。'),
      txt('按商品品牌分组，仅归并大小写和空格。子品牌与上市公司不合并，NOVOO 和 WIE 单独作为参照。商品检索、榜单前百、扩展池与店铺实绩口径各自独立。'),
      div('da-row',label('Amazon '+z.site+' · '+z.id),anchor('查看站内类目 ↗','https://'+m.domains[z.site]+'/b?node='+z.id),anchor('Sorftime ↗',m.provider)))));
  }
  global.DNSRivals=Object.freeze({mount:rivals,brands,current,productName,bestText,money,norm,term,by,unit,sortRows,sameItems,rankedBoard,rowCsv,comparison,selection,rollup});
})(window);


/* 和交互表共用品牌分组与排除口径。只处理明确的单一站点/商品快照问题。 */
(function(global){
  'use strict';
  const R=global.DNSRivals,{num}=global.DNSWorkbenchUI;
  const extras=[[/HDMI\s*(?:视频)?线/i,'hdmi'],[/DisplayPort|DP\s*(?:视频)?线/i,'displayport'],[/DVI\s*(?:视频)?线/i,'dvi'],
    [/VGA\s*(?:视频)?线/i,'vga'],[/网线|以太网线/i,'ethernet'],[/电脑耳麦/,'pc_headset'],[/单耳蓝牙耳机/,'bt_single'],
    [/骑行蓝牙耳机/,'moto'],[/耳放|解码器/,'dac'],[/户外电源站/,'power_station']];
  const stop=(why,how='请指定一个站点、细类和商品品牌。')=>({title:'竞品样本范围待确认',facts:[why,how],refs:[],stop:true,action:['market','rivals','打开竞品销售']});
  function evaluate(q,ctx,prior,sites,matched,names,explicit) {
    const db=ctx.data._rivals;
    if(!db)return null;
    const isFollow=prior?.rivalBrands?.length&&q.length<38&&(
      /^(?:那|它们?|他们|这个品牌|这款|该款|这家|刚才的?|它的|同款|再看|换成|还有|的|月销量|销量|销售额|销额|呢|哪款|多少件|比较|最高|最低|多少|如何|是多少|卖得|最|好|多|[？?。，\s])+$/.test(q)
      ||(names.length&&/呢|那|换成|再看/.test(q)&&!matched.length)
    );
    const identifiers=Array.from(q.toUpperCase().matchAll(/\bB0[A-Z0-9]{8}\b/g),m=>m[0]);
    const direct=identifiers[0],archive=extras.find(([rx])=>rx.test(q))?.[1];
    const scope=ctx.state.market;
    if(/当月|自然月|历史|20\d{2}[年./-]|\d{1,2}月|去年|今年|上月|下月|上个月|下个月|预测|预期|回测|未来|同比|环比|趋势|份额|占比|排名|前百|前\s*100|榜单|Top\s*\d|全站|全球|扩展池|扩展商品|跨节点|价格带|标题词|功能线索|同站去重|自有|真实|净销|退款|退货|营收|财报|毛利|公司收入|成本|利润|折算|换算|人民币|订单/i.test(q))return null;
    const extraAliases=['威迅','酷态科','爱沃可'];
    const requested=[...new Set([...names,...extraAliases.filter(x=>q.includes(x)).map(R.term),...(/\bNOVOO\b/i.test(q)?['novoo']:[])])]
      .filter(x=>!/^b0[a-z0-9]{8}$|^vs$|^dvi$|^vga$|^displayport$|^sku$|^gmv$/i.test(x));
    if(!requested.length&&!isFollow&&!direct&&/当前品牌|这个品牌|这个牌子|这一品牌/.test(q)&&
       document.querySelector('#dns-workbench[data-tool="market"] [data-view="rivals"] .rv-detail')&&scope.rivalUI?.brand){
      requested.push(scope.rivalUI.brand);
    }
    if(!direct&&!isFollow&&!/销量|销售额|月销|销额|销售金额|哪款|卖得|卖出|卖了|热销|走量|卖多少|主力款|单品|同款变化|GMV/i.test(q))return null;
    if(!direct&&!requested.length&&!isFollow&&!/竞品|对手|哪个品牌|哪款(?:商品|产品)?(?:卖得|销量|销售额)|热销款/.test(q))return null;

    if(/未名品牌|未知品牌|未知牌子|某品牌|无名品牌|手表|自行车|冰箱|电视机|手机壳|游戏机|智能手环|无线鼠标|扫地机/.test(q))return stop('没有可确认的品牌或对应细类，不能套用上次结果。');
    if(!direct&&/\d[\d,.]*\s*(?:w\b|瓦|mah|毫安|合\s*1|in[- ]?1|gbps|件装|米长|个装)|只看白色|只看黑色|不含套装/i.test(q)){
      return stop('同一品牌包含多种规格，不能用整个品牌的销量代答。','请在竞品销售中搜索规格词或提供准确商品 ASIN。');
    }
    if(identifiers.length>1||sites.length!==1||/跨站|各站|欧洲|所有站/.test(q))return stop('逐款量价只核对一个站点，不把多站或不同 ASIN 的金额相加。');
    if(/全品类|所有品类|各品类|所有类目|整站|全部品类/.test(q))return stop('同款商品会在多个类目出现，不提供跨类合计。','在“同品牌其他细类”里可以逐个核对。');
    const choices=[...new Set(matched.map(m=>m[1]))];
    if(choices.includes('in_ear')&&choices.length>1&&!/入耳式|耳塞|真无线|TWS/i.test(q))choices.splice(choices.indexOf('in_ear'),1);
    if(choices.length>1&&!archive)return stop('问题包含多个细类。请选择其中一个以免重复计量。');
    let site=explicit[0]||(isFollow?prior.site:sites[0]);
    let sub=archive||choices[0]||(isFollow?prior.rivalSub:scope.archiveSub||scope.sub);
    let z=R.current(db,site,sub);
    if(direct){
      if(ctx.payload.own?.items.some(r=>r.asin===direct&&(!explicit.length||r.site===site)))return null;
      const hits=db.nodes.filter(n=>(!explicit.length||n.site===site)&&(!(archive||choices.length)||n.sub===sub)&&n.rows.some(r=>r[0]===direct));
      if(!hits.length)return stop('在指定范围内没有找到 '+direct+' 的可核销量。','可检查ASIN与站点，缺失不等于零销量。');
      if(hits.length>1&&!hits.includes(z))return stop('该 ASIN 在多个站点或类目有记录。','可选择 '+hits.slice(0,5).map(n=>ctx.payload.market.sites[n.site]+n.label).join('、')+'。');
      if(!hits.includes(z))z=hits[0];site=z.site;sub=z.sub;
    }
    if(!z)return stop('该站点没有对应的商品快照。');
    const pool=R.brands(z), label=ctx.payload.market.sites[z.site]+'站 · '+z.label;
    let row=direct&&z.rows.find(r=>r[0]===direct);
    if(!direct&&isFollow&&prior.asin&&!requested.length&&!/哪款|走量|最高|最低/.test(q))row=z.rows.find(r=>r[0]===prior.asin);
    let keys=row?[R.norm(row[2])]:requested.length?requested:isFollow?prior.rivalBrands:[];
    if(row&&requested.length&&!requested.includes(keys[0]))return stop('指定品牌与该 ASIN 的来源品牌不一致。','请核对 '+row[2]+' '+row[0]+'。');
    if(!keys.length){
      if(!/^(?:请|查|看|帮我|一下|美国|英国|德国|法国|意大利|西班牙|日本|站|的|笔记本|电脑|扩展坞|拓展坞|墙充|充电器|充电宝|数据线|耳机|竞品|竞争对手|对手|哪个品牌|哪款|走量|热销款?|商品|产品|卖得|最好|最多|最高|销量|销售额|和|与|如何|多少|是|谁|[?？ ，、。])+$/i.test(q))return null;
      const metric=/销售额|销额/.test(q)?'money':'qty';
      if(/哪款|热销款|走量款/.test(q)&&!/哪个品牌/.test(q)){
        row=z.rows.filter(r=>!pool.get(R.norm(r[2])).own&&(metric==='qty'||r[5])).sort(R.sortRows(metric))[0];
        if(!row)return stop('该细类没有可用的竞品单款记录。');
        keys=[R.norm(row[2])];
      }else keys=[...pool.values()].filter(b=>!b.own&&(metric==='qty'||b.amount)).sort(R.by(metric)).slice(0,2).map(b=>b.key);
    }
    if(keys.length>2)return stop('当前支持同类两个品牌并排核对。');
    const listed=keys.map(k=>pool.get(k));
    if(!row&&keys.length&&listed.some(b=>!b)&&z.ranked?.length){
      const independent=keys.map(k=>z.ranked.find(r=>R.norm(r[0])===k));
      if(independent.every(Boolean)){
        return {title:label+' · 仅有独立榜单对照',
          facts:['商品检索没有完整匹配，本次只列同站点、同一细类前百榜单的品牌销量。',...independent.map(r=>r[0]+' 上榜 '+r[2]+' 款，榜内预估月销 '+num(r[1])+' 件。'),
            '这份报告没有品牌销售额和对应的逐款量价，不能把类目总额分配给品牌。'],
          refs:['Sorftime · category_report · '+z.date+' · '+z.site+' 节点 '+z.id],
          context:{group:'market',site,sub},action:['market','brand','核对独立榜单']};
      }
    }
    if(!listed.length||listed.some(b=>!b))return stop(label+' 没有足够的 '+keys.filter(k=>!pool.has(k)).join('、')+' 品牌记录。','没有用整类销量替代。请核对品牌拼写，或换一个站点和细类。');
    if(listed.every(b=>b.own))return null;
    if(z.site!=='US'&&/欧元|英镑|美金|美元|日元|GBP|JPY|USD|EUR/i.test(q)||z.site==='US'&&/欧元|英镑|日元|GBP|EUR|JPY/i.test(q))return stop('本次商品检索不能确认所问币种的金额。','可查看原始商品记录或同站点单独标明币种的扩展报告。');
    return describe(q,ctx,z,keys,listed,row);
  }
  function describe(q,ctx,z,keys,listed,row){
    const {site,sub}=z,label=ctx.payload.market.sites[z.site]+'站 · '+z.label;
    const refs=['Sorftime · '+(z.archived?z.book:'product_search')+' · '+z.date+' · Amazon '+z.site+' 节点 '+z.id];
    const facts=[];
    if(row){
      facts.push(row[2]+' '+row[0]+' · '+R.productName(row,z)+'。预估月销 '+num(row[4])+' 件，'+(row[5]?'月销售额 '+R.money(row[5],z):'销售额待核')+(row[6]?'，页面价 '+R.money(row[6],z):'')+'。');
      if(row[9])facts.push('同款在 '+z.previous+' 的预估月销量为 '+num(row[9][0])+' 件'+(row[9][1]?'，销售额 '+R.money(row[9][1],z):'')+'。两次快照不等于自然月环比。');
      refs.push(row[0]+' · '+(z.archived?'清洗表第 '+row[8]+' 行':'第 '+row[8]+' 页'));
    }else{
      for(const b of listed){
        facts.push(b.name+' 的 '+b.rows.length+' 款商品预估月销 '+num(b.units)+' 件。'+(b.amount?'其中 '+b.covered+' 款有金额，已知月销售额 '+R.money(b.amount,z)+'。':'没有可核销售额。'));
        const top=b.volumeTop, amt=b.amountTop;
        facts.push('走量款 '+top[0]+'（'+R.productName(top,z)+'）为 '+num(top[4])+' 件。'+(amt?'已知销售额最高的'+(amt===top?'也是该款':'是 '+amt[0])+'，'+R.money(amt[5],z)+'。':''));
        if(/同款|两次|前次/.test(q)){
          const s=R.sameItems(z,b);
          if(s.sample.length){
            facts.push(z.previous+' 至 '+z.date+'，'+s.sample.length+' 个同款样本从 '+num(s.oldUnits)+' 件到 '+num(s.units)+' 件。'+(s.paired.length?s.paired.length+' 款两次都有金额，从 '+R.money(s.oldAmount,z)+' 到 '+R.money(s.amount,z)+'。':'没有同款金额对照。')+'这是两次快照，不能当作自然月环比。');
            refs.push(z.book+' · '+z.previous+' · 同节点、品牌、ASIN 和父体');
          }else facts.push('没有匹配的前次同款样本。');
        }
        refs.push(b.name+' · '+top[0]+(amt&&amt!==top?' / '+amt[0]:''));
      }
      if(listed.length===2)facts.push('两者样本销量相差 '+num(Math.abs(listed[0].units-listed[1].units))+' 件。'+(listed.some(b=>b.covered!==b.rows.length)?'部分商品缺额，不能从已知金额推断总额差距。':''));
    }
    if(z.site!=='US')facts.push('价格和销售额为商品接口原值，币种待核，不作换算。');
    if(z.audit.eligible<20||z.audit.eligible/z.audit.parents<.8)facts.push('当前细类正销量覆盖偏低，只供核查已收录的商品。');
    facts.push('仅为同站同类目的第三方估计，不能当作品牌全店实绩。');
    const fallback=ctx.payload.market.nodes.find(n=>n.site===site&&n.group===z.group);
    return {title:label+' · '+listed.map(b=>b.name).join(' 与 ')+' · 商品快照',facts,refs,
      pairStats:!row&&listed.length===2?listed.map(R.rollup):null,
      action:['market','rivals','展开品牌和商品明细'],context:{group:'market',site,sub:z.archived?fallback.sub:sub,rivalSub:sub,rivalBrands:keys,asin:row?.[0]||''}};
  }
  evaluate.selected=function(q,ctx){
    if(typeof document==='undefined'||!document.querySelector)return null;
    const sel=R.selection(ctx);
    if(!sel||q.normalize('NFKC').trim()!==sel.question.normalize('NFKC'))return null;
    const answer=describe(q,ctx,sel.z,sel.keys,sel.list,sel.row);
    if(sel.slice.restricted){
      answer.context.filtered=true;
      // 续问仅保留已公开的商品编号和筛选名称，原始搜索词只留在界面控件。
      answer.context.members=sel.slice.rows.map(r=>r[0]);
      answer.context.selectionName=sel.note;
      answer.title=answer.title.replace('商品快照',sel.note);
      if(!sel.row)answer.facts.unshift('当前明细共 '+sel.slice.rows.length+' 款，已包含全部分页。仅统计筛选后的商品。');
      answer.action[2]='返回筛选明细';
    }
    return answer;
  };
  // 已经建立品牌对照后，先解析本轮改变的维度，再从同一类商品池取证。
  // 变更榜单、品牌、预测、时间口径等明确新任务仍交由主路由判断。
  evaluate.follow=function(q,ctx,prior,sites,matchSub){
    if(!prior?.rivalBrands?.length||prior.group!=='market'||!prior.site||!ctx.data._rivals)return null;
    const s=q.replace(/[?？。!，,\s！]/g,'');
    const missing=(why,how)=>({...stop(why,how||'请指定站点、细类和品牌后重新核对。'),rivalFollow:true});
    if(!s||s.length>68||/榜单|前百|前\d+|排名|份额|占比|财报|营收|净利|毛利|汇率|兑人民币|日元|欧元|美金|美元|英镑|岗位|公告|天气|评测|拆解|库存|实际成交|实销|净销|退款|预测|回测|趋势|环比|同比|价格带|同业|全市场|历史月份|上月|去年|20\d{2}|\d+月|\b[mp]\d+\b|B0[A-Z0-9]{8}/i.test(s))return null;
    const originalSub=prior.rivalSub||prior.sub;
    if(/(?:全部|所有|每个|各个|各|跨|全)(?:细分)?(?:品类|类目|细类|大类)|全站|所有商品合计/.test(s)){
      return missing('同一款商品可能出现在多个细类，不能将全部品类的记录直接合计。','请指定一个细类，或在“同品牌其他细类”中逐项核对。');
    }
    if(/(?:全部|所有|每个|各个|各|其他|其它|不限|全)(?:的)?(?:品牌|牌子)/.test(s)){
      return missing('本轮要求查看的品牌范围已超出之前所选的品牌。','请在竞品销售中选择站点和细类，清空品牌筛选后查看完整列表或导出本类商品。');
    }
    const changeCategory=matchSub&&matchSub!==originalSub;
    if(changeCategory&&!/两家|两个品牌|两者|同样|这组|那.+呢|换成|切换|换到|改成|再看/.test(s))return null;
    if(changeCategory&&prior.filtered)return missing('原筛选只对上一个细类有效。','请先切换到新细类并重新筛选。');
    // 明确点名新品牌应走常规品牌识别。不能把未识别的外文品牌当成上一组。
    const stem=s.replace(/美国|美国站|英国|英站|英国站|德国|德站|法国|法站|日本|日站|意大利|意站|西班牙|西站|美站|美区|美亚|德区|英区|日区|德亚|英亚|日亚|\b(?:US|DE|GB|UK|FR|IT|ES|JP)\b/ig,'');
    const only=stem.match(/^(?:只看|只查|单看|仅看|单独看|改看|换成|换为)(.+?)(?:的销量|的销售额|的金额|呢)?$/i);
    const oneKey=only&&R.term(only[1]);
    const oneBrand=!!oneKey&&prior.rivalBrands.includes(oneKey);
    if(!oneBrand&&/[A-Za-z]{2,}|安克|绿联|倍思|戴尔|贝尔金|飞利浦|声阔|新品牌|未知品牌|某品牌|华为|小米|三星|索尼|苹果|微软|联想|漫步者|小天才|爱沃可|酷态科|威迅|罗技|宏碁|雷蛇|一加|奥海|海能|佳禾/.test(stem))return null;
    const date=/哪天|哪个日期|哪一天|什么时候|什么时候采|何时|几号|什么日期|什么时间|哪一批|哪一期|采集日|观测日|哪个月|数据日期/.test(s);
    const source=/依据|出处|来源|从哪来/.test(s);
    const change=/同款|两次均有|前次记录/.test(s);
    const cause=/为什么|为何|成因|原因|怎么来的|差距来自/.test(s);
    const qty=/销量|月销|走量|卖得|卖了|件数|多少件/.test(s);
    const money=/销售额|销额|金额/.test(s);
    const count=/几款|多少款|款数|商品数|有几种|有多少种/.test(s);
    const compare=/谁赢|哪个|谁高|谁多|谁更|哪家|对比|比较|相差|差额|差多少|差距|多多少|两者|这两|这组|这款|这家|这个品牌|它们|哪个牌子/.test(s);
    const changedSite=sites.length>0;
    const explicitMarket=oneBrand||changeCategory||changedSite||change||qty||money||count||compare||date||source||cause;
    if(!explicitMarket||/更好卖的产品|最畅销的品牌|哪个品牌卖得最好|哪款|哪个产品|最贵|上新|新上架|评星|耳机拆解|充电协议|单价|页面价/.test(s))return null;
    if(/加拿大|澳洲|澳大利亚|印度|新加坡|墨西哥|巴西|中国|韩国|欧洲|欧盟|全球|所有站|各站|跨站/.test(s))return null;
    if(sites.length>1)return missing('上一轮是单个站点的品牌对照。多个站点的样本和币种各自独立。','请先选一个站点。我会保留上一轮的品牌与细类。');
    const site=sites[0]||prior.site,sub=matchSub||originalSub;
    const z=R.current(ctx.data._rivals,site,sub),country=ctx.payload.market.sites[site];
    const keys=oneBrand?[oneKey]:prior.rivalBrands;
    if(!z)return missing(country+'站没有上次同一细类的数据。');
    const sameSite=site===prior.site;
    if(prior.filtered&&!prior.asin&&!sameSite){
      return missing('上一轮只计算了筛选后的部分商品，不能把这组商品直接移到'+country+'站。','请在目标站点重新筛选，然后点击“问筛选结果”。');
    }
    const subset=prior.filtered&&sameSite&&prior.members?.length?new Set(prior.members):null;
    const pool=subset?R.brands({rows:z.rows.filter(r=>subset.has(r[0]))}):R.brands(z);
    const list=keys.map(k=>pool.get(k));
    if(list.some(b=>!b))return missing(country+'站没有足够的同类同品牌记录，未切换到其他品牌。');
    const row=prior.asin?z.rows.find(r=>r[0]===prior.asin&&keys.includes(R.norm(r[2]))):null;
    if(prior.asin&&!row)return missing(country+'站没有上一款商品的同品牌 ASIN 记录。');
    const answer=describe(change?'同款变化':'',ctx,z,keys,list,row);
    answer.rivalFollow=true;
    if(subset){
      Object.assign(answer.context,{filtered:true,members:prior.members,selectionName:prior.selectionName});
      answer.title=answer.title.replace('商品快照',prior.selectionName);
      answer.action[2]='返回筛选明细';
    }
    if(date||source){
      const object=row?row[2]+' '+row[0]:list.map(b=>b.name).join(' 与 ')+(subset?'（'+subset.size+' 款）':'');
      answer.title=country+'站 · '+z.label+' · 观测时间与来源';
      answer.facts=[object+' 的 Sorftime 商品检索样本采集于 '+z.date+'。预估月销量是当日快照，不能作为自然月成交量。'];
      answer.pairStats=null;
      return answer;
    }
    if(change){
      answer.title=answer.title.replace('商品快照','同款核对');
      const paired=row?!!row[9]:list.some(b=>b.matched);
      if(!z.previous||!paired){
        answer.pairStats=null;
        answer.facts=['该站点没有可配对的两次同款观测，无法计算变化。仅有 '+z.date+' 的当前商品样本。','未匹配不代表销量为零。'];
      }else if(!row){
        answer.facts=[z.previous+' 至 '+z.date+'，'+list.map(b=>b.name+' 有 '+b.matched+' 款两次均有销量').join('，')+'。'];
        for(const b of list){
          const paired=R.sameItems(z,b);
          if(!paired.sample.length)continue;
          answer.facts.push(b.name+' 同款预估月销从 '+num(paired.oldUnits)+' 件到 '+num(paired.units)+' 件。'+
            (paired.paired.length?paired.paired.length+' 款两次都有金额，已知销售额从 '+R.money(paired.oldAmount,z)+' 到 '+R.money(paired.amount,z)+'。':'没有两次都有金额的同款。'));
        }
        answer.facts.push('仅比较站点、细类、品牌、ASIN 和父体均一致的商品。两次观察不等于自然月环比。');
        if(site!=='US')answer.facts.push('金额为商品接口原值，币种待核。');
        answer.pairStats=null;
      }
      return answer;
    }
    if(cause){
      if(list.length!==2||row)return missing('上一轮没有两个品牌的同口径对照，暂时无法解释差距。');
      answer.facts.unshift('按每款平均预估月销量拆开看，'+list.map(b=>b.name+' 为 '+num(b.units/b.rows.length,1)+' 件').join('，')+'。样本中的款数与单款销量共同决定合计差距。没有广告、折扣和库存记录，无法判断销售差异的原因。');
      return answer;
    }
    if(money&&!qty){
      const values=list.map(b=>b.name+' 有 '+b.covered+' / '+b.rows.length+' 款可核金额，已知月销售额 '+R.money(b.amount,z)+'。');
      if(row)answer.facts=[row[2]+' '+row[0]+' 的已知月销售额为 '+R.money(row[5],z)+'。'];
      else{
        if(list.some(b=>b.covered<b.rows.length))values.unshift(list.length===1?'部分商品缺少金额，已知销售额只覆盖披露金额的商品。':'有商品缺少金额，无法判断完整销售额谁更高。');
        else if(list.length===2&&site==='US'){
          const [a,b]=list.slice().sort(R.by('money'));
          values.unshift(a.amount===b.amount?'本组已知销售额相同。':a.name+' 的样本销售额多 '+R.money(a.amount-b.amount,z)+'。');
        }
        answer.facts=values;
      }
      if(site!=='US')answer.facts.unshift('商品接口币种待核，金额只列原值，不作换算。');
      answer.facts.push('采集日 '+z.date+'。');answer.pairStats=null;
    }else if(count&&!qty&&!money){
      answer.facts=[list.map(b=>b.name+' 有 '+b.rows.length+' 款').join('，')+'。按 '+z.date+' 的商品检索样本统计。'];
      answer.pairStats=null;
    }else if(!money&&(qty||compare&&!changedSite)){
      const readings=row?[row[2]+' '+row[0]+' 预估月销 '+num(row[4])+' 件。']:
        list.map(b=>b.name+' 的 '+b.rows.length+' 款商品预估月销 '+num(b.units)+' 件。');
      if(!row&&list.length===2){
        const [higher,lower]=list.slice().sort(R.by('qty'));
        readings.unshift(higher.units===lower.units?'样本内两品牌销量相同。':higher.name+' 的预估月销量比 '+lower.name+' 多 '+num(higher.units-lower.units)+' 件。');
      }
      readings.push(z.date+' 采集，数量为同站同类商品样本估算。');
      answer.pairStats=null;answer.facts=readings;
    }
    return answer;
  };
  global.DNSRivalQuery=evaluate;
})(window);
