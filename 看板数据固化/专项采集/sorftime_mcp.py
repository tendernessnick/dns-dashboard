"""只读调用用户已有的 Sorftime 官方 MCP。任何错误都不输出连接串或请求头。"""
from pathlib import Path
import tomllib,urllib.parse as urlp, json, requests
def connect():
 cfg=Path.home()/'.codex'/'config.toml'
 base=tomllib.loads(cfg.read_text(encoding='utf-8-sig'))['mcp_servers']['sorftime']['url']
 parts=urlp.urlsplit(base)
 if not (parts.scheme=='https' and parts.hostname=='mcp.sorftime.com' and parts.username is None and parts.password is None):
  raise ValueError('Sorftime 服务地址校验未通过')
 return Client(base)
class Client:
 def __init__(self,url):
  self.url=url
  self.s=requests.Session()
  self.s.headers.update({'Accept':'application/json, text/event-stream','Content-Type':'application/json'})
  self.i=0
  r=self.req('initialize',{'protocolVersion':'2025-03-26','capabilities':{},'clientInfo':{'name':'dns-local-analysis','version':'1.0'}})
  self.server=r['serverInfo'].get('name')
  self.s.headers['MCP-Protocol-Version']=r['protocolVersion']
  self.req('notifications/initialized',{},True)
 def req(self,method,params,notify=False,timeout=75):
  d={'jsonrpc':'2.0','method':method,'params':params}
  self.i+=1
  if not notify:d['id']=self.i
  try:r=self.s.post(self.url,json=d,timeout=(12,timeout),allow_redirects=False)
  except Exception as e: raise RuntimeError('MCP connection '+type(e).__name__) from None
  if r.status_code not in (200,202,204):raise RuntimeError('MCP status '+str(r.status_code))
  if r.headers.get('mcp-session-id'):self.s.headers['Mcp-Session-Id']=r.headers['mcp-session-id']
  if notify:return
  if 'text/event-stream' in r.headers.get('content-type',''):
   docs=[json.loads(x[5:]) for x in r.content.decode('utf-8-sig').splitlines() if x.startswith('data:') and x[5:].strip().startswith('{')]
   msg=next((x for x in docs if x.get('id')==self.i),{})
  else:msg=r.json()
  if 'error' in msg:raise RuntimeError('MCP error '+str(msg['error'].get('code')))
  return msg['result']
 def call(self,name,**args):
  if name not in {'category_name_search','category_search_from_product_name','category_tree','category_products_extended','category_products_extended_report','category_products','category_report','category_trend','product_trend','product_search_from_history','product_search','common_usage_query','product_detail','product_variations','category_voc','category_voc_basedata','product_customers_say','product_reviews','get_time','variation_sales_trend'}:
   raise ValueError('仅允许只读分析工具')
  r=self.req('tools/call',{'name':name,'arguments':args})
  if r.get('isError'):
   msg=' '.join(str(v.get('text','')) for v in r.get('content',[]))
   if any(k in msg.lower() for k in ('上限','不足','用尽','余额','quota','insufficient','rate limit','expired','限制')):
    raise RuntimeError('quota or usage limit')
   raise RuntimeError('tool response error')
  tx=r['content'][0]['text']
  try:return json.loads(tx)
  except Exception:raise RuntimeError('Not JSON. '+next((m for m in ('No data available','quota','Insufficient','invalid','credit','rate limit','Request timed out','No data','余额','不足','无数据','expired','Timeout','error') if m.lower() in tx.lower()),'unclassified')) from None
 def balance(self):return int(self.call('common_usage_query')['data']['credit_left'])

