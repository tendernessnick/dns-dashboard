"""智联关联主体单列观察。只发布保守筛查后的线索，不并入母公司、其他平台或同口径主样本。"""
from pathlib import Path
import json,csv,hashlib,unicodedata,re,collections,statistics
from 智联分源 import INPUT,ZDIR,BFILE,OUT,AUD,norm,wage,field,related
ROOT=Path(__file__).resolve().parents[2]
SOURCE=ZDIR/'关联主体'
ROSTER={
    'CZ364746580':('海盈智联','深圳市海盈智联实业有限公司',21,70),
    'CZ593501120':('志泽科技','深圳市志泽科技有限公司',19,60)
}
def plain(t):
 t=re.sub(r'\([^)]*\)','',unicodedata.normalize('NFKC',t))
 return re.sub(r'^(?:(?:高级|资深|中级|初级))+','',norm(t))
def job_family(t):
 s=norm(t)
 if 'LAYOUT' in s and ('PCB' in s or '电源' in s or '电子' in s or '工程师' in s):return '电路布板'
 if '电子工程师' in s:return '电子工程'
 if '电源' in s and ('电源工程师' in s or '电源研发工程师' in s):return '电源工程'
 if '设计质量' in s or 'DQE' in s:return '设计质量'
 if '项目经理' in s and not re.search('软件|电商|行政|品牌|公关|咨询',s):return '硬件项目管理'
 if '项目工程师' in s and not '软件' in s:return '硬件项目工程'
 return related(t)
def maprole(t):
 if re.search('项目专员|项目工程师|项目经理|产品专员',t):return '产品与项目'
 if re.search('IE工程师|QC主管|PE主管|生产|SQE|质量',t,re.I):return '生产制造与质量'
 if re.search('计划员|物控|报价|采购',t):return '供应链与采购物流'
 if re.search('模具|研发|电源工程师|电子工程',t):return '研发技术'
 return field(t)
def compile_packet():
 old=[r for r in csv.DictReader(BFILE.open(encoding='utf-8-sig')) if r['公司简称']=='绿联科技']
 if len(old)!=616:raise ValueError('需复核跨平台参照批次')
 assert all(r['来源URL'].startswith('https://www.zhipin.com/') and r['采集日期']=='2026-12-26' for r in old)
 titles={norm(r['岗位title']) for r in old}
 citynames={(r['市'].removesuffix('市'),plain(r['岗位title'])) for r in old}
 citygroups={(r['市'].removesuffix('市'),job_family(r['岗位title'])) for r in old if job_family(r['岗位title'])}
 report=next((ROOT.parent/'工作资料/2026同业季刊/同业季刊-2026Q3更新/来源文件').rglob('301606*年半年度报告.pdf'))
 import pymupdf
 with pymupdf.open(report) as d:
  text=''.join(d[138].get_text().split())
 packet={'platform':'zhaopin','schema':1,'date':'2026-12-27','ruleVersion':'affiliate.1','group':'绿联科技','report':'2026半年报','page':139,'companies':[],'rows':[],'heldTitles':[],'unavailable':[]}
 audit={'board':'智联招聘 · 关联法人观察','group':'绿联科技','countInMain':0,'held':[],'sources':{},'reportPage':139,'reportSha256':hashlib.sha256(report.read_bytes()).hexdigest()}
 for code,(name,legal,n,share) in ROSTER.items():
  if not re.search(legal+r'.{0,50}产品研发及生产'+str(share)+r'\.00%',text):raise ValueError('合并归属关系需重核')
  file=SOURCE/(legal+'.json');raw=json.loads(file.read_bytes())
  audit['sources'][name]=hashlib.sha256(file.read_bytes()).hexdigest()
  if (raw['source'],raw['platform'],raw['legalName'],raw['displayName'],raw['companyCode'],raw['readAt'],raw['reportedCount'])!=('智联招聘','zhaopin',legal,legal,code,packet['date'],n):raise ValueError('企业归属不符')
  if raw['fields']!=['职位','薪资','地点','标签'] or len(raw['pages'])!=(n+19)//20:raise ValueError('页面列数或页数不符')
  link='https://www.zhaopin.com/companydetail/jobs-'+code;seen=set();incl=0;rejected=collections.Counter()
  for pn,pg in enumerate(raw['pages'],1):
   if pg['page']!=pn or len(pg['rows'])!=min(20,n-20*(pn-1)) or pg['url'] not in [link+'?p='+str(pn)]+([link+'/'] if pn==1 else []):raise ValueError('分页错误')
   for j,(title,pay,place,tags) in enumerate(pg['rows'],1):
    if re.search(r'联系人|女士|先生|微信|网址|@|https?[:]|简历|(?<!\d)1[3-9]\d{9}(?!\d)|BOSS|<|>',title+pay+place+tags,re.I):raise ValueError('意外个人或跨源字段')
    city,_,district=place.partition(' ');family=job_family(title);rid='ZA-%s-%02d-%02d'%(code,pn,j)
    internal=city,plain(title),pay
    reason=None
    if norm(title) in titles:reason='同集团同名待核'
    elif (city,plain(title)) in citynames:reason='同集团同城标准化职名近似'
    elif family and (city,family) in citygroups:reason='同集团同城相近岗位族待核'
    elif internal in seen:reason='同企业同城职名与薪资相同，重复候选'
    seen.add(internal);low,high,months=wage(pay)
    if not low:reason='薪资口径待核'
    if reason:
     rejected[reason]+=1
     audit['held'].append(dict(id=rid,company=name,title=title,city=city,reason=reason))
     packet['heldTitles'].append(dict(company=name,title=title,city=city));continue
    spec=tags.split('、')
    education=next((v for v in spec if v in ('高中','初中','中专/中技','大专','本科','硕士','博士','学历不限')),'未显示')
    exp=next((v for v in spec if re.fullmatch(r'经验不限|不限|应届生|[0-9]+(?:-[0-9]+)?年(?:以上|以下|以内)?',v)),'未显示')
    packet['rows'].append(dict(id=rid,company=name,page=pn,title=title,city=city,district=district,education=education,experience=exp,function=maprole(title),pay=pay,low=low,high=high,months=months,skills=[v for v in spec if v not in (education,exp) and v]))
    incl+=1
  assert n==incl+sum(rejected.values())
  packet['companies'].append(dict(name=name,legal=legal,code=code,relation='绿联科技控股子公司，2026 半年报第 139 页，直接持股 '+str(share)+'%',url=link+'/',observed=n,held=sum(rejected.values()),included=incl,pages=[p['url'] for p in raw['pages']],reasons=dict(rejected)))
 audit['basis']=packet['companies']
 audit['observed']=sum(c['observed'] for c in packet['companies']);audit['included']=len(packet['rows'])
 assert len(set(r['id'] for r in packet['rows']+audit['held']))==audit['observed']==40
 for f,obj in [(OUT/'智联关联.json',packet),(AUD/'智联关联主体_隔离核对.json',audit)]:
  f.parent.mkdir(parents=True,exist_ok=True)
  f.write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding='utf8')
 print([(c['name'],c['observed'],c['held'],c['included'],c['reasons']) for c in packet['companies']])
 print([(r['id'],r['title'],r['city']) for r in packet['rows']])
if __name__=='__main__':compile_packet()

