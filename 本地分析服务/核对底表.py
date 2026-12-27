"""只带项目公开市场资料的派生表。薪酬与人工输入、账号配置、私有路径和运行日志不进入底表。"""
from pathlib import Path
import csv,re,hashlib,html,shutil,json,os
ROOT=Path(__file__).resolve().parents[1]
SOURCE=ROOT/'看板数据固化/专项批次/20261227'
TABLES=[
 ('七站类目核对',89,'先从这里找品类和节点。榜单、扩展池和分页结果分列。原币销额不能跨站直接相加。'),
 ('头部品牌与NOVOO',897,'按站点、节点和样本口径筛选，再核对品牌件数和分母。仅榜单内的估量，不能代表所有卖家。'),
 ('跨节点去重样本',41,'同站同品类合并多个节点后按父体去重。先看有效覆盖，再看份额是否可用。'),
 ('各月类目趋势',2073,'用同一节点的完整月比较历史和回测。这里的月榜与当日可见前百榜单不共用分母。'),
 ('分站点品牌月量',506,'NOVOO 的品牌历史正值样本。缺值保留空白。意大利 2026 年 8 月缺失，未用旧批次或单品趋势填充。'),
 ('同款相邻月',484,'只对照同一站点、同一大类、相邻两个月都有正值且 ASIN 和父体一致的样本。少于三款不作增长判断。'),
 ('品牌月度与趋势对账',6726,'按月份和 ASIN 核对两类入口。原始金额保留源字段，不把币制有疑问的数字用于跨站比较。'),
 ('两入口月量差异',572,'两个入口同月都有正值而估量不同的记录。保留两个数值，不取均值，也不选较高值。'),
 ('品牌待核与排除',544,'未计入品牌销量的候选及具体排除理由。不得视作零销量。'),
 ('逐类目预测表现',267,'同一站点和节点，提前一、二、三个月分别评估。先看样本是否足够、基线误差和是否需要谨慎使用。'),
 ('逐起点回测',1530,'逐期列出当时可用的最后一个月、目标月、观察值、模型和持平基线。不可用当月数据反向训练本次结果。')]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def make(folder):
 loc=Path(folder)/'核对底表'
 if loc.resolve()!=loc.absolute():raise ValueError('底表目录不可为链接')
 loc.mkdir(exist_ok=True)
 pages=[];info={}
 for i,(source,count,note) in enumerate(TABLES,1):
  src=SOURCE/('回测' if i>=10 else 'Sorftime')/(source+'.csv')
  if src.resolve()!=src.absolute():raise ValueError('引用路径不能为链接')
  rows=list(csv.reader(src.open(encoding='utf-8-sig',newline='')))
  if len(rows)!=count+1 or len({len(r) for r in rows})!=1:raise ValueError('监管批次行数不同，请先复核 '+source)
  for row in rows:
   for cell in row:
    if re.search(r'(?i)https?://|file:|[a-z]:[\\/]|api[-_]?key|authorization:|(?:^|\W)(?:token|private_key)=',cell):raise ValueError('非底表字段 '+source)
    if re.search(r'^[\s\x00-\x1f]*[=+\-@＝＋－＠]',cell) and not re.fullmatch(r'[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?',cell):raise ValueError('内容需按文本导出 '+source)
  target=loc/(str(i).zfill(2)+'_'+source+'.csv')
  if target.resolve()!=target.absolute():raise ValueError('目标路径不能为链接')
  tmp=target.with_suffix('.csv.part')
  if tmp.exists():raise FileExistsError(tmp.name)
  shutil.copyfile(src,tmp)
  if sha(tmp)!=sha(src):raise ValueError('复制核验失败')
  os.replace(tmp,target)
  info[target.name]={'records':count,'sha256':sha(target)}
  pages.append(f'<section><b>{i:02d}</b><div><h2><a href="{target.name}" download>{html.escape(source)}</a></h2><p>{html.escape(note)}</p></div><span>{count:,} 行</span></section>')
 from 竞品底表 import render
 rival_info,rival_panels=render(folder,len(TABLES))
 info.update(rival_info)
 pages=rival_panels+pages
 tag=json.loads((loc.parent/'dashboard/manifest.json').read_bytes())['build_id']
 (loc/'底表清单.json').write_text(json.dumps({'build':tag,'files':info},ensure_ascii=False,indent=2),encoding='utf8')
 doc="""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>深圳和宏 · 市场与回测底表</title><style>
*{box-sizing:border-box}body{margin:0;background:#f4f2ec;color:#212726;font:15px/1.65 'Microsoft YaHei UI','PingFang SC',sans-serif}main{max-width:850px;margin:auto;padding:26px 24px 42px}nav{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px;font-size:14px;padding-bottom:12px;border-bottom:2px solid #232724}h1{font:700 clamp(28px,4vw,38px)/1.4 SimSun,serif;margin:28px 0 12px}
h2{font-size:17px;font-weight:600;margin:0}p{margin:5px 0 0}a{color:#005e53;text-underline-offset:4px}a:hover{color:#8b2026}p,footer,span{color:#505857}section{display:grid;grid-template-columns:28px 1fr auto;padding:17px 2px;gap:18px;border-bottom:1px solid #bcbfba}b{font:600 15px/2 'Segoe UI';color:#8b212b}span{font:600 14px/2 'Segoe UI','Microsoft YaHei UI',sans-serif}aside{border-left:3px solid #28655f;background:#e8ede8;padding:14px 19px;margin:22px 0 10px}footer{margin-top:22px;font-size:13px;overflow-wrap:anywhere}a:focus-visible{outline:3px solid #10528e;outline-offset:3px}
@media(max-width:520px){main{padding:14px}section{grid-template-columns:24px 1fr;gap:4px 12px}span{grid-column:2;font-weight:400}h2{font-size:16px}}</style>
<main><nav><strong>深圳和宏　/　内部研究</strong><a href="../经营晨读.html">返回经营晨读</a></nav>
<h1>竞品销售、市场与回测底表</h1><p>先看品牌、商品与同款观察。主批采集于 2026 年 12 月 27 日，10 个额外细类为美国站 11 月归档。点击表名打开或保存 CSV。</p>
<aside>查品牌份额时，先固定站点和细分类目，再核对样本口径及分母。榜单、扩展池、分页检索和品牌月快照都不能互相相除。百分比列已经乘以 100。按文本导入节点、ASIN 与月份，可保留原始写法。</aside>
""" + ''.join(pages)+f'<footer>US 美国　 GB 英国　 DE 德国　 FR 法国　 IT 意大利　 ES 西班牙　 JP 日本<br>来源为 Sorftime 第三方估量，不能代替店铺净订单。所有表均可离线打开。<br>对应看板 {tag}</footer></main></html>'
 (loc/'打开底表索引.html').write_text(doc,encoding='utf8')
 return info
if __name__=='__main__':
 import sys
 print(len(make(Path(sys.argv[1]).resolve())))

