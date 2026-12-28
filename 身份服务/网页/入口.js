'use strict';
(() => {
  const at=s=>document.querySelector(s),id=s=>document.getElementById(s);
  const gate=id('gate'),inputs=gate.elements;
  const register=location.pathname==='/register',me=location.pathname==='/me';
  const params=new URLSearchParams(location.search);
  document.body.dataset.mode=register?'register':me?'me':'login';
  function destination(fallback){
    const raw=params.get('next')||'';
    try{
      const u=new URL(raw,location.origin);
      if(u.origin===location.origin && /^\/board\/(?:index|marketing|product|design|hr)\.html$/.test(u.pathname))
        return u.pathname+u.search+(u.hash||location.hash);
    }catch{}
    return fallback;
  }
  const alert=(node,message)=>{node.textContent=message;node.hidden=!message};
  function heading(title,description,info){
    id('title').textContent=title;document.title=title+'｜深圳和宏';
    id('detail').textContent=description;id('info').textContent=info;
  }
  async function request(url,data){
    const r=await fetch(url,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json','X-DNS-Identity':'1'}:{},
      body:data?JSON.stringify(data):undefined,cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(75000)});
    const body=await r.json();
    if(!r.ok){const e=new Error(body.error||'请稍后重试。');e.status=r.status;e.control=body.control;throw e}
    return body;
  }
  function errorText(e){return e.status?e.message:'暂时无法连接身份服务。请确认启动窗口仍在运行，然后重试。'}
  function showProfile(user){
    heading('个人信息','以下是你在本机登记的资料。','部门用于选择登录后的首页。员工与部门主管目前都可查看五个部门。');
    const dl=id('profile');
    for(const [k,label] of Object.entries({account:'账号',name:'姓名',department:'部门',role:'职位',registered:'注册时间'})){
      const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=label;dd.textContent=user[k];dl.append(dt,dd);
    }
    id('home').href=destination(user.home);
    for(const k of ['profile','home','logout'])id(k).hidden=false;
    const bus='BroadcastChannel'in window?new BroadcastChannel('dns-access'):null;
    const expired=()=>location.replace('/login?expired=1');
    bus?.addEventListener('message',e=>{if(e.data==='logout')expired()});
    const refresh=async()=>{
      try{const fresh=await request('/api/identity');if(fresh.account!==user.account)location.reload()}
      catch{expired()}
    };
    window.setInterval(()=>{if(!document.hidden)refresh()},30000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
    id('logout').onclick=async()=>{
      id('logout').disabled=true;
      try{await request('/api/logout',{});bus?.postMessage('logout');location.replace('/login?done=1')}
      catch(e){alert(id('general'),errorText(e));id('logout').disabled=false}
    };
  }
  function prepare(options){
    const swap=at('.swap'),alt=id('switch');
    if(register){
      heading('注册看板账号','完成登记后，可直接进入看板。','资料保存在本机。所有已登记用户暂可查看五个部门。');
      id('submit').textContent='注册并进入看板';
      id('question').textContent='已有账号？';alt.textContent='直接登录';alt.href='/login';
      inputs.password.autocomplete='new-password';inputs.password.placeholder='设置登录密码';
      for(const k of ['accountHint','personal','confirmLine','passwordHint'])id(k).hidden=false;
      options.departments.forEach(n=>inputs.department.append(new Option(n,n)));
      for(const role of options.roles){
        const label=document.createElement('label');label.className='choice';
        const el=document.createElement('input');el.type='radio';el.name='role';el.required=true;el.value=role;
        label.append(el,document.createTextNode(role));id('roles').append(label);
      }
      inputs.department.onchange=()=>{
        const other=inputs.department.value==='其他部门';
        id('otherLine').hidden=!other;inputs.otherDepartment.disabled=!other;inputs.otherDepartment.required=other;
        if(other)inputs.otherDepartment.focus();
      };
    }else{
      for(const el of [inputs.name,inputs.department,inputs.confirm])el.disabled=true;
      if(params.has('done'))alert(id('live'),'已退出登录。');
      if(params.has('expired'))alert(id('live'),'会话已结束，请重新登录。');
    }
    const next=destination('');
    if(next)alt.href+='?next='+encodeURIComponent(next);
    gate.hidden=false;swap.hidden=false;
    at('.reveal').onclick=()=>{
      const show=inputs.password.type==='password';
      inputs.password.type=show?'text':'password';
      if(register)inputs.confirm.type=inputs.password.type;
      at('.reveal').setAttribute('aria-pressed',String(show));
      at('.reveal').setAttribute('aria-label',show?'隐藏密码':'显示密码');
    };
    gate.addEventListener('input',e=>{
      e.target.removeAttribute('aria-invalid');
      alert(id('warning'),'');alert(id('live'),'');
    });
    gate.onsubmit=async e=>{
      e.preventDefault();
      if(id('submit').disabled)return;
      if(register&&inputs.password.value!==inputs.confirm.value){
        alert(id('warning'),'两次密码不一致，请重新输入。');inputs.confirm.setAttribute('aria-invalid','true');inputs.confirm.focus();return;
      }
      const data={account:inputs.account.value,password:inputs.password.value};
      if(register)Object.assign(data,{name:inputs.name.value,department:inputs.department.value==='其他部门'?inputs.otherDepartment.value:inputs.department.value,role:inputs.role.value});
      const button=id('submit'),text=button.textContent;button.disabled=true;
      const enabled=[...gate.elements].filter(el=>!el.disabled);
      enabled.forEach(el=>el.disabled=true);
      button.textContent=register?'正在保存登记…':'正在登录…';
      alert(id('warning'),'');alert(id('live'),'');
      try{
        const user=await request(register?'/api/register':'/api/login',data);
        gate.reset();
        location.replace(destination(user.home));
      }catch(error){
        enabled.forEach(el=>el.disabled=false);
        button.disabled=false;button.textContent=text;
        const field=inputs.namedItem(error.control||'');
        alert(id('warning'),errorText(error));
        if(error.status===401){inputs.password.value='';inputs.password.focus()}
        else if(field&&field.focus){field.setAttribute('aria-invalid','true');field.focus()}
      }
    };
  }
  async function start(){
    if(me){
      try{return showProfile(await request('/api/identity'))}
      catch(e){if(e.status===401)return location.replace('/login?expired=1');throw e}
    }
    const options=await request('/auth/options');
    if(options.home)return location.replace(destination(options.home));
    prepare(options);
  }
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  start().catch(e=>alert(id('general'),errorText(e)));
})();

