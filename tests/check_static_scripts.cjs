'use strict';
/* 只解析候选页面的可执行脚本，不执行脚本，不发起网络请求。 */
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function verify(folder,files){
  let count=0;
  for(const file of ['data.js',...files]){
    if(!/^[a-z][a-z0-9_-]*\.(?:js|html)$/i.test(file))throw Error('候选文件名不合法');
    const buf=fs.readFileSync(path.join(folder,file),'utf8');
    if(file==='data.js'){
      new vm.Script(buf,{filename:file,displayErrors:false});
      count++;continue;
    }
    const scripts=[];
    for(const [,attrs,code] of buf.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){
      if(/\bsrc\s*=/.test(attrs)||!code.trim())continue;
      if(/type\s*=\s*["']application\/json["']/i.test(attrs)){JSON.parse(code);continue}
      if(/type\s*=\s*["'](?!text\/javascript|application\/javascript)/i.test(attrs))continue;
      const name=attrs.match(/\bid=["']([^"']+)["']/)?.[1]||'inline-'+(scripts.length+1);
      new vm.Script(code,{filename:file+'#'+name,displayErrors:false});
      scripts.push(name);count++;
    }
    if(!scripts.length||/\bid="da-data"/.test(buf)&&!scripts.includes('da-engine'))throw Error(file+' 缺少可执行脚本');
  }
  return count;
}
if(require.main===module){
  try{
    const [folder,...files]=process.argv.slice(2);
    if(!folder||!files.length)throw Error('请传入候选目录和页面文件名');
    console.log('语法校验通过，共 '+verify(folder,files)+' 个脚本。');
  }catch(e){
    // 不把页面数据或脚本正文复制进运行报告。
    const loc=String(e.stack).match(/[a-z0-9_]+\.html#[a-z0-9_-]+:\d+/i);
    console.error('脚本无法解析',loc?.[0]||'',e.name,String(e.message).slice(0,100));process.exitCode=2;
  }
}
module.exports={verify};
