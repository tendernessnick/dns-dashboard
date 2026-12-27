"""按便携包实际内联口径生成晨读中的横向比较。只用同一节点、同一批次内的数据计算份额。"""
from html import escape
def panel(data):
 market=data['market'];brand=data['own']
 names=market['sites'];nodes={(r['site'],r['sub']):r for r in market['nodes']}
 sectors=['bank','in_ear','usb','dock','wall','tag']
 labels={'bank':'充电宝','in_ear':'入耳式耳机','usb':'USB 数据线','dock':'笔记本扩展坞','wall':'手机墙充','tag':'防丢器'}
 group={(r['site'],r['group']):r for r in brand['groups']}
 latest=brand['last']
 def fmt_pct(value):
  if value is None:return '—'
  if 0<value<.001:return '不足 0.001%'
  return ('%.3f%%' if 0<value<1 else '%.2f%%')%value
 def n(a):return f'{a:,}'
 def row(site,sub):
  obj=nodes.get((site,sub));title=labels[sub];big=market['sub'][sub][0];sample=group.get((site,big))
  month=next((v for v in sample['history'] if v[0]==latest),None) if sample else None
  item='<span class="muted">无可核正值</span>'
  if any(w['month']==latest and w['site']==site for w in brand['holes']):item='<span class="muted">月表缺失</span>'
  elif month and month[1] and month[1]>0:
   item=f'<strong>{n(month[1])} 件</strong><small>{month[2]} 个有效父体</small>'
  brandline='<div class="monthly"><span class="mobile-label">品牌月表</span>'+item+'</div>'
  if not obj or not obj['top']:
   return f'<li class="market-item" data-detail="{sub}"><strong>{title}</strong><div class="unseen">该站点无此细分类目榜单。其他子类的排名和份额不能用于本行。</div>{brandline}</li>'
  top=obj['top'];rank=top['top'][:3];owner=top.get('own')
  den=top['volume'];url=f'dashboard/marketing.html?site={site}&amp;category={sub}#work-brand'
  focus=('<strong>'+fmt_pct(owner['share'])+'</strong><small>'+n(owner['volume'])+' 件</small>') if owner else ('原报零值待核' if top.get('zeroMarker') else '<span class="muted">未单列</span>')
  first=rank[0]
  bar='<span class="leader-track" aria-hidden="true"><i style="width:%.5f%%"></i></span>'%max(0,min(100,first['share']))
  leaders='<div class="leader">'+f'<span>{escape(first["name"])} <b>{fmt_pct(first["share"])}</b></span>'+bar
  leaders+='<small>'+('　'.join(escape(r['name'])+' '+fmt_pct(r['share']) for r in rank[1:]))+'</small></div>'
  return f'<li class="market-item" data-detail="{sub}"><strong><a href="{url}">{title}</a></strong><div class="total"><span class="mobile-label">前百估量</span>{n(den)} 件</div>{leaders}<div class="own-top"><span class="mobile-label">同榜占比</span>{focus}</div>{brandline}</li>'
 views=''
 for site,title in names.items():
  views+=f'<div class="market-site" data-site="{site}" role="region" aria-label="{title}细分类目及品牌月表"'+(' hidden' if site!='US' else '')+'>'
  views+='<div class="market-head"><span>对应细类</span><span>前百估量</span><span>榜单前三及各自占比</span><span>NOVOO 同榜</span><span>品牌月表 · 大类</span></div>'
  views+='<ul class="market-rows">'+''.join(row(site,sub) for sub in sectors)+'</ul></div>'
 buttons=''.join(f'<button type="button" data-choose="{k}" aria-pressed="{"true" if k=="US" else "false"}">{v}</button>' for k,v in names.items())
 return '''<section class="compare" aria-labelledby="quick-title"><div class="split"><h2 id="quick-title">同一站点，哪些品牌排在前面？</h2><div class="site-switch" role="group" aria-label="切换海外站点">'''+buttons+'''</div></div>
<p class="sub">每行左侧三项使用同一份细分类目近月榜单，横条表示首位品牌在该榜单的销量占比。右侧浅绿色列单独列出 NOVOO '''+latest+''' 的品牌大类月快照，不能除以前百估量。</p>
<div class="live-quick" aria-live="polite"><strong id="q-name">美国</strong>　/　按样本件数比较</div>'''+views+'''
<p class="foot">充电宝、耳机、数据线在本批七站 11 月品牌月表中未取得可核的 NOVOO 正值。“未单列”表示榜单未单独列出该品牌。“无可核正值”不能推断零销量，更不能认定已经退出市场。</p>
<details class="howread"><summary>怎样查证缺数和品类口径</summary>
<p>品牌大类将 USB 集线器和扩展坞放在同一组，充电器也覆盖多种适配器。左侧耳机只选入耳式、数据线只选 USB 线。点击品类名称可切换细分节点、核对其他商品池。</p>
<p>品牌按 NOVOO 检索。两条线缆候选的标题还出现 Omars，已在交叉复核时排除。充电宝曾有一条商品被平台归入该类，标题同时含户外电源站描述，不能视为常规便携充电宝的持续销售证据。缺少确证时，优先核对店铺的站点、商品编号与出货记录。</p>
<p>西班牙站的防丢器有品牌月快照，但未取得相同类目榜单。查看 <a href="dashboard/marketing.html#work-portfolio">七站月度样本</a>，可按月份和商品编号核实。</p></details></section>
<script>
(function(){
 const root=document.querySelector('.compare'),tabs=root.querySelectorAll('[data-choose]'),views=root.querySelectorAll('[data-site]');
 for(const button of tabs)button.addEventListener('click',function(){
  for(const t of tabs)t.setAttribute('aria-pressed',String(t===this));
  for(const v of views)v.hidden=v.dataset.site!==this.dataset.choose;
  document.getElementById('q-name').textContent=this.textContent;
 });
})();
</script>'''
STYLE="""
.compare{margin:32px 0 18px;padding:23px 0 0;border-top:2px solid #1b2927}.site-switch{display:flex;align-items:center;flex-wrap:wrap;gap:4px}.site-switch button{border:1px solid transparent;font:600 14px/1.4 'Microsoft YaHei UI',sans-serif;background:none;padding:7px 10px;border-radius:5px;cursor:pointer;color:#21413d}.site-switch [aria-pressed=true]{background:#17645b;color:white}.site-switch button:focus-visible{outline:3px solid #104a86;outline-offset:2px}.site-switch button:hover{border-color:#3b6661}.live-quick{font-size:14px;margin:9px 0}.market-site[hidden]{display:none}.market-head,.market-item{display:grid;grid-template-columns:minmax(0,1.03fr) minmax(0,1fr) minmax(0,2fr) minmax(0,.87fr) minmax(0,1fr);gap:0 14px;align-items:center}.market-head{color:#555e5c;font-weight:600;font-size:13px;padding:8px 15px;border-top:1px solid #2c4642;border-bottom:1px solid #a4b6b0}.market-rows{list-style:none;padding:0;margin:0}.market-item{background:#fffefa;font-size:14px;line-height:1.55;border-bottom:1px solid #d7dbd6;padding:0 15px;font-variant-numeric:tabular-nums;break-inside:avoid}.market-item>*{min-width:0;overflow-wrap:anywhere;padding:11px 0}.market-item small{display:block;color:#525e5b;line-height:1.5;margin-top:3px;font-size:12px}.leader-track{display:block;height:4px;background:#e1e7e2;border-radius:1px;margin:4px 0 6px}.leader-track i{display:block;height:100%;background:#1d635b}.market-item .monthly{background:#e6eeea;align-self:stretch;padding:12px 9px;display:flex;flex-direction:column;justify-content:center}.market-item .monthly strong{color:#095b51}.muted{color:#59605f;font-size:13px}.mobile-label{display:none}.unseen{grid-column:2/5;color:#625c51}.howread{font-size:14px;padding:9px 0}.howread summary{cursor:pointer;color:#155f57;font-weight:600}.howread p{margin-top:8px}
@media(max-width:780px){.market-head{display:none}.market-item{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 10px;padding:12px 10px;border-top:1px solid #c2d0ca}.market-item>*{padding:0}.market-item .leader,.market-item .unseen{grid-column:1/-1}.market-item .own-top,.market-item .monthly{padding:8px;align-self:stretch}.market-item .own-top{background:#f6f3ed}.market-item .total{text-align:right;font-size:13px}.mobile-label{display:block;font-size:12px;color:#505b57;font-weight:400}.market-item .total .mobile-label{display:inline;margin-right:5px}.site-switch button{font-size:13px;padding:7px 8px}.market-item .leader-track{margin:3px 0}.market-item .leader small{font-size:12px}.compare .split{gap:9px}}
@media print{.site-switch{display:none}.compare{break-inside:auto!important}.market-item{break-inside:avoid}}
"""
