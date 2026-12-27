"""从已保存的分页样本复核挂牌价分层及标题设计线索。价格只按同站同节点中位数归一，不跨币种换算。"""
from 品类底表 import *
import statistics,re,unicodedata
HINTS={
 'hub':[('多屏输出','dual|triple|2 (?:hdmi|monitors)|multiple monitor|multischermo|2 écrans|2画面|デュアル'),
        ('高速接口',r'thunderbolt|usb\s*4|(?:10|20|40|80)\s*g(?:b(?:it)?/?s|bps|bit/s)'),
        ('有线网络',r'ethernet|rj[ -]?45|gigabit|lan port|有線lan'),
        ('卡槽',r'sd[/ &-]*(?:tf|micro|card)|micro\s*sd|カードリーダー')],
 'cable':[('编织外被','braid|geflochten|tressé|intrecciat|trenzad|編み|編組'),
          ('高功率标示',r'(?<!\d)(?:100|120|140|180|200|240)\s*w\b'),
          ('高速标示',r'usb\s*(?:3\.[012]|4)|thunderbolt|(?:5|10|20|40|80)\s*g(?:bps|bit/s)|高速転送')],
 'charger':[('氮化镓','gan(?:\\b|[0-9]|prime)|氮化镓|窒化ガリウム'),('多口',r'(?:2|3|4|5|6)[ -]?(?:port|fach|uscite|puerto|ポート)|dual port|multiport|mehrfach'),
            ('高功率标示',r'(?<!\d)(?:100|120|130|140|150|160|180|200|240|300)\s*w\b')],
 'bank':[('自带线','built.in (?:usb|cable)|integriert|integrat|integrad|intégré|ケーブル内蔵'),('磁吸','magsafe|magnet|magnetisch|magnét|磁気|マグネット'),
         ('容量标示 ≥ 20,000 mAh',r'(?<!\d)(?:[2-9]\d|1\d\d)[,. ]?000\s*mah')],
 'audio':[('降噪','noise cancell|noise isolat|noise reduc|anc\\b|geräuschunterdr|réduction de bruit|cancelación de ruido|cancellazione del rumore|ノイズキャンセリング'),
          ('开放或夹耳','open[- ]?ear|earclip|clip[- ]?on|clip[- ]?ear|offene|oreille ouverte|conduzione ossea|オープンイヤー|イヤーカフ'),
          ('防水或防汗',r'\bipx?\d{1,2}\b|waterproof|sweatproof|wasserdicht|étanche|impermeabil|防水|防滴')],
 'tag':[('可充电','recharg|ricaricabil|recarg|aufladbar|充電式'),('卡片形态','wallet|credit card|carte|billetera|brieftasche|karte|portafogli|カード型'),
        ('双生态',r'(?=.*apple|.*ios)(?=.*android|.*google)')]
}
def pct(a,b):return round(100*a/b,3) if b and a is not None else None
def field(v):return unicodedata.normalize('NFKC',(v.get('title') or '')+' '+(v.get('sub_title') or '')).casefold()
def summarise(primary,sample,bases,volumes):
 sales=sum(x['monthly_sales_volume'] for x in sample)
 return {'label':primary,'n':len(sample),'units':sales,'nPct':pct(len(sample),bases),'unitsPct':pct(sales,volumes)}
def make():
 d={'schema':1,'asOf':BATCH[:4]+'-'+BATCH[4:6]+'-'+BATCH[6:8],'nodes':[]}
 for s,sub,n in entries():
  group,label=SUB[sub];rows,pager=grab(s,n);valid,stats=choice(rows,pager['conflictAsin'])
  sample=[x for x in valid if (nonneg(x.get('price')) or 0)>0]
  rec={'site':s,'sub':sub,'group':group,'name':label,'id':n,'base':stats['parents'],'priceN':len(sample),'unitsN':len(valid),'priceCoverage':pct(len(sample),stats['parents']),'volumeCoverage':pct(len(valid),stats['parents']),'bands':[],'signals':[],'examples':[]}
  if len(sample)>=20 and len(sample)/stats['parents']>=.8:
   sortedPrice=sorted(x['price'] for x in sample);med=median(sortedPrice);buckets=[[],[],[],[]]
   for x in sample:
    idx=x['price']/med
    slot=0 if idx<.75 else 1 if idx<1 else 2 if idx<1.5 else 3
    buckets[slot].append(x)
   if s=='US':rec['medianUSD']=med
   volume=sum(x['monthly_sales_volume'] for x in sample);rec['priceVolume']=volume
   for label2,groupitems in zip(['低于 75','75 至不足 100','100 至不足 150','150 及以上'],buckets):
    item=summarise(label2,groupitems,len(sample),volume)
    item.update(ownN=sum(namekey(x['brand'])=='novoo' for x in groupitems),ownUnits=sum(x['monthly_sales_volume'] for x in groupitems if namekey(x['brand'])=='novoo'))
    rec['bands'].append(item)
   if sum(x['units'] for x in rec['bands'])!=volume or sum(x['n'] for x in rec['bands'])!=len(sample):raise ValueError('价格带不闭合')
  if len(valid)>=20 and len(valid)/stats['parents']>=.8:
   total=sum(x['monthly_sales_volume'] for x in valid);rec['positiveVolume']=total
   for title,pat in HINTS[group]:
    picked=[w for w in valid if re.search(pat,field(w))]
    if not picked:continue
    stats2=summarise(title,picked,len(valid),total)
    lead=max(picked,key=lambda x:x['monthly_sales_volume'])
    token=re.search(pat,field(lead)).group(0)
    stats2['proof']={'asin':lead['asin'],'brand':lead.get('brand',''),'title':field(lead)[:155],'match':token[:32] or 'Apple / Android'}
    rec['signals'].append(stats2)
   launch=[]
   when=dt.date.fromisoformat(d['asOf'])
   for x in valid:
    try:day=dt.date.fromisoformat(x.get('online_date') or '')
    except ValueError:continue
    if day<=when:launch.append((x,(when-day).days))
   if len(launch)>=20 and len(launch)/stats['parents']>=.8:
    recent=[x for x,age in launch if age<180]
    rec['recent']=summarise('上架不足 180 天',recent,len(launch),sum(x['monthly_sales_volume'] for x,_ in launch))
    rec['recent'].update(known=len(launch),knownUnits=sum(x['monthly_sales_volume'] for x,_ in launch))
  d['nodes'].append(rec)
 save(d,SAVE/'产品线索.json')
 print('总节点',len(d['nodes']),'发布价格带',sum(bool(x['bands']) for x in d['nodes']),'标题线索',sum(bool(x['signals']) for x in d['nodes']),'上新',sum('recent' in x for x in d['nodes']))
if __name__=='__main__':make()

