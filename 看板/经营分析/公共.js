/* 经营工作区共享显示工具。只向指定容器写入文本节点，不执行数据中的标记或脚本。 */
(function (global) {
  'use strict';
  const q = (s, root = document) => root.querySelector(s);
  const el = (tag, cls, value) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (value != null) n.textContent = String(value);
    return n;
  };
  const put = (root, ...children) => {
    children.flat().forEach(c => { if (c != null) root.append(c); });
    return root;
  };
  const div = (cls, ...nodes) => put(el('div', cls), ...nodes);
  const txt = (s, cls = 'da-note') => el('p', cls, s);
  const btn = (s, fn, cls = 'da-button') => {
    const b = el('button', cls, s); b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };
  const anchor = (label, url, cls = 'da-link') => {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:' || u.username || u.password) throw Error();
      const a = el('a', cls, label); a.href = u.href; a.target = '_blank'; a.rel = 'noreferrer noopener'; return a;
    } catch { return el('span', '', label); }
  };
  const num = (v, digits = 0, suffix = '') => Number.isFinite(v)
    ? v.toLocaleString('zh-CN', {minimumFractionDigits:digits,maximumFractionDigits:digits})+suffix : '—';
  const pct = (n, d, digits=1) => d>0 && Number.isFinite(n) ? num(n/d*100,digits,'%') : '—';
  const med = a => {const z = a.filter(Number.isFinite).sort((x,y)=>x-y), n=z.length;return n?(z[Math.floor((n-1)/2)]+z[Math.floor(n/2)])/2:null};
  const dateCN = x => {
    if (!x || !Number.isFinite(Date.parse(x))) return '未标注';
    const d = new Date(Date.parse(x)+28800000); return d.toISOString().slice(0,16).replace('T',' ');
  };
  const summary = (label, body, open = false) => {
    const det = el('details','da-details');det.open=open;
    return put(det,el('summary','',label),body);
  };
  const select = (label,opts,current,fn,id='') => {
    const s = el('select','da-input');if(id)s.id=id;
    opts.forEach(x=>{const [v,w]=Array.isArray(x)?x:[x,x];const o=el('option','',w);o.value=v;s.add(o);});
    s.value=current;s.setAttribute('aria-label',label);
    s.addEventListener('change',()=>fn(s.value));
    return put(el('label','da-field'),el('span','',label),s);
  };
  const stat = (k, v, note = '',cls='') => div('da-stat '+cls,el('span','',k),el('strong','',v),note?el('small','',note):null);
  const table = (columns,rows,caption='') => {
    const wrap=div('da-table-wrap'),t=el('table','da-table'),the=el('thead'),tb=el('tbody');
    const hr=el('tr'); columns.forEach(c=>{let h=el('th','',c);h.scope='col';hr.append(h)});the.append(hr);
    rows.forEach(rr=>{let tr=el('tr');rr.forEach((v,i)=>{let td=el(i?'td':'th');if(i===0)td.scope='row';if(v&&v.nodeType)td.append(v);else td.textContent=v==null?'—':String(v);tr.append(td)});tb.append(tr)});
    if(caption){wrap.setAttribute('aria-label',caption);wrap.setAttribute('role','region');t.append(el('caption','da-hidden',caption))}
    wrap.tabIndex=0;return put(wrap,put(t,the,tb));
  };
  const bars = (rows,total,format=null) => {
    const root=div('da-bars');rows.forEach(([k,v,h])=>{
      let bar=el('i','da-ink');bar.style.width=Math.max(0,Math.min(100,v/Math.max(1,total)*100))+'%';
      const line=div('da-bar'+(h?' da-highlight':''),el('span','',k),div('da-track',bar),el('b','',format?format(v):num(v)));
      root.append(line);
    });return root;
  };
  const csv = (name,rows) => {
    const safe = value => {
      let s=String(value==null?'':value);
      if (typeof value!=='number' && /^[\s\u0000-\u001f]*[=+\-@＝＋－＠]/.test(s)) s="'"+s;
      return '"'+s.replace(/"/g,'""')+'"';
    };
    const b=new Blob(['\uFEFF'+rows.map(r=>r.map(safe).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
    const a=el('a');a.href=URL.createObjectURL(b);a.download=name.replace(/[\/\\:*?"<>|]/g,'-')+'.csv';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  };
  const badge=(label,cls='')=> el('span','da-badge '+cls,label);
  const counts=(rows,key)=> {
    const m=new Map();rows.forEach(r=> {const k=typeof key==='function'?key(r):r[key];if(k)m.set(k,(m.get(k)||0)+1)});
    return [...m].sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0]),'zh-CN'));
  };
  global.DNSWorkbenchUI=Object.freeze({q,el,put,div,txt,btn,anchor,num,pct,med,dateCN,summary,select,stat,table,bars,csv,badge,counts});
})(window);

