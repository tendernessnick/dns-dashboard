// 图文资讯整卡打开原文，左右按钮切页；图片、摘要及标签均来自已有REVIEWS。
// Wave 1 · FE-A7：固定阅读槽外部增加主题快筛胶囊（不改原数组，保留原始 data-article-index，缺 02_analytics.js 零报错，槽高漂移 ≤1px）。
(function(){
  var DEFAULT_REVIEW_THEMES=[
    {theme_id:'all',label:'全部',match_mode:'all',keywords_zh:[],keywords_en:[]},
    {theme_id:'fastcharge_qi2',label:'快充与Qi2',match_mode:'any_keyword_word_boundary',
      keywords_zh:['快充','氮化镓','Qi2','Qi2.2','磁吸','无线充','无线充电','移动电源','充电宝','充电器','充电头','动态充电器','充放电枪','数据线','雷电5','USB-C','USB4','AVS','80 PLUS','电源模块','液冷','超节点'],
      keywords_en:['fast charg','gan','qi2','qi2.2','magsafe','wireless charg','power bank','charger','usb-c','usb4','usb-pd','pd 3.1','pd 3.2','thunderbolt','epr','avs','240w','140w','100w','67w','25w','emarker','psu','power shelf','hvdc']},
    {theme_id:'launches_bigtech',label:'新品与大厂',match_mode:'any_keyword_word_boundary',
      keywords_zh:['苹果','Apple','iPhone','iPad','Mac','MacBook','AirPods','AirTag','Apple Watch','Siri','小米','华为','三星','荣耀','联想','惠普','努比亚','酷派','魅族','比亚迪','BYD','贝尔金','绿联','安克','倍思','酷态科','图拉斯','Bose','Beats','谷歌','Google','ChatGPT','OpenAI','美光','Micron','开售','上架','预售','曝光','首发','新品','登场'],
      keywords_en:['apple','iphone','ipad','macbook','airpods','samsung','google','pixel','micron','openai','chatgpt','xgimi','bose','beats','anker','ugreen','baseus','belkin','launch','unveil','debut']},
    {theme_id:'tariff_reg',label:'关税与法规',match_mode:'any_keyword_word_boundary',
      keywords_zh:['关税','301','豁免','贸易协议','贸易协定','贸易战','出口限制','禁止中国','制裁','法案','罚款','欧盟','新国标','能效','生态设计','召回','知识产权','起诉','纠纷','利率','加息','降息','议息','货币政策','贴现率','央行','美联储','欧央行'],
      keywords_en:['tariff','section 301','exclusion','trade deal','trade war','export ban','banning','fined','sanction','regulation','directive','ecodesign','recall','lawsuit','fomc','interest rate','discount rate','monetary policy','raises rates','rate hike','rate cut','federal reserve','ecb','boj']},
    {theme_id:'copper_cost',label:'铜铝与成本',match_mode:'any_keyword_word_boundary',
      keywords_zh:['铜','伦铜','沪铜','铝','锡','无氧铜杆','工程塑料','布伦特','原油价','原油期货','油价','运价','SCFI','涨价','成本','原材料','物料','存储芯片','内存涨价','汇率','人民币','贬值','升值','套期保值','通胀'],
      keywords_en:['copper','aluminum','aluminium','tin','resin','plastic','brent','crude oil','wti','freight','scfi','memory chip','dram','nand','raw material','commodity','core inflation','inflation','cost pressure','supply chain','exchange rate']},
    {theme_id:'earnings_ir',label:'财报与投关',match_mode:'any_keyword_word_boundary',
      keywords_zh:['财报','季报','三季度报告','半年报','半年度报告','年报','业绩','营收','净利润','净利','扣非','毛利率','现金流','存货','减值','回购','转股','可转债','募投','募集资金','股东户数','股东人数','收购','股权','并表','H股','联交所','董事会','股东会','受托管理','分红','质押'],
      keywords_en:['earnings','beat-and-raise','revenue','profit','margin','guidance','post-earnings','buyback','dividend','ipo','cash flow','inventory','impairment','stock reaction','futures slide']}
  ];

  function webURL(value){
    var text=String(value||'').trim();if(!/^https?:\/\//i.test(text))return '';
    try{var url=new URL(text);return url.protocol==='http:'||url.protocol==='https:'?url.href:''}catch(_){return ''}
  }
  function imageURL(text){
    var remote=webURL(text);if(remote)return remote;
    if(/^data:image\/(?:jpe?g|png|gif|webp|avif|bmp);base64,[a-z0-9+/=\s]+$/i.test(text))return text;
    if(!/^(?:\.\/)?媒体\/P\d+\//.test(text)||/[\\\u0000-\u001f]/.test(text))return '';
    text=text.replace(/^\.\//,'');
    var unsafe=text.split('/').some(function(part){
      try{part=decodeURIComponent(part)}catch(_){return true}
      return part==='..'||part==='.'||/[\\/\u0000-\u001f]/.test(part);
    });
    return unsafe?'':text;
  }
  // 图文卡、首页精选、详情和画廊共用判定。待核对内容不会进入图片请求。
  function reviewMedia(item){
    var value=String(item.img||'').trim();
    if (/^(?:https?:)?\/\//i.test(value) && (window.location.protocol==='file:'||
        window.location.href==='about:srcdoc'||navigator.onLine===false||
        /^(?:127\.0\.0\.1|localhost|\[::1\])$/.test(window.location.hostname))) {
      return {src:'',reason:'offline'};
    }
    if(item.imgState==='pending-review'||(typeof MEDIA_OMISSIONS!=='undefined'&&MEDIA_OMISSIONS.indexOf(value)>=0)){
      return {src:'',reason:'pending-review'};
    }
    if(item.imgState==='load-error')return {src:'',reason:'load-error'};
    var src=imageURL(value);
    return {src:src,reason:src?'':value?'load-error':'missing'};
  }
  window.DNSReviewMedia=reviewMedia;
  if(typeof REVIEWS==='undefined')return;
  function node(tag,cls,text){
    var el=document.createElement(tag);if(cls)el.className=cls;
    if(text!=null)el.textContent=String(text);return el;
  }
  function escRe(str){
    return String(str||'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  }
  function resolveThemes(){
    if(typeof window!=='undefined'&&window.DNSAnalytics&&typeof window.DNSAnalytics.getNewsThemes==='function'){
      var list=window.DNSAnalytics.getNewsThemes();
      if(Array.isArray(list)&&list.length)return list;
    }
    return DEFAULT_REVIEW_THEMES;
  }
  function matchTheme(text,theme){
    if(!theme||theme.match_mode==='all'||theme.theme_id==='all')return true;
    var hay=String(text||'');
    if(!hay)return false;
    var lower=hay.toLowerCase();
    var zh=Array.isArray(theme.keywords_zh)?theme.keywords_zh:[];
    for(var i=0;i<zh.length;i++){
      var kw=String(zh[i]||'').trim().toLowerCase();
      if(kw&&lower.indexOf(kw)>=0)return true;
    }
    var en=Array.isArray(theme.keywords_en)?theme.keywords_en:[];
    for(var j=0;j<en.length;j++){
      var ek=String(en[j]||'').trim();
      if(!ek)continue;
      var tail=/charg$/i.test(ek)?'':'(?=$|[^A-Za-z0-9])';
      var re=new RegExp('(?:^|[^A-Za-z0-9])'+escRe(ek)+tail,'i');
      if(re.test(hay))return true;
    }
    return false;
  }
  function reviewCorpus(it){
    if(!it||typeof it!=='object')return '';
    return [it.name,it.tag,Array.isArray(it.chips)?it.chips.join(' '):'',it.desc].filter(Boolean).join(' ');
  }

  var scopeRoot=(typeof root!=='undefined'&&root)?root:(document.getElementById('dns-dash')||document);
  var themes=resolveThemes();

  scopeRoot.querySelectorAll('[data-review]').forEach(function(el){
    var pid=String(el.getAttribute('data-review')||'');if(!/^P/i.test(pid))pid='P'+pid;
    pid=pid.replace(/^p/,'P');
    var d=REVIEWS[pid];
    var parent=el.closest('.card'),heading=parent&&parent.querySelector('.card-top .t');
    var reviewLabel=heading?heading.textContent:'图文资讯';
    var rawItems=(d&&Array.isArray(d.items))?d.items:[];
    var indexedItems=[];
    rawItems.forEach(function(it,idx){
      if(it&&typeof it==='object')indexedItems.push({item:it,index:idx});
    });
    var activeThemeId='all';

    function buildReviewNodes(entries,emptyMsg){
      var fragment=document.createDocumentFragment();
      entries.forEach(function(pair){
        var it=pair.item,index=pair.index;
        var url=webURL(it.url);
        var card=node(url?'a':'article','revcard story-link'),media=node('div','rmedia'),info=node('div','rinfo');
        var name=String(it.name||'未命名图文'),photo=reviewMedia(it),src=photo.src;
        card.setAttribute('data-article-pid',pid);card.setAttribute('data-article-index',String(index));
        if(url){card.href=url;card.target='_blank';card.rel='noopener noreferrer';card.setAttribute('aria-label','打开原文：'+name)}
        function placeholder(reason){
          media.setAttribute('data-media-state',reason);
          var text=reason==='pending-review'?'图片待核对':reason==='load-error'
            ?'图片暂未加载'+(url?' · 点击查看原文':''):((d&&d.noimg)||'暂无配图');
          media.replaceChildren(node('span','rthumb rnoimg',text));
        }
        if(src){
          var img=node('img','rthumb');img.src=src;img.alt=name;img.loading='lazy';img.decoding='async';
          media.setAttribute('data-media-state','loading');
          img.addEventListener('load',function(){media.setAttribute('data-media-state','loaded')},{once:true});
          img.addEventListener('error',function(){placeholder('load-error')},{once:true});media.appendChild(img);
        }else placeholder(photo.reason);
        var title=node('h4','rname',name);title.title=name;
        // 完整标题保留在DOM与title中，卡片中按可用空间排版。
        title.style.whiteSpace='normal';title.style.display='-webkit-box';
        title.style.webkitLineClamp='2';title.style.webkitBoxOrient='vertical';title.style.overflow='hidden';
        info.appendChild(title);
        var meta=node('div','rmeta');
        if(it.tag)meta.appendChild(node('span','rtag',it.tag));
        var campaign=pid==='P93'||pid==='P94';
        if(it.date)meta.appendChild(node('span','rdate',campaign?'快照 '+(it.iso||it.date):it.date));
        if(meta.childNodes.length)info.appendChild(meta);
        if(Array.isArray(it.chips)&&it.chips.length){
          var chips=node('div','rchips');it.chips.slice(0,6).forEach(function(chip,i){
            if(campaign)chip=String(chip).replace(/^剩\s*(\d+(?:\.\d+)?)\s*天$/,'快照时剩 $1 天');
            chips.appendChild(node('span','rchip'+(i===0?' hot':''),chip));
          });info.appendChild(chips);
        }
        if(it.desc)info.appendChild(node('p','rdesc',it.desc));
        info.appendChild(node('span','story-open review-open',url?'阅读原文 ↗':'原文链接未提供'));
        card.appendChild(media);card.appendChild(info);fragment.appendChild(card);
      });
      if(!fragment.childNodes.length)fragment.appendChild(node('div','rev-empty',emptyMsg));
      return fragment;
    }

    function renderFiltered(themeObj,resetPage){
      var isAll=!themeObj||themeObj.theme_id==='all'||themeObj.match_mode==='all';
      var filtered=isAll?indexedItems.slice():indexedItems.filter(function(pair){return matchTheme(reviewCorpus(pair.item),themeObj);});
      var emptyMsg=isAll?'暂无新消息':'当前主题暂无新消息';
      el.replaceChildren(buildReviewNodes(filtered,emptyMsg));
      if(typeof window!=='undefined'&&window.DNSPager&&typeof window.DNSPager.mount==='function'){
        var pager=window.DNSPager.mount(el,{kind:'review',label:reviewLabel,emptyText:emptyMsg});
        if(resetPage&&pager&&typeof pager.goTo==='function')pager.goTo(0);
      }
    }

    renderFiltered(themes[0],false);

    // 置于 .content-pager 外部，复用既有快筛栏，保持固定槽位零高度漂移
    var anchor=(el.parentNode&&el.parentNode.classList&&el.parentNode.classList.contains('content-pager'))?el.parentNode:el;
    var host=anchor.parentNode;
    if(!host)return;
    var bar=host.querySelector(':scope > .theme-filter-bar');
    if(!bar){
      bar=node('div','theme-filter-bar');
      bar.setAttribute('role','toolbar');
      bar.setAttribute('aria-label',reviewLabel+'主题快筛');
      host.insertBefore(bar,anchor);
    }else{
      bar.replaceChildren();
    }

    themes.forEach(function(th){
      var isAll=th.theme_id==='all'||th.match_mode==='all';
      var cnt=isAll?indexedItems.length:indexedItems.filter(function(pair){return matchTheme(reviewCorpus(pair.item),th);}).length;
      var btn=node('button','theme-pill'+(th.theme_id===activeThemeId?' is-active':''));
      btn.type='button';
      btn.setAttribute('data-theme-id',th.theme_id);
      btn.setAttribute('aria-pressed',th.theme_id===activeThemeId?'true':'false');
      btn.appendChild(node('span','theme-pill-label',th.label));
      btn.appendChild(node('span','theme-pill-count',String(cnt)));
      btn.addEventListener('click',function(){
        var nextTheme=(activeThemeId===th.theme_id&&!isAll)?themes[0]:th;
        activeThemeId=nextTheme.theme_id;
        Array.prototype.forEach.call(bar.querySelectorAll('.theme-pill'),function(p){
          var on=p.getAttribute('data-theme-id')===activeThemeId;
          p.classList.toggle('is-active',on);
          p.setAttribute('aria-pressed',on?'true':'false');
        });
        renderFiltered(nextTheme,true);
        btn.focus({preventScroll:true});
      });
      bar.appendChild(btn);
    });
  });
})();
