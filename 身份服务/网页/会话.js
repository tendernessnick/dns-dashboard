'use strict';
(() => {
  const mast=document.querySelector('.mast .m-right'),theme=document.getElementById('themeToggle');
  if(!mast||!theme)return;
  const menu=document.createElement('details');menu.className='dns-current';
  menu.innerHTML='<summary aria-label="个人信息与退出登录" title="个人信息与退出登录"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.6"/><path d="M4.7 20c.4-4.1 3.5-6.1 7.3-6.1s6.9 2 7.3 6.1"/></svg></summary><div role="group" aria-label="已登录账号"><strong></strong><small></small><a href="/me">个人信息</a><button type="button">退出登录</button><span role="status" hidden></span></div>';
  mast.insertBefore(menu,theme);
  const avatar=menu.querySelector('summary'),status=menu.querySelector('span'),logout=menu.querySelector('button');
  const bus='BroadcastChannel'in window?new BroadcastChannel('dns-access'):null;
  const current=()=>location.pathname+location.search+location.hash;
  let key='',redirecting=false,running=false;
  function returnToLogin(reason){
    if(redirecting)return;
    redirecting=true;
    document.documentElement.style.visibility='hidden';
    location.replace('/login?'+reason+'=1&next='+encodeURIComponent(current()));
  }
  bus?.addEventListener('message',e=>{if(e.data==='logout')returnToLogin('done')});
  function warn(text){status.hidden=false;status.textContent=text}
  async function check(){
    if(running||redirecting)return;
    running=true;
    try{
      const r=await fetch('/api/identity',{cache:'no-store',signal:AbortSignal.timeout(6000)});
      if(!r.ok)return returnToLogin('expired');
      const u=await r.json();
      document.documentElement.dataset.dnsRole=u.role||'';
      window.DNSMascot?.syncIdentity?.(u);
      if(key&&key!==u.account){location.reload();return}
      key=u.account;menu.querySelector('strong').textContent=u.name;
      menu.querySelector('small').textContent=u.department+'　'+u.role;
      avatar.title=u.name+'，个人信息与退出登录';
      menu.querySelector('a').href='/me?next='+encodeURIComponent(current());
    }catch{returnToLogin('expired')}
    finally{running=false}
  }
  logout.onclick=async()=>{
    logout.disabled=true;
    try{
      const r=await fetch('/api/logout',{method:'POST',headers:{'Content-Type':'application/json','X-DNS-Identity':'1'},body:'{}',cache:'no-store'});
      if(!r.ok)throw Error();
      bus?.postMessage('logout');returnToLogin('done');
    }catch{logout.disabled=false;warn('退出未完成，请重试。')}
  };
  menu.addEventListener('toggle',()=>{if(menu.open)check()});
  document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))menu.open=false});
  menu.addEventListener('keydown',e=>{if(e.key==='Escape'){menu.open=false;avatar.focus();e.preventDefault()}});
  document.addEventListener('focusin',e=>{if(!menu.contains(e.target))menu.open=false});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')check()});
  window.addEventListener('pageshow',e=>{if(e.persisted)check()});
  window.setInterval(()=>{if(!document.hidden)check()},30000);
  check();
})();

