/* 只接收经人力构建器验过的 BOSS 画像和同日原表。标题线索允许交叉，汇总始终按原表行。 */
(function(g){
  'use strict';
  const groups=[
    ['rd','研发专业','限研发技术职能，按专业分类或明确的研发职名筛选。',[
      ['hardware','硬件',r=>r.tech==='硬件/电子/PCB'||/硬件(?:开发|设计|研发|工程|架构|专家|总监)|电子(?:开发|设计|研发|工程师)|PCB|Layout/i.test(r.title)],
      ['mechanics','结构与热设计',r=>r.tech==='结构/机械/热设计'||/结构工程|结构设计|机械设计|结构研发|散热工程/.test(r.title)],
      ['acoustic','声学',r=>/声学|电声/.test(r.title)],
      ['firmware','嵌入式',r=>r.tech==='嵌入式与固件'||/嵌入式|固件|单片机|MCU/i.test(r.title)],
      ['power','电源研发',r=>r.tech==='电源与电力电子'||/电源研发|电源硬件|功率硬件|电力电子/.test(r.title)]
    ]],
    ['product','产品方向','限产品管理职能，按标题中的具体品类归组。泛称“电源”的岗位不自动算作充电器。',[
      ['cable','线缆',r=>/线材|线缆|数据线|连接线|充电线|电缆|cable/i.test(r.title)],
      ['charger','充电器',r=>/充电器|快充|充电头|墙充|氮化镓|充电适配器|charger/i.test(r.title)],
      ['wireless','无线充',r=>/无线充|磁吸充|Qi2/i.test(r.title)],
      ['sound','音频',r=>/音频|音响|声卡|麦克风|耳机|音箱|影音|TWS|音视频/i.test(r.title)],
      ['bank','移动电源',r=>/充电宝|移动电源|power\s*bank/i.test(r.title)]
    ]],
    ['project','项目管理','标题须出现项目经理、项目管理、项目总监、PJM 等项目职名，再按产品词区分。',[
      ['device','整机',r=>/整机/.test(r.title)],
      ['3c','3C 与消费电子',r=>/3C|消费电子/i.test(r.title)],
      ['software','软件项目',r=>/软件|APP|AIoT/i.test(r.title)]
    ]],
    ['lead','管理岗位','只看标题明确写出负责人、总监、总经理、厂长等管理职责的挂牌。“高级工程师”不自动计入。',[
      ['biz','商务',r=>/商务|业务拓展|商业化|国际业务|\bBD\b/i.test(r.title)],
      ['hr','人力',r=>/人力|人事|招聘|高招|人才|HRBP|HRIS|\bHR\b/i.test(r.title)],
      ['finance','财务',r=>/财务|会计|资金|税务|CFO/i.test(r.title)],
      ['ops','运营',r=>/运营|COO/i.test(r.title)],
      ['plant','工厂',r=>/厂长|工厂|生产|制造/.test(r.title)],
      ['audit','审计',r=>/审计|内审/.test(r.title)],
      ['ceo','CEO',r=>/CEO|首席执行官/i.test(r.title)],
      ['secretary','董秘',r=>/董秘|董事会秘书/.test(r.title)],
      ['sales','销售负责人',r=>/销售|大客户|零售|销售渠道|区域业务/.test(r.title)],
      ['strategy','战略',r=>/战略(?:负责人|副总|总监|部|发展|规划)|资本战略|战略与产业/.test(r.title)],
      ['it','IT',r=>/(?:^|[^a-z])IT(?![a-z])|信息化|信息技术|信息系统|CIO/i.test(r.title)],
      ['product-lead','产品负责人',r=>/产品|PDT/i.test(r.title)]
    ]]
  ];
  groups.push(['senior','高级与资深','按高级、资深、专家、高工、Senior 等职名识别。已归入管理岗位的负责人不在这里重复计算。',[
    ['senior-biz','商务',r=>/商务|业务拓展|商业化|\bBD\b/i.test(r.title)],
    ['senior-hr','人力',r=>/人力|人事|招聘|人才|HRBP|HRIS|\bHR\b/i.test(r.title)],
    ['senior-finance','财务',r=>/财务|会计|资金|税务/.test(r.title)],
    ['senior-ops','运营',r=>/运营/.test(r.title)],
    ['senior-plant','工厂与制造',r=>/厂长|工厂|生产|制造/.test(r.title)],
    ['senior-audit','审计',r=>/审计|内审/.test(r.title)],
    ['senior-sales','销售',r=>/销售|大客户|零售/.test(r.title)],
    ['senior-strategy','战略',r=>/战略/.test(r.title)],
    ['senior-it','IT',r=>/(?:^|[^a-z])IT(?![a-z])|信息化|信息技术|信息系统/i.test(r.title)],
    ['senior-product','产品管理',r=>r.role==='产品管理']
  ]]);
  const broader={
    rd:r=>r.role==='研发技术',
    product:r=>r.role==='产品管理',
    project:r=>/项目(?:经理|管理|主管|总监|负责人|总工)|\bPJM\b|^PM[（(].*项目/i.test(r.title),
    lead:r=>/(?:负责人|总监|总经理|董事会秘书|董秘|厂长|副总|总裁|首席执行官|首席财务官|CEO|CTO|CFO|COO|CIO|VP|head of)/i.test(r.title)&&
      !/(?:总监|总经理|总裁|董事会秘书|董秘|CEO|副总)(?:办助理|助理|秘书|办公室专员)/i.test(r.title),
    senior:r=>!broader.lead(r)&&/高级|资深|专家|高工|(?:^|[^a-z])(?:senior|principal)(?:$|[^a-z])/i.test(r.title.split(/[（(【]/)[0])
  };
  const options=new Map();
  for(const [key,name,tip,parts] of groups){
    options.set(key,{key,name,tip,match:broader[key]});
    for(const [id,label,test] of parts){
      options.set(id,{key:id,name:name+' / '+label,tip,match:r=>broader[key](r)&&test(r)});
      if(key==='product')options.set('title-'+id,{key:'title-'+id,name:'跨职能标题 / '+label,
        tip:'当前按标题中的品类词检索，包括研发、测试、采购等岗位，不限产品管理。',match:test});
    }
  }
  function rows(p,w){
    if(!p?.records?.length||!w||w.platform!=='boss'||w.day!==p.cutoff_date||w.rows?.length!==p.records.length)
      throw Error('BOSS 岗位来源或日期不匹配');
    const ix=Object.fromEntries(p.recordFields.map((k,i)=>[k,i]));
    return p.records.map((raw,i)=>{
      const read=k=>p.dicts[k][raw[ix[k]]],v=k=>raw[ix[k]];
      const [org,pay,posted,change]=w.rows[i],legal=w.employers[org];
      if(v('id')!==i+1||!legal||!pay||posted&&posted>w.day||change!=null&&!w.previous)
        throw Error('BOSS 岗位原表顺序或日期不符');
      const r={id:v('id'),company:read('company'),title:read('title'),city:read('city'),district:read('district'),
        role:read('function'),board:read('board'),source:read('source'),line:read('line'),tech:read('tech'),
        area:read('area'),exp:read('exp'),edu:read('edu'),scope:v('scope'),dup:v('dup'),months:v('months'),
        lo:v('lo'),hi:v('hi'),hlo:v('hlo'),hhi:v('hhi'),campus:v('campus'),legal,pay,posted,change,
        mid:Number.isFinite(v('lo'))&&Number.isFinite(v('hi'))?(v('lo')+v('hi'))/2:null};
      r.labels=Array.from(options.values()).filter(o=>o.match(r)).map(o=>o.key);
      return r;
    });
  }
  function distribution(values){
    const a=values.filter(Number.isFinite).sort((a,b)=>a-b);
    if(a.length<10)return null;
    return [.25,.5,.75].map(p=>{
      const at=(a.length-1)*p,i=Math.floor(at);
      return a[i]+(a[Math.ceil(at)]-a[i])*(at-i);
    });
  }
  function profile(rows){
    const monthly=rows.filter(r=>Number.isFinite(r.mid)),marked=monthly.filter(r=>Number.isInteger(r.months));
    return {n:rows.length,monthly:monthly.length,hourly:rows.length-monthly.length,marked:marked.length,
      unknown:monthly.length-marked.length,pay:['lo','mid','hi'].map(f=>distribution(monthly.map(r=>r[f]))),
      changes:new Set(rows.map(r=>r.change).filter(Boolean)).size,dated:rows.filter(r=>r.posted).length,
      months:[...new Set(marked.map(r=>r.months))].sort((a,b)=>a-b).map(n=>[n,marked.filter(r=>r.months===n).length])};
  }
  const pick=(r,k)=>!k||k==='all'||r.labels.includes(k);
  // 问答和筛选器共用分类。要求标题字面匹配、指定完整职名时，仍由原职名查询处理。
  function queryTrack(q){
    if(/标题|原题|职名|包含|“|「|"/.test(q))return null;
    if(/高级|资深|高工|专家/.test(q)&&!/总监|负责人|总经理|高管/.test(q)){
      const specific=[[/商务|商业化/,'biz'],[/人力|人事|招聘经理|招聘专家|HRBP/i,'hr'],[/财务|税务|会计/,'finance'],
        [/运营/,'ops'],[/工厂|生产|制造/,'plant'],[/审计|内审/,'audit'],[/销售|大客户/,'sales'],
        [/战略/,'strategy'],[/IT|信息化/i,'it'],[/产品/,'product']].find(([re])=>re.test(q));
      if(specific)return 'senior-'+specific[1];
      if(/(?:高级|资深|高级与资深)(?:专业)?岗位/.test(q))return 'senior';
    }
    if(/工程师|专员|助理|技术员|程序员|设计师/.test(q))return null;
    const lead=/总监|负责人|管理岗|管理层|高管|厂长|总经理|董秘|董事会秘书|\bCEO\b/i.test(q);
    const project=/项目经理|项目岗|项目管理|项目总监|项目主管|项目类|项目负责人/i.test(q);
    if(project)return /整机/.test(q)?'device':/3C|消费电子/i.test(q)?'3c':/软件|AIoT/i.test(q)?'software':'project';
    if(lead){
      const leadMap=[[/商务|商业化/,'biz'],[/人力|人事|招聘总监|高招/,'hr'],[/财务/,'finance'],[/运营/,'ops'],[/工厂|厂长/,'plant'],
        [/审计|内审/,'audit'],[/CEO|首席执行官/i,'ceo'],[/董秘|董事会秘书/,'secretary'],[/销售|大客户/,'sales'],
        [/战略/,'strategy'],[/IT|信息化/i,'it'],[/产品/,'product-lead']];
      return leadMap.find(([re])=>re.test(q))?.[1]||(/管理岗|管理层|高管/.test(q)?'lead':null);
    }
    const product=/产品(?:岗|经理|管理|方向|类|职能|岗位)|产品.*(?:线缆|充电器|无线充|音频|移动电源)/.test(q);
    const category=[[/线缆|数据线|线材/,'cable'],[/无线充|磁吸充/,'wireless'],[/充电器|快充|墙充/,'charger'],
      [/音频|音响|耳机|TWS/i,'sound'],[/移动电源|充电宝/,'bank']].find(([re])=>re.test(q));
    if(category)return (product?'':'title-')+category[1];
    if(product)return 'product';
    if(/嵌入式|固件/.test(q))return 'firmware';
    if(/声学|电声/.test(q))return 'acoustic';
    if(/结构岗|研发结构|结构研发|机械设计|热设计/.test(q))return 'mechanics';
    if(/硬件岗|研发硬件|硬件研发|硬件方向|硬件类/.test(q))return 'hardware';
    if(/电源研发|研发电源/.test(q))return 'power';
    if(/研发岗|研发专业|研发技术|研发类/.test(q))return 'rd';
    return null;
  }
  const api={groups,options,rows,distribution,profile,pick,queryTrack};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else g.DNSBossFacts=Object.freeze(api);
})(typeof window!=='undefined'?window:globalThis);
