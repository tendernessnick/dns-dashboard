"""从实际交付候选内联数据制作可离线阅读的简报，链接到该版本的具体工具。"""
from pathlib import Path
import re,json,html,csv,collections,datetime,base64
ROOT=Path(__file__).resolve().parents[1]
def make(folder):
 from 七站速查 import panel as compare_panel,STYLE as comparison_style
 from 竞品底表 import morning
 folder=Path(folder)
 raw=(folder/'dashboard/hr.html').read_text('utf-8-sig')
 data=json.loads(re.search(r'id="da-data">([^<]+)</script>',raw)[1])
 market=data['market'];own=data['own'];jobs=data['jobs'];reports=data['filings']['reports']
 n=lambda v:f'{v:,}' if v is not None else '—'
 dec=lambda v:f'{v:.2f}' if v is not None else '—'
 text=html.escape
 mo=own['last']
 get=lambda s,g:next((r for r in own['groups'] if r['site']==s and r['group']==g),None)
 feat=[(s,get(s,'hub')) for s in market['sites']]
 denom=max((x['history'][-1][1] or 0) for s,x in feat)
 def row(s,r):
  _,vol,pop,unknown=r['history'][-1];_,count,prior,after=r['matchedPairs'][-1];share=100*(after/prior-1) if prior and after and count>=3 else None
  delta=f'{share:+.1f}%' if share is not None else '样本少'
  c='raise' if share and share>0 else 'drop' if share else ''
  return f'<tr><th><a href="dashboard/marketing.html?site={s}&amp;category=dock#work-own">{market["sites"][s]}</a></th><td class="bar"><span style="width:{(vol or 0)*100/denom:.2f}%"></span></td><td>{n(vol)}</td><td>{pop}</td><td>{count}</td><td class="{c}">{delta}</td></tr>'
 rows=''.join(row(s,r) for s,r in sorted(feat,key=lambda v:v[1]['history'][-1][1] or 0,reverse=True))
 ast=next(r for r in reports if r['company']=='奥海科技' and r['term']=='2026半年报')
 ic=next(r for r in ast['products'] if r['label'].startswith('集成电路'))
 figures=ast['key']
 score=json.loads((ROOT/'看板数据固化/专项批次/20261227/回测/回测复算.json').read_bytes());test=score['steps']['2']['counts']
 baseline=json.loads((folder/'dashboard/manifest.json').read_bytes())
 tests=sum(test.values())
 batch=next(r for r in market['nodes'] if r['site']=='DE' and r['sub']=='dock')
 brand=batch['top']['own']
 logos=re.search(r'<img class="brand-logo" src="(data:image/[^"]+)"',raw)
 logo='<img alt="DNS 深圳和宏" src="'+logos[1]+'">' if logos else '<b>深圳和宏</b>'
 paths=[('战略','五家公司报告','dashboard/index.html#work-reports','从营收下钻到合并毛利与现金流。'),('人力','分平台看岗位','dashboard/hr.html#jobs-zhaopin','核对公司、薪酬口径和待核记录。'),
        ('产品','竞品验证','dashboard/product.html#work-product','并排核对规格、宣传和试验条件。'),('设计','结构与体验','dashboard/design.html#work-product','把体验线索转成验证清单。'),
        ('销售','订单与交期','dashboard/marketing.html#work-orders','核对锁单、发货、逾期与在途天数。'),('运营','海运天气','dashboard/marketing.html#work-marine','先对齐海区和时段，再向船代核实。'),
        ('财务','汇率试算','dashboard/index.html#work-fx','比较基准、锁汇和费用情景。'),('人效','人均测算','dashboard/hr.html#work-people','区分产值、营收、利润与平均在岗人数。')]
 links=''.join(f'<a class="nav" href="{href}"><small>{k}</small><strong>{title}</strong><span>{note}</span></a>' for k,title,href,note in paths)
 def proof(name):
  a=get(name,'hub')['matchedPairs'][-1];return f'{a[1]} 款，{n(a[2])} → {n(a[3])} 件'
 pos=jobs['companies'];total=sum(x['observed'] for x in pos);hold=sum(x['held'] for x in pos)
 prior=next((x for x in own['archive']['items'] if x['site']=='IT'),None)
 hist=own['audit']['compared'];diff=hist['两入口数值不同']
 gate='保留质量提示' if baseline['gate_level']=='degraded' else '构建已核验'
 doc=f'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>深圳和宏 · 经营晨读 | {market["asOf"]}</title>
<style>
*{{box-sizing:border-box}}body{{margin:0;background:#f3f2ed;color:#192022;font:15px/1.78 "Microsoft YaHei UI","PingFang SC",sans-serif}}main{{max-width:1100px;margin:auto;padding:20px 38px 44px}}header,.lead,footer,.split{{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap}}header{{border-bottom:2px solid #24292a;padding:9px 0 18px}}header img{{max-width:118px;max-height:38px}}header span,small,.foot{{font-size:13px;color:#626663}}.lead{{padding:36px 0 25px}}h1,h2,h3,p{{margin:0}}h1{{font:700 clamp(29px,4vw,46px)/1.35 'SimSun','Songti SC',serif;letter-spacing:.015em}}.lead p{{margin-top:6px;color:#515855}}h2{{font-size:22px;line-height:1.5}}h3{{font-size:17px}}a{{color:#105e55;text-underline-offset:4px}}.cta{{background:#92232b;color:white;padding:10px 20px;border-radius:7px;text-decoration:none;font-weight:600}}.sheet{{padding:26px 30px;background:#fffefa;border:1px solid #dcdcd5;border-top:3px solid #1c655d}}.grid{{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:32px;align-items:start;margin-top:20px}}.aside{{border-left:1px solid #d9ddd6;padding-left:23px}}.aside h3{{color:#8b212c;margin-bottom:7px}}.aside p+p,.pair p+p{{margin-top:10px}}.aside p{{font-size:14px}}.sub{{color:#646a67;margin:5px 0 12px;font-size:13px}}table{{width:100%;border-collapse:collapse;font:15px/1.5 'Segoe UI','Microsoft YaHei',sans-serif;font-variant-numeric:tabular-nums}}th,td{{padding:9px 7px;text-align:right;border-bottom:1px solid #e8e8e2;white-space:nowrap}}thead th{{color:#5c6562;font-size:13px;font-weight:500}}th:first-child{{text-align:left;padding-left:0}}.bar{{width:34%;vertical-align:middle}}.bar span{{display:block;background:#20695e;border-radius:2px;height:10px}}.raise{{color:#8c1c29;font-weight:650}}.drop{{color:#146052;font-weight:650}}.pair{{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:30px;margin:26px 0}}.pair section{{border-top:1px solid #222;padding-top:17px}}.pair p{{margin:9px 0}}.pair a{{font-weight:650}}.navs{{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-top:1px solid #313635;gap:0 23px;margin:12px 0 23px}}.nav{{display:flex;flex-direction:column;text-decoration:none;padding:14px 0;border-bottom:1px solid #cdcec6;color:#192022}}.nav strong{{font-size:17px}}.nav:hover strong{{color:#92232b;text-decoration:underline}}.nav span{{font-size:13px;color:#545b59}}.note{{background:#e7ede8;padding:20px 24px;border-left:3px solid #225b51;margin:24px 0}}.note p{{font-size:14px;margin-top:5px}}.foot{{margin:13px 0}}footer{{border-top:1px solid #b9bcb7;padding-top:12px;margin-top:25px;font-size:12px;color:#555f5b}}a:focus-visible{{outline:3px solid #1062a8;outline-offset:3px}}@media(max-width:860px){{.grid{{grid-template-columns:1fr;gap:18px}}.navs{{grid-template-columns:repeat(2,minmax(0,1fr))}}.aside{{padding:0;border:0}}.pair{{grid-template-columns:1fr}}}}@media(max-width:610px){{main{{padding:9px 15px 26px}}.sheet{{padding:15px 13px}}.lead{{padding:23px 0}}.bar{{display:none}}th,td{{padding:9px 4px;font-size:13px}}thead th{{font-size:11px}}h2{{font-size:19px}}.note{{padding:14px}}.navs{{gap:0 12px}}header img{{max-width:92px}}header span{{font-size:12px}}}}@media(max-width:364px){{tr>*:nth-child(5){{display:none}}}}@media print{{body{{background:#fff}}main{{padding:0}}.cta{{display:none}}.sheet,section,tr{{break-inside:avoid}}}}
{comparison_style}
.rvm .rvt{{min-width:0;overflow:auto}}.rvm .grid>*{{min-width:0}}.rvm td,.rvm th{{white-space:nowrap}}.rvm table{{min-width:440px}}.rvm .aside a{{overflow-wrap:anywhere}}.rvm .foot{{white-space:normal}}
@media(max-width:640px){{.rvm .grid{{display:block}}.rvm .rvt{{margin-bottom:14px}}.rvm .rvt table{{min-width:0;width:100%;table-layout:auto;font-size:12px}}.rvm .rvt td,.rvm .rvt th{{padding:8px 2px;font-size:12px}}.rvm .rvt thead th{{font-size:11px;white-space:normal}}}}
@media(max-width:365px){{.rvm .rvt td,.rvm .rvt th{{font-size:11px;letter-spacing:-.2px}}.rvm.sheet{{padding:12px 9px}}}}
</style><main><header>{logo}<span>经营晨读　/　{market['asOf']}　/　内部研究</span></header>
<div class="lead"><div><h1>竞品销量与销售额</h1><p>逐款核对，分站比较　·　<a href="核对底表/打开底表索引.html">查看 15 张核对底表</a></p></div><a class="cta" href="dashboard/index.html">进入五部门看板</a></div>
{morning(folder)}
<article class="sheet"><h2>NOVOO 扩展坞在意大利与西班牙的同款走势相反</h2><p class="sub">2026 年 11 月品牌快照，含 USB 集线器与扩展坞。展示正值样本，按站点独立统计。</p>
<div class="grid"><div><table><thead><tr><th>站点</th><th class="bar"></th><th>样本件数</th><th>父体数</th><th>同款数</th><th>同款环比</th></tr></thead><tbody>{rows}</tbody></table>
<p class="foot">同款要求 10 月、11 月的商品编号和父体都相同，且两个月均有正销量。少于 3 款时不报增幅。点击站点查看逐月证据。</p></div>
<div class="aside"><h3>销售先核对两组货号</h3>
<p>意大利可比 {proof('IT')}。西班牙可比 {proof('ES')}。分别核对是否有促销、缺货或变体迁移，暂不据此调整整站备货。</p>
<p>德国当月样本虽有 {n(get('DE','hub')['history'][-1][1])} 件，但没有满足同款条件的连续记录，无法给出同口径环比。</p>
<p><a href="dashboard/marketing.html#work-portfolio">查看所有品类与缺月记录</a></p>
<p><a href="dashboard/product.html?site=US&amp;category=dock#work-opportunity">核对美国扩展坞价格带与功能线索</a></p></div></div>
</article>
<div class="pair"><section><h2>品牌份额要看分母</h2><p>德国站笔记本扩展坞近月榜单前 100 样本中，NOVOO 为 {n(brand['volume'])} 件，分母 {n(batch['top']['volume'])} 件，占 {dec(brand['share'])}%。上表按 11 月品牌大类统计，商品范围和时间口径不同，不能直接相除。</p><p><a href="dashboard/marketing.html?site=DE&amp;category=dock#work-brand">核对头部品牌和扩展池</a></p></section>
<section><h2>模型何时值得参考</h2><p>提前两个月回测 {tests} 个站点类目，{test['留出期优于持平基线']} 个在留出期胜过持平，{test['沿用持平基线']} 个选用持平，{test['未优于持平基线']} 个模型没有胜出，{test['样本不足']} 个历史不足。先看误差，再决定是否采纳。</p><p><a href="dashboard/index.html#work-forecast">打开回测对照与预测复盘</a></p></section></div>
<div class="pair"><section><h2>奥海营收和利润方向不同</h2><p>2026 年上半年，奥海营收同比增长 {dec(figures['revenue']['yoy'])}%，归母净利润同比下降 {dec(abs(figures['profit']['yoy']))}%。新并表的集成电路业务收入 {ic['revenue']/1e8:.2f} 亿元，分部毛利率 {dec(ic['margin'])}%。做同业规模比较时，单独看分销与原有业务。</p><a href="dashboard/index.html#work-reports">查合并利润表与分部来源</a></section>
<section><h2>人力样本不跨平台相加</h2><p>BOSS 直聘保留原批次 1,935 条。智联主样本核到 {total} 条，其中 {hold} 条疑似重合，{len(jobs['rows'])} 条进入分析。海能 {pos[0]['included']} 条、奥海 {pos[1]['included']} 条。另将绿联两家控股公司的 {len(data['jobAffiliates']['rows'])} 条筛后样本单列，未归入母公司。</p><a href="dashboard/hr.html#jobs-zhaopin">查分平台岗位</a>　<a href="dashboard/hr.html#jobs-zhaopin-affiliate">看控股公司单列结果</a></section></div>
{compare_panel(data)}
<h2>按任务打开</h2><div class="navs">{links}</div>
<section class="note"><h3>需要内嵌 AI 解读时，双击同目录的「启动本地AI看板.cmd」</h3><p>选择“问看板”，可输入“预测美国扩展坞下一个完整月销量”，或在自选指标中勾选所需数据。查数和预测由看板计算，本机模型在允许范围内检索指标、选取证据与解释。订单和本机粘贴的销量不会自动交给模型。</p>
<p>直接点本页链接进入离线页面也可以查数、筛选、回测和做测算。复盘档案要手动导出，关闭页面前请保留需要的记录。</p></section>
<details><summary>数据范围和限制</summary>
<p class="foot">Sorftime 为第三方估量。此次读完 {n(market['audit']['counters']['readPages'])} 个商品结果页，不能等同全亚马逊。逐月品牌查询取得 {own['audit']['receivedMonths']} / {own['audit']['attemptedMonths']} 个站点月份。意大利 2026 年 8 月留缺，另有旧档旁证。单品趋势核验受到接口用量限制，双方均有正值的记录中，{n(hist['同值'])} 条相同、{n(diff)} 条不同；主表保留品牌快照值。实际销售、退货和下单以店铺及内部系统为准。</p>
<p class="foot">当前构建{gate}。市场指标、招聘批次和财报均有各自日期。天气只覆盖部分海区，不作为航行依据。由公开资料计算的判断不得替代公司内部审批。</p>
</details>
<footer><span>深圳和宏 · 市场与竞对情报</span><span>基础看板最新观测 {baseline['data_as_of']}　/　专题采集 {market['asOf']}</span></footer></main></html>'''
 (folder/'经营晨读.html').write_text(doc,encoding='utf8')
 return folder/'经营晨读.html'
if __name__=='__main__':
 import sys
 print(make(Path(sys.argv[1])))

