"""从十份本机公开原件中定位可比数字。保留元值、页码、分部筛选范围与来源。"""
from pathlib import Path
import json,csv,hashlib,re,datetime
from decimal import Decimal as D
import pymupdf as pdf
ROOT=Path(__file__).resolve().parents[2]
Y=ROOT/'看板数据固化'/'源文件'
H=ROOT.parent/'工作资料'/'2026同业季刊'/'同业季刊-2026Q3更新'/'来源文件'
SAVE=ROOT/'看板'/'经营分析'/'资料'
PLAN={
 '安克创新':('300866','P80',7,53,23,20,4,4),
 '奥海科技':('002993','P251',8,71,25,16,3,4),
 '佳禾智能':('300793','P252',7,45,19,12,1,2),
 '海能实业':('300787','P253',8,37,14,14,2,2),
 '绿联科技':('301606','P254',8,63,24,19,5,5),
}
AMOUNT=r'(-?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})'
PCT=r'(-?[\d,]+\.\d{2})%'
def number(s):return D(s.replace(',',''))
def clean(t):return ''.join(t.split()).replace('−','-').replace('（续）','')
def page(d,n):
 t=clean(d[n-1].get_text())
 return re.sub(r'^.{0,55}?报告全文'+str(n),'',t)
def calc(doc,n):
 t=page(doc,n)
 def row(title):
  m=re.search(re.escape(title)+'（元）'+AMOUNT+AMOUNT+PCT,t)
  if not m:raise ValueError((title,n,doc.name))
  a,b,c=[number(x) for x in m.groups()]
  if b==0 or abs((a-b)/abs(b)*100-c)>D('0.015'):raise ValueError((title,doc.name,a,b,c))
  return dict(current=float(a),previous=float(b),yoy=float(c))
 return {'page':n,'revenue':row('营业收入'),'profit':row('归属于上市公司股东的净利润'),'core':row('归属于上市公司股东的扣除非经常性损益的净利润'),'cash':row('经营活动产生的现金流量净额')}
def staff(doc,n):
 t=page(doc,n-1)+page(doc,n)
 total=int(re.search(r'在职员工的数量合计（人）([\d,]+)',t).group(1).replace(',',''))
 s=t.split('专业构成人数（人）')[-1].split('合计')[0]
 jobs={x:int(y.replace(',','')) for x,y in re.findall(r'([\u4e00-\u9fff]+人员)([\d,]+)',s)}
 ed=t.rsplit('教育程度类别',1)[1].split('合计')[0].split('数量（人）')[-1]
 school={x:int(y.replace(',','')) for x,y in re.findall(r'([^\d,]+)([\d,]+)',ed)}
 if sum(jobs.values())!=total or sum(school.values())!=total:raise ValueError((total,jobs,school))
 return {'page':n,'total':total,'roles':jobs,'education':school}
def segments(doc,n,expected):
 a,b=page(doc,n),page(doc,n+1)
 if '毛利率比上年同期增减' not in a:raise ValueError('分部标题 '+doc.name)
 head=a.split('毛利率比上年同期增减',1)[-1]
 combined=head+b
 end=re.split('分销售模式|公司主营业务数据统计口径|四、非主营业务分析|（3）公司实物|□适用|☑适用',combined,1)[0]
 prod,area=end.split('分地区',1)
 prod=prod.split('分产品')[-1].removeprefix('或服务')
 pattern=re.compile(r'([^%0-9]{1,38}?)'+AMOUNT+AMOUNT+PCT+PCT+PCT+PCT)
 def items(part):
  out=[];covered=''
  for row in pattern.finditer(part):
   title=row[1];rev,cost,g,y,c,delta=map(number,row.groups()[1:])
   if not title or rev<=0 or cost<0 or abs(100*(rev-cost)/rev-g)>D('0.015'):raise ValueError((doc.name,title,rev,cost,g))
   out.append(dict(label=title,revenue=float(rev),cost=float(cost),gross=float(rev-cost),margin=float(g),growth=float(y),costGrowth=float(c),changePP=float(delta),page=n if row[0] in head else n+1))
   covered+=row[0]
  if covered!=part:raise ValueError((doc.name,'未解析',part[len(covered):][:130]))
  return out
 p=items(prod);z=items(area)
 if len(p)!=expected or len(z)<2:raise ValueError((doc.name,len(p),len(z)))
 return p,z
def consolidated(doc,key):
 """营业成本单独取合并利润表。营业总成本还包括期间费用，不用它求毛利。"""
 pg=next(i for i in range(1,len(doc)+1) if '其中：营业成本' in page(doc,i))
 text=page(doc,pg-1)+page(doc,pg)
 if '合并利润表' not in text:raise ValueError(('合并利润表未定位',doc.name))
 def pair(col):
  found=re.search(re.escape(col)+r'(?:七、\d{2})?'+AMOUNT+AMOUNT,text)
  if not found:raise ValueError((doc.name,pg,col))
  return [number(x) for x in found.groups()]
 rev,oldrev=pair('其中：营业收入');cost,oldcost=pair('其中：营业成本')
 assert [rev,oldrev]==[D(str(key['revenue'][k])) for k in ('current','previous')]
 gross,oldgross=rev-cost,oldrev-oldcost
 expenses={}
 for col in ('销售费用','管理费用','研发费用','财务费用'):
  val,prior=pair(col)
  expenses[col]={'current':float(val),'previous':float(prior),'ratio':float(val/rev*100),'previousRatio':float(prior/oldrev*100)}
 return dict(page=pg,cost=float(cost),previousCost=float(oldcost),gross=float(gross),previousGross=float(oldgross),
             margin=float(gross/rev*100),previousMargin=float(oldgross/oldrev*100),expenses=expenses)
def make():
 ha=json.loads((H/'公告元数据.json').read_bytes())
 urls={r[0]:r[5].split('#')[0] for r in csv.reader((ROOT/'看板数据固化/溯源表.csv').open(encoding='utf-8-sig')) if len(r)>5}
 head=[]
 for name,(stock,pid,pg,np,yp,hp,yn,hn) in PLAN.items():
  annual=Y/(name+'2025年报.pdf');m=ha[stock]['H1_2026'];half=H/m['localFile']
  for term,path,url,sp,expected in [('2025年报',annual,urls[pid],yp,yn),('2026半年报',half,m['pageUrl'],hp,hn)]:
   if not re.fullmatch(r'https://static\.cninfo\.com\.cn/finalpage/\d{4}-\d\d-\d\d/\d+\.PDF',url,re.I):raise ValueError('公告 URL 不合法')
   with pdf.open(path) as doc:
    evidence=clean(''.join(doc[i].get_text() for i in range(11)))
    if stock not in evidence or term[:4]+'年' not in evidence:raise ValueError('报告主体或期间错误 '+path.name)
    key=calc(doc,pg);p,z=segments(doc,sp,expected);staffdata=staff(doc,np) if path==annual else None
    total=key['revenue']['current'];prodShare=sum(i['revenue'] for i in p)/total
    if prodShare>1.000001 or abs(sum(i['revenue'] for i in z)/total-1)>.001:raise ValueError((name,term,prodShare,sum(i['revenue'] for i in z)/total))
    obj=dict(company=name,stock=stock,term=term,source=url,file=path.name,published=url.split('/')[-2],pages=len(doc),sha256=hashlib.sha256(path.read_bytes()).hexdigest(),key=key,staff=staffdata,products=p,regions=z,disclosedPct=round(prodShare*100,2))
    obj['consolidated']=consolidated(doc,key)
    head.append(obj)
    print(name,term,'产品分项',len(p),'地区分项',len(z),'覆盖',obj['disclosedPct'],'人员',staffdata and staffdata['total'])
 SAVE.mkdir(parents=True,exist_ok=True)
 (SAVE/'同业报告.json').write_text(json.dumps({'schema':1,'reports':head},ensure_ascii=False,indent=2),encoding='utf8')
if __name__=='__main__':make()

