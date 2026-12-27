from 渠道采样 import *
from collections import Counter
QUERIES={
 'GB':['usb c charger','wireless earbuds','over ear headphones','on ear headphones','thunderbolt cable','usb c docking station'],
 'DE':['usb c ladegerät','bluetooth kopfhörer in ear','over ear kopfhörer','on ear kopfhörer','usb c dockingstation'],
 'FR':['chargeur usb c','écouteurs bluetooth','casque circum auriculaire','chargeur iphone câble','station accueil usb c'],
 'IT':['caricatore usb c','auricolari bluetooth','cuffie over ear','cuffie on ear','docking station usb c'],
 'ES':['cargador usb c','auriculares bluetooth','auriculares de diadema','thunderbolt cable','docking station usb c'],
 'JP':['usb c 充電器','ワイヤレスイヤホン','ヘッドホン','ドッキングステーション'],
}
def show(it):
 return Counter((a[1],a[0]) for row in it for a in row.get('sub_category',[]) if len(a)>=2).most_common(3)
if __name__=='__main__':
 cl=Channel(230)
 for site,keys in QUERIES.items():
  for q in keys:
   r=cl.fetch('product_search',amz_site=site,keyword=q,page=1) or {}
   print(site,q,show(r.get('data',[])),flush=True)
 cl.check()
 for site in SITE_NAMES:
  if site=='CA':continue
  for brand in ['NOVOO']:
   r=cl.fetch('product_search',amz_site=site,brand=brand,page=1) or {}
   print('品牌',site,brand,show(r.get('data',[])),flush=True)
   for p in range(2,min(15,int(r.get('page_count',1)))+1):
    cl.fetch('product_search',amz_site=site,brand=brand,page=p)
 cl.check()

