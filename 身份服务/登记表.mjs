/*
 * 登记服务的唯一 XLSX 写入器。业务记录从标准输入读入。
 * 输入中不允许出现用户输入的原始密码。输出文件交给 Python 复核后原子替换。
 */
import fs from 'node:fs/promises';
import { Workbook, SpreadsheetFile, FileBlob } from '@oai/artifact-tool';
import path from 'node:path';

const request = JSON.parse(await new Promise((ok, fail) => {
  const chunks=[];
  process.stdin.on('data', x=>chunks.push(x));
  process.stdin.on('error',fail);
  process.stdin.on('end',()=>ok(Buffer.concat(chunks).toString('utf8')));
}));
if(Object.keys(request).sort().join(',')!=='departments,people,roles,states,verifiers') throw Error('字段集合不完整');
const {people,verifiers,roles,departments,states}=request;
if(people.length!==verifiers.length||people.some(row=>row.length!==7)||verifiers.some(row=>row.length!==3)) throw Error('记录长度不合规');
const target=path.resolve(process.argv[2]), review=process.argv[3]==='--review';
const wb=Workbook.create({defaultFont:'Helvetica Neue'});
const specs=[
  {name:'人员登记',id:'DashboardAccounts',header:['用户编号','账号','姓名','部门','职位','登录状态','注册时间（北京时间）'],
   widths:[39,30,20,21,16,15,26],rows:people,tab:'#9E2131'},
  {name:'登录验证',id:'AccountVerification',header:['用户编号','验证方法','口令验证值（仅供服务读取）'],
   widths:[39,22,111],rows:verifiers,tab:'#576B7B'}
];
for (const spec of specs){
  const s=wb.worksheets.add(spec.name);
  s.showGridLines=true;s.tabColor=spec.tab;
  const col=String.fromCharCode(64+spec.header.length), last=Math.max(2,spec.rows.length+1);
  const all=s.getRange('A1:'+col+last);all.format.font={name:'Helvetica Neue',size:10,color:'#172A38'};
  all.format.verticalAlignment='center';all.format.rowHeight=22;
  s.getRange('A2:'+col+last).setNumberFormat('@');
  spec.widths.forEach((width,i)=>{s.getCell(0,i).format.columnWidth=width});
  s.getRange('A1:'+col+'1').values=[spec.header];
  if(spec.rows.length) s.getRangeByIndexes(1,0,spec.rows.length,spec.header.length).values=spec.rows;
  const t=s.tables.add('A1:'+col+last,true,spec.id);
  t.style='TableStyleLight1';t.showFilterButton=true;t.showBandedRows=false;
  const head=s.getRange('A1:'+col+'1');
  head.format.fill='#EAF0F4';head.format.rowHeight=27;head.format.horizontalAlignment='center';
  head.format.font={name:'Helvetica Neue',bold:true,size:10,color:'#193446'};
  if(spec.id==='DashboardAccounts'){
    s.getRange('G2:G'+last).setNumberFormat('yyyy-mm-dd hh:mm:ss');
    s.getRange('G2:G'+last).format.horizontalAlignment='right';
    for (const [column,values] of [['D',departments],['E',roles],['F',states]]){
      const range=s.getRange(column+'2:'+column+Math.max(11,last+1));
      if(column==='D' && spec.rows.some(row=>!values.includes(row[3]))) continue;
      range.dataValidation={rule:{type:'list',values}};
    }
    if(spec.rows.length)s.getRange('F2:F'+last).conditionalFormats.addCustom('=$F2="停用"',{fill:'#FBE6E8',font:{color:'#9E2131',bold:true}});
  }
  s.freezePanes.freezeRows(1);
}
wb.recalculate();
await fs.mkdir(path.dirname(target),{recursive:true});
const output=await SpreadsheetFile.exportXlsx(wb);
await output.save(target);
if(review){
  const check=await SpreadsheetFile.importXlsx(await FileBlob.load(target));
  for(const [i,spec] of specs.entries()){
    const s=check.worksheets.getItemAt(i);
    if(s.name!==spec.name||JSON.stringify(s.getRangeByIndexes(0,0,1,spec.header.length).values[0])!==JSON.stringify(spec.header))throw Error('表头校验失败');
    // 只保留布局预览和计数，绝不在日志打印用户或验证数据。
    if(!spec.rows.length){
      const render=await check.render({sheetName:s.name,range:'A1:'+(i?'C':'G')+'6',scale:1.2,format:'png'});
      await fs.writeFile(path.join(path.dirname(target),s.name+'.png'),new Uint8Array(await render.arrayBuffer()));
    }
    await check.inspect({kind:'table',range:s.name+'!A1:C2',include:'values,formulas',tableMaxRows:2,tableMaxCols:3});
  }
}
process.stdout.write('ok\n');

