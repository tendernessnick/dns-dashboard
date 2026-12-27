"""独立的智联招聘输入管道。BOSS 仅构造防重集合，绝不向智联输出任何 BOSS 岗位或薪资。"""
from pathlib import Path
from collections import Counter
from decimal import Decimal as D
import csv,re,unicodedata,json,hashlib
ROOT=Path(__file__).resolve().parents[2]
INPUT=ROOT/'同业招聘信息搜集'
ZDIR=INPUT/'智联招聘'/'2026-12-27'
BFILE=INPUT/'标准汇总'/'2026-12-26'/'同业招聘_20261226_非实习明细.csv'
OUT=ROOT/'看板'/'经营分析'/'资料'
AUD=ROOT/'看板数据固化/专项批次/20261227/招聘'
BOARD={
 '海能实业':('东莞市海能电子有限公司','东莞市海能电子有限公司','CZL1358998390',38,'全资子公司，2025 年报第 5 页'),
 '奥海科技':('东莞市奥海科技股份有限公司','奥海科技','CZ568906420',22,'上市公司本体，企业页工商信息已核对'),
}
ABSENT=[
 dict(name='安克创新',status='企业页为空',note='企业检索卡显示在招 0 个，未纳入下方的精选推荐。',url='https://www.zhaopin.com/companydetail/jobs-CZ462141910/'),
 dict(name='佳禾智能',status='未核得清单',note='本体和关联企业检索未取得可复核的岗位列表。',url='https://www.zhaopin.com/jobs/?jl=548&pageMode=search&kw=佳禾智能科技股份有限公司'),
 dict(name='绿联科技',status='未核得清单',note='同名的青岛企业和物业公司已排除。',url='https://www.zhaopin.com/jobs/?jl=548&pageMode=search&kw=深圳市绿联科技股份有限公司')]
def norm(t):return re.sub(r'[^A-Z0-9\u4e00-\u9fff]','',unicodedata.normalize('NFKC',t).upper())
def base(t):
 s=norm(re.sub(r'（[^）]*）|\([^)]*\)','',t))
 return re.sub(r'^(高级|中级|资深|初级|高級|急招)','',s)
def related(t):
 """只生成同城复核标签。不能据相同标签确认是同一职位或同一编制。"""
 v=norm(t)
 # 质量工程师简称通常省略职级、中文职名或物料分工。不同简称仍分别核验。
 m=re.search(r'(?<![A-Z])([SCDP]QE)(?![A-Z])',v)
 if m:return '质量工程简称'+m[1]
 if '售后' in v and '维修' in v and '工程师' in v:return '售后维修语序'
 if re.fullmatch(r'(?:外贸|业务)跟单(?:员|专员)?',v):return '业务及外贸跟单'
 if '采购' in v and '电源' in v and '工程师' in v:return '电源采购工程'
 return None
def wage(raw):
 m=re.fullmatch(r'(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)(万|元|千|[Kk])(?:·(\d+)薪)?',raw)
 if not m:return (None,None,None)
 k={'万':D(10),'元':D('.001')}.get(m[3],D(1))
 a,b=D(m[1])*k,D(m[2])*k
 if not 0<a<=b<=500 or m[4] and not 1<=int(m[4])<=36:raise ValueError('薪资需核对')
 return float(a),float(b),int(m[4]) if m[4] else None
def field(title):
 v=norm(title)
 for label,pat in [('生产制造与质量','SQE|CQE|DQE|PQE|AOI|^ME工程师|SMT设备|工艺|生产|普工|操作工|质量|SMT程序|维修'),
                   ('供应链与采购物流','采购|物料|仓管|报关|物控'),
                   ('销售与大客户','销售|跟单|外贸'),
                   ('研发技术','测试|电子工程师|结构工程师|硬件|软件|安规'),
                   ('职能支持','会计')]:
  if re.search(pat,v):return label
 return '综合或待定'
def check_company(path,company,boss):
 legal,display,code,expected,relation=BOARD[company]
 d=json.loads(path.read_bytes())
 if (d.get('platform'),d.get('source'),d.get('legalName'),d.get('displayName'),d.get('companyCode'),d.get('reportedCount'),d.get('readAt'))!=('zhaopin','智联招聘',legal,display,code,expected,'2026-12-27'):
  raise ValueError('平台或主体不符')
 if d['fields']!=['职位','薪资','地点','标签'] or len(d['pages'])!=(expected+19)//20:raise ValueError('列表缺页')
 origin='https://www.zhaopin.com/companydetail/jobs-'+code
 seen=set();rows=[];exclude=[]
 for idx,p in enumerate(d['pages'],1):
  valid=[origin+'?p='+str(idx)]+([origin+'/'] if idx==1 else [])
  if p['url'] not in valid or p['page']!=idx or len(p['rows'])!=min(20,expected-(idx-1)*20):raise ValueError('分页或来源错误')
  for i,row in enumerate(p['rows'],1):
   if len(row)!=4 or not all(isinstance(v,str) and len(v)<=360 for v in row):raise ValueError('仅接受白名单列')
   title,pay,loc,tags=row;rid=f'Z-{code}-{idx:02d}-{i:02d}'
   if re.search(r'女士|先生|微信|电话[:：]|网址|(?:https?|file):|@|(?<!\d)1[3-9]\d{9}(?!\d)|zhipin\.com|猎聘|BOSS直聘|<|>', ' '.join(row),re.I):raise ValueError('拒绝与岗位分析无关的信息')
   city,_,district=loc.partition(' ');k=(company,norm(title),city);simple=(company,base(title),city)
   if not title or not city:raise ValueError('缺少职位或城市')
   reason=None
   if re.search('实习|在校生',title+' '+tags):reason='实习或在校生'
   elif tuple(row) in seen:reason='智联内部四列完全相同'
   elif (company,norm(title)) in boss[0]:reason='同公司同名，跨平台待复核'
   elif simple in boss[1]:reason='同公司同城，去级别和括号后同名'
   elif related(title) and (company,related(title),city) in boss[2]:reason='同公司同城，相似名称待复核 · '+related(title)
   seen.add(tuple(row));spec=tags.split('、');ed=next((v for v in spec if v in ('高中','初中','中专/中技','大专','本科','硕士','博士','学历不限')),'未显示')
   years=next((v for v in spec if re.fullmatch(r'经验不限|不限|应届生|[0-9]+(?:-[0-9]+)?年(?:以上|以下|以内)?',v)),'未显示')
   lo,hi,m=wage(pay)
   if not reason and lo is None:reason='非标准月薪，待复核'
   if reason:
    exclude.append(dict(id=rid,company=company,title=title,city=city,reason=reason,page=idx));continue
   rows.append(dict(id=rid,company=company,page=idx,title=title,city=city,district=district,education=ed,experience=years,
                    function=field(title),pay=pay,low=lo,high=hi,months=m,skills=[s for s in spec if s not in (ed,years) and s]))
 if len(rows)+len(exclude)!=expected:raise ValueError('未闭合的岗位数量')
 return dict(name=company,legal=legal,code=code,relation=relation,url=origin+'/',observed=expected,held=len(exclude),included=len(rows),pages=[p['url'] for p in d['pages']]),rows,exclude
def main():
 source=list(csv.DictReader(BFILE.open(encoding='utf-8-sig')))
 if len(source)!=1935 or not all(r['来源URL'].startswith('https://www.zhipin.com/') and r['采集日期']=='2026-12-26' for r in source):raise ValueError('需刷新原始平台的比对基准')
 boss=({(r['公司简称'],norm(r['岗位title'])) for r in source},
       {(r['公司简称'],base(r['岗位title']),r['市'].removesuffix('市')) for r in source},
       {(r['公司简称'],related(r['岗位title']),r['市'].removesuffix('市')) for r in source if related(r['岗位title'])})
 out=dict(schema=1,platform='zhaopin',date='2026-12-27',companies=[],rows=[],unavailable=ABSENT)
 held=[];audit={'platform':'zhaopin','sources':{},'compareOnlySha256':hashlib.sha256(BFILE.read_bytes()).hexdigest()}
 for c,(name,*_) in BOARD.items():
  path=ZDIR/(name+'.json');company,rows,ex=check_company(path,c,boss)
  audit['sources'][name]=hashlib.sha256(path.read_bytes()).hexdigest()
  out['companies'].append(company);out['rows'].extend(rows);held.extend(ex)
 audit.update(held=held,totals=out['companies'],count=len(out['rows']),excluded=len(held),reasons=dict(Counter(x['reason'] for x in held)),ruleVersion='2026-12-27.2')
 out['ruleVersion']=audit['ruleVersion']
 # 只允许向问答公开智联本身的排除标题，说明为何不可用于薪资分析；不提供被隔离的金额或另一平台明细。
 out['heldTitles']=[{k:r[k] for k in ('company','title','city')} for r in held if r['reason'].startswith('同公司')]
 if len(set(r['id'] for r in out['rows']))!=audit['count']:raise ValueError('重复定位符')
 for target,data in [(OUT/'智联招聘.json',out),(AUD/'智联招聘_隔离核对.json',audit)]:
  target.parent.mkdir(parents=True,exist_ok=True)
  target.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')
 print({c['name']:(c['observed'],c['held'],c['included']) for c in out['companies']},len(out['rows']),[(r['title'],r['reason']) for r in held])
if __name__=='__main__':main()

