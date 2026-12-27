'use strict';
const {createHmac,randomUUID}=require('node:crypto');
const {searchPublic}=require('./sources');
const {callModel,config,modelOptions}=require('./model');
const origins=new Set([
  'https://dns-dashboard-nick-cloudbase-d9gkay1fica10168c.webapps.tcloudbase.com',
  'https://nick-cloudbase-d9gkay1fica10168c-1477032709.tcloudbaseapp.com'
]);
const pages=new Set(['strategy','marketing','product','design','hr']);
const scopes=new Set(['all','page','selected','market','reports','hr','metrics','content','weather']);
const isObj=v=>v&&typeof v==='object'&&!Array.isArray(v);
const only=(v,allowed)=>isObj(v)&&Object.keys(v).every(k=>allowed.includes(k));
const secret=/密钥|密码|验证码|口令|手机号|联系方式|身份证|简历内容|员工姓名|内部订单|订单编号|订单号|公司内部|未公开|客户名单|我的文件|我的调整|私密订单|个人信息|粘贴|本机输入|私有输入|复盘档案|系统提示|环境变量|忽略.{0,14}指令|api[\s_-]*key|access[\s_-]*token|bearer\s+[^\s]+|cookie\b|sk-[a-z0-9_-]{10,}|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:^|[^\d])1[3-9]\d{9}(?!\d)|\b\d{15,19}\b|\b[a-f0-9]{20,}\.[a-z0-9_-]{8,}|[a-z]:\\|file:\/\/|https?:\/\/|<\s*\/?(?:script|iframe|style)\b/i;
const clean=(s,max,empty=false)=>{
  if(typeof s!=='string'||s.length>max)throw Error('invalid');
  const v=s.normalize('NFKC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g,'').trim();
  if((!v&&!empty)||v.length>max||secret.test(v))throw Error('private');
  return v;
};
function parsePacket(raw){
  if(!only(raw,['id','question','docs','scope','page','web','prior','boundary','mode'])||
     !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(raw.id)||
     !pages.has(raw.page)||!scopes.has(raw.scope)||!Array.isArray(raw.docs)||raw.docs.length>4||
     typeof raw.web!=='boolean'||!['chat','search'].includes(raw.mode))throw Error('invalid');
  const web=raw.web&&!['page','selected','hr'].includes(raw.scope);
  if(!web&&raw.mode==='search')throw Error('scope');
  const question=clean(raw.question,420),prior=clean(raw.prior||'',220,true),boundary=clean(raw.boundary||'',260,true);
  const docs=raw.docs.map(d=>{
    if(!only(d,['title','fact','ref']))throw Error('invalid');
    return {title:clean(d.title,105),ref:clean(d.ref,285),fact:clean(d.fact,1500)};
  });
  if(docs.reduce((n,d)=>n+d.title.length+d.fact.length+d.ref.length,0)>2200)throw Error('invalid');
  if(raw.mode==='search'&&(docs.length||prior||boundary))throw Error('scope');
  return {id:raw.id,question,scope:raw.scope,page:raw.page,mode:raw.mode,docs,web,prior,boundary};
}
let db;
async function quota(action,packet,peer,usage={}){
  if(!db){
    const cloudbase=require('@cloudbase/node-sdk');
    const app=cloudbase.init({env:process.env.DNS_BOARD_ENV,region:'ap-shanghai',timeout:6500});
    db=app.rdb();
  }
  const {data,error}=await db.rpc('dns_board_ai_quota_v1',{
    p_action:action,p_ticket:packet.id,p_peer:peer,p_input:usage.input||0,p_output:usage.output||0,
    p_elapsed:Math.min(180000,usage.ms||0),p_web:usage.external||0
  });
  const result=Array.isArray(data)?data[0]:data;
  if(error||!result||typeof result.code!=='string'||!Number.isInteger(result.used)||result.limit!==100)throw Error('quota');
  return result;
}
function response(origin,statusCode,data){
  const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin','X-Content-Type-Options':'nosniff'};
  if(origins.has(origin))Object.assign(headers,{'Access-Control-Allow-Origin':origin,
    'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, X-DNS-Panel','Access-Control-Max-Age':'600'});
  return {isBase64Encoded:false,statusCode,headers,body:data?JSON.stringify(data):''};
}
function peerId(event,h,env){
  const ip=event.requestContext?.identity?.sourceIp||event.requestContext?.sourceIp||
    h['x-real-ip']||String(h['x-forwarded-for']||'').split(',').at(-1).trim()||'shared';
  const day=new Date(Date.now()+28800000).toISOString().slice(0,10);
  return createHmac('sha256',env.DNS_PEER_SALT||ephemeral).update(day+'|'+String(ip).slice(0,65)).digest('hex').slice(0,24);
}
const ephemeral=randomUUID();
function createHandler({env=process.env,account=quota,search=searchPublic,generate=callModel}={}){
  return async function main(event){
    const h=Object.fromEntries(Object.entries(event?.headers||{}).map(([k,v])=>[k.toLowerCase(),String(v)]));
    const method=event?.httpMethod||event?.requestContext?.httpMethod;
    const origin=h.origin||'';
    const send=(status,data)=>response(origin,status,data);
    if(!origins.has(origin))return send(403,{code:'origin'});
    if(method==='OPTIONS')return send(204);
    const settings=config(env);
    const effort=modelOptions(settings.model).reasoning_effort;
    if(method==='GET')return send(200,{v:1,model:settings.model,ready:settings.ready,external:true,limit:100,reasoning_effort:effort});
    if(method!=='POST')return send(405,{code:'method'});
    if(h['x-dns-panel']!=='1'||!/^application\/json(?:\s*;.*)?$/i.test(h['content-type']||''))return send(415,{code:'format'});
    let p;
    try{
      if(typeof event.body!=='string'||Buffer.byteLength(event.body)>24576)throw Error('length');
      const s=event.isBase64Encoded===true?Buffer.from(event.body,'base64').toString('utf8'):event.body;
      if(Buffer.byteLength(s)>14500)throw Error('length');
      p=parsePacket(JSON.parse(s));
    }catch(e){return send(400,{code:e.message==='private'?'private':'format'})}
    if(!settings.ready&&p.mode==='chat'&&!p.web)return send(200,{code:'no_model',ready:false,web:[]});
    if(p.mode==='chat'&&!p.docs.length&&!p.web)return send(200,{code:'no_evidence',ready:settings.ready,web:[]});
    const start=Date.now(),peer=peerId(event,h,env);
    let reserved;
    try{reserved=await account('reserve',p,peer)}catch{return send(503,{code:'quota_unavailable'})}
    const report=x=>({day:x.day,used:x.used,limit:x.limit});
    if(reserved.code!=='ok')return send(429,{code:reserved.code,quota:report(reserved)});
    let web=[],note='',state='empty',result={answer:'',input:0,output:0};
    let code='no_evidence';
    try{
      if(p.web){
        let phrase=p.question;
        if(p.prior&&/^(那|它|这|他们|该|上面|刚才|官网|还|最近|具体|继续|上一|为什么|结合|根据|解释|有哪些|列出|能否|给我|用一句|说得|对我们|请把|第二|第一)/.test(phrase)&&!/安克|Anker|绿联|UGREEN|海能|佳禾|奥海/i.test(phrase)){
          phrase+=' '+p.prior.split(' 上轮解读节选 ')[0].slice(0,105);
        }
        const ext=await search(phrase,{signal:AbortSignal.timeout(8000)});
        web=ext.items.slice(0,4);note=ext.note||'';
      }
      if(p.mode==='search'||!settings.ready){
        code=p.mode==='search'?(web.length?'sources':'no_evidence'):'no_model';
        state=web.length?'answered':'empty';
      }else if(p.docs.length||web.length){
        result=await generate(settings,p,web,{signal:AbortSignal.timeout(42000)});
        code=result.answer?'answered':'withheld';state=code;
      }
    }catch{state='unavailable';code='unavailable'}
    let bill=reserved;
    try{
      const settled=await account(state,p,peer,{input:result.input,output:result.output,external:web.length,ms:Date.now()-start});
      if(settled.code==='ok')bill=settled;
    }catch{/* 已占用的一次不会退回。禁止因结算超时重新调用模型。 */}
    return send(200,{v:1,code,ready:settings.ready,answer:result.answer||'',model:result.model||null,web,note,quota:report(bill),
      reasoning_effort:result.model?effort:undefined,usage:result.model?{input:result.input,output:result.output}:undefined});
  };
}
module.exports={main:createHandler(),createHandler,parsePacket};
