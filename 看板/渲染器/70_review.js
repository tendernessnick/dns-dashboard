// 图文资讯整卡打开原文，左右按钮切页；图片、摘要及标签均来自已有REVIEWS。
(function(){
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
  root.querySelectorAll('[data-review]').forEach(function(el){
    var pid=String(el.getAttribute('data-review')||'');if(!/^P/i.test(pid))pid='P'+pid;
    pid=pid.replace(/^p/,'P');
    var d=REVIEWS[pid];
    if(!d||!Array.isArray(d.items)||!d.items.length){
      el.replaceChildren(node('div','rev-empty','暂无新消息'));
      var emptyCard=el.closest('.card'),emptyHeading=emptyCard&&emptyCard.querySelector('.card-top .t');
      window.DNSPager.mount(el,{kind:'review',label:emptyHeading?emptyHeading.textContent:'图文资讯'});
      return;
    }
    var fragment=document.createDocumentFragment();
    d.items.forEach(function(it,index){
      if(!it||typeof it!=='object')return;
      var url=webURL(it.url);
      var card=node(url?'a':'article','revcard story-link'),media=node('div','rmedia'),info=node('div','rinfo');
      var name=String(it.name||'未命名图文'),photo=reviewMedia(it),src=photo.src;
      card.setAttribute('data-article-pid',pid);card.setAttribute('data-article-index',String(index));
      if(url){card.href=url;card.target='_blank';card.rel='noopener noreferrer';card.setAttribute('aria-label','打开原文：'+name)}
      function placeholder(reason){
        media.setAttribute('data-media-state',reason);
        var text=reason==='pending-review'?'图片待核对':reason==='load-error'
          ?'图片暂未加载'+(url?' · 点击查看原文':''):(d.noimg||'暂无配图');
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
      if(it.date)meta.appendChild(node('span','rdate',it.date));
      if(meta.childNodes.length)info.appendChild(meta);
      if(Array.isArray(it.chips)&&it.chips.length){
        var chips=node('div','rchips');it.chips.slice(0,6).forEach(function(chip,i){
          chips.appendChild(node('span','rchip'+(i===0?' hot':''),chip));
        });info.appendChild(chips);
      }
      if(it.desc)info.appendChild(node('p','rdesc',it.desc));
      info.appendChild(node('span','story-open review-open',url?'阅读原文 ↗':'原文链接未提供'));
      card.appendChild(media);card.appendChild(info);fragment.appendChild(card);
    });
    el.replaceChildren(fragment);
    var parent=el.closest('.card'),heading=parent&&parent.querySelector('.card-top .t');
    window.DNSPager.mount(el,{kind:'review',label:heading?heading.textContent:'图文资讯'});
  });
})();
