"""非美国站使用当地类目名反查，结果留待人工核对。仅访问官方 MCP。"""
from 渠道采样 import *
LOOKUP={
'GB':['USB Hubs','Laptop Docking Stations','USB Cables','Portable Power Banks','Wall Chargers','In-Ear Headphones','On-Ear Headphones','Over-Ear Headphones','Open-Ear Headphones','Lightning Cables','Thunderbolt Cables','Charging Stations'],
'DE':['USB-Hubs','Dockingstationen','USB-Kabel','Powerbanks','Netzladegeräte','In-Ear Kopfhörer','On-Ear Kopfhörer','Over-Ear Kopfhörer','Open-Ear Kopfhörer','Lightning-Kabel','Thunderbolt-Kabel','Ladestationen'],
'FR':['Hubs USB','Stations d’accueil','Câbles USB','Batteries externes','Chargeurs secteur','Écouteurs intra-auriculaires','Casques supra-auriculaires','Casques circum-auriculaires','Écouteurs ouverts','Câbles Lightning','Câbles Thunderbolt','Stations de charge'],
'IT':['Hub USB','Docking station','Cavi USB','Power bank','Caricabatterie da muro','Auricolari','Cuffie on-ear','Cuffie over-ear','Cuffie open-ear','Cavi Lightning','Cavi Thunderbolt','Stazioni di ricarica'],
'ES':['Hubs USB','Bases de conexión','Cables USB','Baterías externas','Cargadores de pared','Auriculares intraurales','Auriculares supraaurales','Auriculares circumaurales','Auriculares abiertos','Cables Lightning','Cables Thunderbolt','Estaciones de carga'],
'JP':['USBハブ','ドッキングステーション','USBケーブル','モバイルバッテリー','AC式充電器','イヤホン','オンイヤーヘッドホン','オーバーイヤーヘッドホン','オープンイヤー','ライトニングケーブル','Thunderboltケーブル','充電スタンド']}
if __name__=='__main__':
 cl=Channel(100)
 for site,queries in LOOKUP.items():
  for q in queries:
   r=cl.fetch('category_name_search',amz_site=site,category_name=q)
   print(site,q,' | '.join(f"{v['category_name']}={v['node_id']}" for v in (r or {}).get('data',[])[:4]),flush=True)
 cl.check()

