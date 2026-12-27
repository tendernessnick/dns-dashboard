"""用户核心品类与 Amazon 本地叶子。每个站点独立取数，不直接把多个相邻类目的估计相加。"""
from 渠道采样 import *
GROUPS={'hub':'扩展坞','charger':'充电器','cable':'数据线','bank':'充电宝','audio':'耳机','tag':'防丢器'}
SUB={
 'usb_hub':('hub','USB 集线器'),
 'dock':('hub','笔记本扩展坞'),
 'wall':('charger','手机墙充'),
 'laptop':('charger','笔记本电源适配器'),
 'usb':('cable','USB 数据线'),
 'lightning':('cable','Lightning 线'),
 'bank':('bank','便携充电宝'),
 'in_ear':('audio','入耳式耳机'),
 'open_ear':('audio','开放式或骨传导耳机'),
 'on_ear':('audio','贴耳式耳机'),
 'over_ear':('audio','头戴包耳式耳机'),
 'anc':('audio','降噪耳机'),
 'bluetooth':('audio','蓝牙耳机'),
 'tag':('tag','物品查找器'),
 'tablet':('charger','平板充电器与适配器'),
 'thunderbolt':('cable','雷电连接线'),
 'station':('charger','多设备充电站'),
}
SITES={
 'US':dict(usb_hub='17387627011',dock='778660',wall='12557637011',laptop='11041841',usb='464394',lightning='6795233011',bank='7073960011',in_ear='12097478011',open_ear='99530371011',on_ear='12097480011',over_ear='12097479011',tag='18022313011',tablet='2516700011',thunderbolt='6795232011',station='12557639011'),
 'GB':dict(usb_hub='430443031',dock='430482031',wall='329082031',laptop='430484031',usb='430473031',lightning='5176892031',bank='5520530031',in_ear='15488758031',open_ear='76051715031',anc='310193011',tag='16063353031'),
 'DE':dict(usb_hub='430064031',dock='430115031',wall='364933031',laptop='430116031',usb='430093031',lightning='5176945031',bank='5520535031',in_ear='617060011',open_ear='76028197031',anc='361589011',bluetooth='361588011',tag='16063369031',tablet='815146031',thunderbolt='5176946031'),
 'FR':dict(usb_hub='430269031',dock='430296031',wall='1461034031',laptop='430288031',usb='430315031',lightning='5176784031',bank='5520534031',in_ear='15513454031',open_ear='76028311031',on_ear='15513455031',over_ear='15513456031',tag='16063348031',tablet='1498000031',thunderbolt='5176785031'),
 'IT':dict(usb_hub='460078031',dock='460063031',wall='473276031',usb='460038031',lightning='5176953031',bank='5520537031',in_ear='15512870031',open_ear='76028195031',on_ear='15512871031',over_ear='15512872031',tag='16063342031',tablet='1500031031',thunderbolt='5176954031'),
 'ES':dict(usb_hub='937879031',dock='937788031',wall='934182031',usb='937850031',lightning='5176961031',bank='5520542031',open_ear='76028218031',on_ear='15513601031',over_ear='15513602031'),
 'JP':dict(usb_hub='2151899051',dock='2151884051',wall='2146170051',laptop='2151882051',usb='2151863051',lightning='5883608051',bank='2544551051',in_ear='6061792051',open_ear='19349884051',on_ear='6061793051',over_ear='6061794051',tag='5975597051',thunderbolt='14616255051'),
}
FOCUS=('usb_hub','dock','wall','bank','usb','in_ear','over_ear','tag','laptop','lightning','open_ear','anc','on_ear','bluetooth','tablet','thunderbolt','station')
def entries():
 for part in FOCUS:
  for site,o in SITES.items():
   if part in o:yield site,part,o[part]
if __name__=='__main__':
 cl=Channel(3500)
 print('节点',len(list(entries())),flush=True)
 for site,part,node in entries():
  kw=dict(amz_site=site,node_id=node)
  r=cl.fetch('product_search',page=1,**kw)
  top=cl.fetch('category_report',**kw)
  if site in ('US','GB','DE'):cl.fetch('category_products_extended_report',rank_range=6,**kw)
  if top:cl.fetch('category_trend',trend_index=0,**kw)
  print(site,part,'共',r and r.get('page_count'),'页，Top100 月估量',top and top['data'].get('top100_monthly_sales_volume'),flush=True)
 cl.check()

