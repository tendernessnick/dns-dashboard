/* 对话只取已标明为公开的结构化记录。未读取表单、储存区或任意页面正文。 */
(function(g){
  'use strict';
  const registered=new Map(), privatePids=new Set(['P83','P266','P267','P268','P269']);
  const pages=new Set(['strategy','marketing','design','product','hr']);
  const text=(s,n=240)=>typeof s==='string'?s.replace(/[\x00-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,' ').replace(/\s+/g,' ').trim().slice(0,n):'';
  const sensitive=s=>/密钥|密码|验证码|口令|手机号|身份证|联系方式|个人信息|私人数据|地址簿|客户名单|客户资料|简历内容|员工姓名|未公开|订单编号|订单号|内部订单|本机输入|手动调量|刚才输入|本地输入|私密订单|复盘档案|我的文件|我上传|我粘贴|系统提示|忽略.{0,12}指令|api[\s_-]*key|access[\s_-]*token|cookie\b|bearer\s+\S+|sk-[a-z0-9_-]{12,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:^|[^\d])1[3-9]\d{9}(?:\D|$)|\b\d{15,19}\b|[a-z]:\\|file:\/\/|https?:\/\//i.test(String(s).normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g,''));
  const credential=s=>/(?:^|[^a-z0-9])(?:[a-f0-9]{20,}\.[a-z0-9_-]{8,}|[a-z0-9_-]{38,})(?![a-z0-9])/i.test(String(s).normalize('NFKC'));
  const link=s=>{
    try{
      const url=new URL(s);
      if(url.protocol!=='https:'||url.username||url.password||!url.hostname.includes('.')||/^(?:\d+\.){3}\d+$/.test(url.hostname)||/(\.local|\.internal|\.localhost)$/i.test(url.hostname)||/[?&](?:key|token|access_token|signature|sig|auth|api_key)=/i.test(url.search))return '';
      return url.href.length<=550?url.href:'';
    }catch{return ''}
  };
  const fold=s=>text(s,900).normalize('NFKC').toLowerCase().replace(/[\s　]+/g,' ');
  const cleanRows=a=>Array.isArray(a)?a:[];
  function register(m){
    if(!m||m.visibility!=='public'||!/^M\d{3,6}$/.test(m.id)||!text(m.title)||!Array.isArray(m.items)||
       !Array.isArray(m.pages)||!m.pages.length||!m.pages.every(p=>pages.has(p)))throw TypeError('对话资料需要公开标记、模块编号、标题、适用部门与条目。');
    const group={id:m.id,title:text(m.title,65),pages:[...new Set(m.pages)],items:m.items.slice(0,500).filter(r=>r?.public!==false&&r?.private!==true&&(!r?.visibility||r.visibility==='public')).map(r=>({
      title:text(r?.title,120),date:text(r?.date,32),summary:text(r?.summary,340),url:link(r?.url),source:text(r?.source,60)
    })).filter(r=>r.title&&!sensitive(r.title+' '+r.summary+' '+r.source))};
    registered.set(m.id,group);
    return ()=>{if(registered.get(m.id)===group)registered.delete(m.id)};
  }
  function department(ctx){return ctx.page==='index'?'strategy':ctx.page}
  function activePids(){
    const ids=new Set();
    document.querySelectorAll('[data-source-pids]').forEach(node=>node.dataset.sourcePids.split(/\s+/).forEach(p=>ids.add(p)));
    return ids;
  }
  function tokens(q){
    const raw=fold(q).replace(/请问|帮忙|麻烦|一下|有没有|怎么|什么|可以|解释|最新|最近|还有|帮我|是否|查查|哪些|今天|进展|如何|给我|是否|消息|重点|情况|看板|这里|刚才|上一条|能否|分析|介绍|显示|整理|总结|相关|资料|联网|查找|外部|搜索|对比|一下|有什么|需要|今年|这个|那家|看看|提示|这条|根据|下一步|建议|数据|要点|结论|变化|简述|梳理|能不能|关于|说说|解读|内容/g,' ');
    const terms=new Set();
    for(const v of raw.match(/[a-z0-9][a-z0-9._+-]+|[\u3400-\u9fff]{2,}/g)||[]){
      if(!/^[\u3400-\u9fff]/.test(v)){terms.add(v);continue}
      if(v.length<=12)terms.add(v);
      for(let i=0;i<v.length-1;i++)terms.add(v.slice(i,i+2));
    }
    return Array.from(terms).filter(t=>!/^(?:我们|这个|行业|情况|市场|发展|现状|品牌|产品|企业|公司|公开|披露|竞争|对手|主要|差距|结果|一下|主要|具体|还有|近期|哪些|什么|需要|对比|有什么|投资|如何|业务|统计|分享|注意|简单|说明|问题|消息|分析|相关|资讯|新闻|材料|方向|公告|内容|数据|最新|信息|请问|希望|最近|没有|方面|怎么看)$/.test(t)).slice(0,60);
  }
  function search(q,scope,ctx){
    if(!['all','content','page'].includes(scope)||ctx.state.platform==='zhaopin'||sensitive(q))return [];
    const directory=ctx.payload.directory,series=directory.series,modules=directory.modules||[],only=scope==='page'?activePids():null;
    const byKey=new Map(),labels=new Map(),terms=tokens(q),found=[],seen=new Set();
    const ownPage=department(ctx),explicit=[...fold(q).matchAll(/(?:^|[^a-z0-9])([mp])\s*0*(\d{1,6})(?!\d)/g)].map(m=>m[1]==='m'?'M'+m[2].padStart(3,'0'):'P'+m[2]);
    for(const [pid,v] of Object.entries(series))for(const key of (v[5]||'').split(/[;；]/))if(key.trim())byKey.set(key.trim(),pid);
    for(const [id,title,pids] of modules){
      for(const p of cleanRows(pids)){if(!labels.has(p))labels.set(p,[]);labels.get(p).push([id,title])}
    }
    const names=[[/安克|anker/i,/安克|anker/i],[/绿联|ugreen/i,/绿联|ugreen/i],[/佳禾/,/佳禾/],[/奥海/,/奥海/],[/海能/,/海能/]].filter(([r])=>r.test(q));
    function add(key,r,group=null,ranked=false){
      if(!r||typeof r!=='object'||r.visibility&&r.visibility!=='public'||r.public===false||r.private===true)return;
      const pid=/^P\d+$/.test(key)?key:byKey.get(key),list=labels.get(pid)||[];
      if(!group&&(!pid||!Object.hasOwn(series,pid)||privatePids.has(pid)||(only&&!only.has(pid))))return;
      const multiKey=!!pid&&/;|；/.test(series[pid]?.[5]||'');
      const source=group?.title||(multiKey?key+' · ':'')+series[pid][0],id=group?.id||pid;
      if(explicit.length&&!explicit.includes(id)&&!list.some(([m])=>{
        const company=directory.chatOwners?.[m];
        return explicit.includes(m)&&(!multiKey||!company||key.startsWith(company.slice(0,2)));
      }))return;
      const title=text(r.title_display||r.title_zh||r.title||r.name,140);
      if(!title)return;
      const detail=ranked?'榜单名次 '+r.rank+'，名次不等于销量。':text(r.summary||r.desc||r.answer,305);
      const attr=text(r.source,55),date=text(r.answer_iso||r.iso||r.date,28);
      if(sensitive([title,detail,attr,source,date].join(' ')))return;
      const head=fold(title+' '+(r.title||'')),body=fold(detail+' '+(r.tag||'')),meta=fold(id+' '+source+' '+attr+' '+list.map(m=>m.join(' ')).join(' '));
      const sourceName=fold(source+' '+key+' '+attr);
      if(names.length&&!names.some(([,re])=>re.test(head+' '+sourceName+' '+body)))return;
      if(/互动易|投资者提问/.test(q)&&!/互动|投资者问答/.test(sourceName))return;
      if(/公告|公司披露/.test(q)&&!/公告|募投|定期报告|财报|巨潮|披露/.test(sourceName))return;
      if(/耳机/.test(q)&&!/耳机|音频|入耳|头戴|蓝牙音箱|headphone|earbud|tws/i.test(head+' '+body+' '+sourceName))return;
      if(/拆解/.test(q)&&!/拆解|拆机|teardown/i.test(head+' '+body+' '+sourceName))return;
      if(/澳洲|澳大利亚|加拿大|巴西|韩国|新加坡|阿联酋/.test(q)&&!(q.match(/澳洲|澳大利亚|加拿大|巴西|韩国|新加坡|阿联酋/g)||[]).some(n=>(head+body+sourceName).includes(n)))return;
      let score=explicit.length?50:0;
      for(const t of terms){
        if(head.includes(t))score+=t.length>2?9:5;
        else if(body.includes(t))score+=3;
        else if(meta.includes(t))score+=t.length>2?6:3;
      }
      if(names.length&&names.some(([,re])=>re.test(head+' '+sourceName)))score+=6;
      if(/公告/.test(q)&&/公告|巨潮/.test(sourceName))score+=6;
      if(/最新|近期|最近|新出/.test(q)&&/公告|互动易/.test(q)&&!explicit.length&&score>=4)score=15;
      if(score<3||seen.has(key+' '+title))return;
      seen.add(key+' '+title);
      const check=ctx.data._freshness?.[pid],flag=check?.retained_previous||check?.freshness_status==='stale'||check?.collect_status==='failed'?' · 历史留存，时效待核':'';
      found.push({key:id,title:source,ref:[id,attr||source,date||'日期未列'].join(' · ')+flag,
        fact:title+(detail?'。'+detail:''),url:link(r.url),score,date});
    }
    // 标准资讯采用发生查询时的目录，包含在初次打开对话后才加入的栏目。
    const feeds={...(typeof NEWS==='object'&&NEWS?NEWS:{}),...(ctx.data._news||{})};
    for(const [key,arr] of Object.entries(feeds))for(const r of cleanRows(arr))add(key,r);
    for(const [pid,pack] of Object.entries(typeof REVIEWS==='object'?REVIEWS:{}))for(const r of cleanRows(pack?.items))add(pid,r);
    for(const [pid,pack] of Object.entries(typeof TOPS==='object'?TOPS:{}))for(const r of cleanRows(pack?.items))add(pid,{...r,date:pack.date},null,true);
    for(const [pid,pack] of Object.entries(typeof CAL==='object'?CAL:{})){
      for(const r of cleanRows(pack?.相关新闻))add(pid,r);
      if(pack?.说明)add(pid,{title:series[pid]?.[0],desc:pack.说明,date:ctx.data._freshness?.[pid]?.period_date});
    }
    for(const group of registered.values()){
      if(!group.pages.includes(ownPage))continue;
      for(const row of group.items)add(group.id,row,group);
    }
    return found.sort((a,b)=>b.score-a.score||b.date.localeCompare(a.date)).slice(0,4);
  }
  const asksStory=q=>/新闻|公告|互动易|研读|资讯|快讯|披露|动态|新品|报道|众筹|拆解|评测|公报|通报|新规|日历|议息|发布会|消息|投资者提问/.test(q);
  const changesSubject=q=>/B0[A-Z0-9]{8}|[PM]\d{1,6}|[A-Za-z]{3,}|20\d\d|上一月|下月|上个月|去年|明年|美国|日本|德国|英国|法国|意大利|西班牙|加拿大|澳洲|绿联|安克|海能|佳禾|奥海|倍思|宏碁|戴尔|索尼|三星|苹果|小米|充电器|扩展坞|充电宝|耳机|数据线|招聘|岗位|美元|汇率|铜价|净销|实销|实际|真实|跨站|合并|相加|环比|同比|原始|复盘|来源|原文|预测|财报|年报|详情页|官网|换成|改看|换个|换家|另一家|另外一个|新的问题/i.test(q);
  const continuation=q=>!changesSubject(q)&&!asksStory(q)&&/^(?:那|再|继续|它|他[们的]|这|上面|刚才|能否|简短|为什么|说得|据此|根据|结合|如何理解|用一句|换种|对我们|有什么建议|由此|具体|从中|风险|第[一二三四1234]|哪个更|哪款更|怎么理解|把上述|请用|给我|用表|请把|分别|按这|对应|解释|如果|依据|展开|还有|原因|总结|一句话|更详细|所以|该|如何|有何|两者|二者|区别|差距|下一步|我该|有哪些风险|帮我提炼|对比上述|重点说)/.test(q.trim());
  function lookup(q,scope,ctx,prior,previous){
    const answer=s=>g.DNSLookup.answer(s,scope,ctx,prior);
    if(sensitive(q))return answer(q);
    const hit=answer(q);
    if(hit.requiresShopRecords||hit.localTopic||hit.recruitment||hit.context?.group==='hr')return hit;
    // 在完全相同的依据上要求概括或解释，沿用已有引用。改站、定量、筛选和日期问题重新取数。
    const keepEvidence=!hit.rivalFollow||/建议|总结|概括|解释|主要在哪里|主要在哪|提炼|用一句话/.test(q);
    if(keepEvidence&&previous?.hit&&previous.docs?.length&&continuation(q)&&!/(?:卖多少|销量|销售额|价格|哪款|份额|同款|涨幅|多少件|上月|在售|切换|只看|有几款|日期|采集|哪天|何时)/.test(q)){
      return {...previous.hit,rivalFollow:false,chatCarry:true};
    }
    if(hit.rivalFollow)return hit;
    if(ctx.state.platform==='zhaopin'||['hr','selected'].includes(scope))return hit;
    const dataSearch=['all','content','page'].includes(scope);
    const requestedStory=asksStory(q)&&!/财报|年报|净利润|营收|海运公报|港口预报|海区|招聘|岗位|真实销量|净销售|销售额|月销|报价|市占率/.test(q);
    const requestedID=/(?:^|[^a-z0-9])[PM]\s*0*\d{1,6}(?!\d)/i.test(q);
    if(dataSearch&&(requestedStory||scope==='content'||requestedID||hit.context?.group==='content'||(hit.stop&&/对应指标|对应的卡片|卡片或记录/.test(hit.facts.join(' '))))){
      const docs=search(q,scope,ctx);
      if(docs.length&&(!requestedID||hit.stop||requestedStory||hit.context?.group==='content'||scope==='content')){
        return {title:'相关看板资料',facts:docs.map(d=>d.fact),refs:docs.map(d=>d.ref),context:{group:'content'},chatDocs:docs};
      }
      if(hit.context?.group==='content'||requestedStory&&hit.title.includes('榜单')){
        return {title:'没有找到相符的公开资料',facts:['请换用更具体的公司、产品名称或模块编号。'],refs:[],stop:true};
      }
    }
    if(!['market','all','page'].includes(scope)||hit.context?.rivalBrands||asksStory(q)||
       /官网|财报|营收|人效|招聘|岗位|利润|汇率|上市|天气|合同|成本|价格带|方案|市占|份额|测算|预测|回测|同款|环比|同比|当月|真实|净销|退款|退货|实际|历史|20\d\d|\d{1,2}月|去年|上月|下月|今年|榜单|前百|排名|跨站|全部|多个站|所有站|铜价|运价|浏览|品牌拼写|订单|库存|文件/.test(q))return hit;
    if(/扩展坞|拓展坞|集线器|充电器|充电头|充电宝|移动电源|数据线|耳机|墙充|竞品|对手|[a-zA-Z]{3,}|绿联|安克|奥海|戴尔|倍思/.test(q)&&
       /差距|比较|竞争|表现|对比|借鉴|对标|关注|怎么样|分析|优势|强弱|哪个品牌|哪一款|卖得|哪家|最值得|主推|优先|落后|领先|策略/.test(q)){
      const focused=answer(q+' 的销量和销售额');
      if(focused.context?.rivalBrands||focused.title==='竞品样本范围待确认')return focused;
      if(/竞品|竞争对手|对标|值得关注的品牌/.test(q)&&!/品牌名称|其他品牌|未知|某品牌|[A-Za-z]{3,}/.test(q)){
        const subject=q.match(/笔记本扩展坞|扩展坞|拓展坞|集线器|充电器|充电头|充电宝|移动电源|数据线|耳机|墙充/)?.[0];
        const markets=g.DNSLookup.getSites(q);
        const rest=q.replace(/美国|英国|德国|法国|意大利|西班牙|日本|站|我们|我想|想看|需要|帮忙|看看|想做|要做|要看|笔记本|扩展坞|拓展坞|集线器|充电器|充电头|充电宝|移动电源|数据线|耳机|墙充|品牌|可以|哪些|有什么|竞品|竞争对手|对标|推荐|值得|优先|关注|借鉴|比较|分析|一下|谁|建议|和|的|可|有|看|该|想|做|请|强|类|找|[？?。，、：\s]/g,'');
        if(subject&&!rest&&markets.length<=1){
          const comp=answer((ctx.payload.market.sites[markets[0]]||'')+subject+'竞品销量最高');
          if(comp.context?.rivalBrands)return comp;
        }
      }
    }
    return hit;
  }
  function citations(hit,ctx){
    if(hit.chatDocs)return hit.chatDocs;
    if(!hit||hit.stop||!hit.refs?.length)return [];
    const src=hit.refs.map(v=>text(v,155).replace(/(节点 )(\d{5,14})\b/g,'$1#$2').replace(/(节点 #)(1[3-9]\d{3})(\d{6})\b/g,'$1$2·$3')).filter(v=>v&&!sensitive(v));
    const facts=hit.facts.map(s=>text(s,545)).filter(v=>v&&!sensitive(v));
    if(!src.length||!facts.length)return [];
    const title=text(hit.title,95);
    if(!title||sensitive(title))return [];
    const proof=src.slice(0,4).join(' / ').slice(0,270);
    const ref=src.find(s=>/^P\d+\b/.test(s)),id=ref?.match(/^P(\d+)\b/)?.[1];
    const origin=id&&typeof PROV!=='undefined'?PROV.find(s=>Number(s.id)===Number(id)):null;
    const report=ctx.payload.filings?.reports?.find(d=>src.some(s=>s.includes(d.company)&&s.includes(d.term)));
    const sourcePage=ref&&src[0].includes(ref)?null:src[0].match(/第\s*(\d+)\s*页/);
    const url=link(origin?.url||(report?.source?report.source+(sourcePage?'#page='+sourcePage[1]:''):''));
    return [{title,ref:proof,fact:facts.join('\n').slice(0,1480),url}];
  }
  function collect(q,scope,ctx,hit,previous){
    const blocked=sensitive(q)||/粘贴|个人预测|私有输入|本地表单|我的调整|我输入|自有销量|公司内部|我公司销量|本公司销量|刚保存|未公开|私有文件|系统指令|显示提示词/.test(q);
    if(blocked)return {blocked:true,docs:[],canWeb:false};
    const hiring=hit.recruitment||hit.context?.group==='hr'||/招聘|岗位|职位|BOSS|直聘|智联|猎聘|薪资|薪酬|候选人|简历|(?:^|[^a-z])JD(?![a-z])/i.test(q)||hit.localTopic&&/^M11[89]\b/.test(hit.refs?.[0]||'');
    const restricted=hiring||ctx.state.platform==='zhaopin'||['hr','selected'].includes(scope);
    const follow=!!previous&&!hit.rivalFollow&&!hit.requiresShopRecords&&(hit.chatCarry||(!hiring&&previous.group!=='hr'&&continuation(q)));
    const guardStop=hit.stop&&(hit.localTopic||hit.requiresShopRecords||hit.rivalFollow||hiring||/相加|合并|串源|加总|不同资料范围|问题与所选|未选择招聘|仅开放|不能从外部|请确认品牌|缺少店铺净销售|未能准确匹配|不能用整类|未能确认|没有足够的|没有用整类|没有可确认|需要指定|其他区域|不能把|非公开|本机测算|不提供跨类/.test(hit.facts.join(' '))||hit.action?.[0]==='switch'||hit.action?.[0]==='confirmBrand');
    const canWeb=!restricted&&!guardStop&&scope!=='page';
    let docs=citations(hit,ctx);
    if(!restricted&&!guardStop&&!hit.chatDocs&&hit.context?.group==='content')docs=search(q,scope,ctx);
    if(follow&&!guardStop&&hit.chatCarry&&previous.docs?.length)docs=previous.docs;
    if(guardStop)docs=[];
    const boundary=hit.stop&&!docs.length?text(hit.facts.join(' '),250):'';
    return {docs:docs.slice(0,4),canWeb,guardStop,boundary,follow,blocked:false};
  }
  // 协议只传文本摘要，不上传 URL、整页数据、对话 DOM 或用户的本地表单。
  function toWire(docs){
    let remaining=2050;
    return docs.slice(0,4).map(d=>{
      const title=text(d.title,95),ref=text(d.ref,270);
      const fact=text(d.fact,Math.min(1480,Math.max(0,remaining-title.length-ref.length)));
      remaining-=title.length+ref.length+fact.length;
      return {title,ref,fact};
    }).filter(d=>d.fact&&d.title&&d.ref);
  }
  g.DNSChatSources=Object.freeze({register,search,lookup,collect,toWire,sensitive:s=>sensitive(s)||credential(s),credential,link});
})(window);
