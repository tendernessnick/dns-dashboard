"""先认站点和目录，再检查标题与重复父体。所有判断都可以回到源行。"""
from __future__ import annotations
import re,unicodedata
from collections import Counter,defaultdict
from decimal import Decimal,ROUND_HALF_UP
from ..基础 import require
from .归集 import clean
from .规范 import UNKNOWN, fold, match, canonical_brand, classify_product, classify_subform

def brand_id(s):
    return canonical_brand(s)[0]
def name(s):
    key, display = canonical_brand(s)
    return display if key else clean(s)
def cents(v):
    if type(v) not in(float,int)or v<=0:return None
    return int((Decimal(str(v))*100).to_integral_value(rounding=ROUND_HALF_UP))or None
def sale_channel(merchant):
    s=fold(merchant)
    if s in UNKNOWN or s in {'unk','--','なし','none','unavailable'}:return '未识别'
    return 'Amazon' if match(r'^amazon(?:\.|\s|$|[-_])|^亚马逊|^アマゾン',s) else '第三方'

def classify(g,leaf,title):
    return classify_product(g,leaf,title)

def classify_batch(items,policy,wireless=None,*,verified_search_currencies=None):
    index={(s,n):(g,k)for s,subs in policy['nodes'].items() for k,n in subs.items()for g,v in policy['groups'].items() if k in v['leaves']}
    grouped=defaultdict(list)
    for r in items:
        ident=(r['site'],r['node'])
        if ident not in index:continue
        g,leaf=index[ident]
        expected_ccy=policy['sites'][r['site']][1]
        verified_ok=bool(verified_search_currencies and r['pool']=='商品检索' and verified_search_currencies.get(r['site'],{}).get('verified'))
        r.update(group=g,leaf=leaf,state='纳入',reason='',key=brand_id(r['brand']),channel=sale_channel(r['merchant']),
                 subform=classify_subform(g,leaf,r['title']))
        r['money']=cents(r['price']) if (r['currency']==expected_ccy or verified_ok)else None
        r['ref']=r['site']+'/'+leaf+'/'+r['asin']
        if not re.fullmatch('[A-Z0-9]{10}',r['asin']):why='ASIN 格式异常'
        elif r['parent']and not re.fullmatch('[A-Z0-9]{10}',r['parent']):why='父体格式异常'
        elif r['ref']in policy['skipAsin']:why='人工排除 · '+policy['skipAsin'][r['ref']]
        elif not r['category_label'] and not r.get('nodeProof'):why='商品缺对应节点证据'
        elif r['ref']in policy['forceKeep']:why=''
        else:why=classify(g,leaf,r['title'])
        # 无线属性可以用不晚于观察期、同站同品牌同 ASIN 的原题复核。绝不借用另一款的销量、价格或未来标题。
        if why=='缺无线或蓝牙明示' and wireless:
            prior=wireless.get((r['site'],r['key'],r['asin']))
            if prior and prior[0][:7]<=r['period'][:7] and (len(r['period'])==7 or prior[0]<=r['period']):
                r['reason']='同款无线依据 '+prior[0]+' · '+prior[1][:12];r['wirelessSource']=prior[1];why=''
        if why:r.update(state='待核'if any(k in why for k in ['缺','待核','异常','疑似'])else'排除',reason=why);continue
        if r.get('nodeProof'):r['reason']='单品类目复核 · '+r['nodeProof'][:12]
        r['family']=r['parent'] or r['asin']
        grouped[(r['site'],r['pool'],r['period'],r['family'])].append(r)
    for bucket in grouped.values():
        if len({r['group']for r in bucket})!=1:
            for r in bucket:r.update(state='待核',reason='跨品类父体')
            continue
        if len({r['asin']for r in bucket})>1:
            for r in bucket:r.update(state='待核',reason='同父体多 ASIN')
            continue
        if len({(r['units'],r['key'])for r in bucket})>1:
            for r in bucket:r.update(state='待核',reason='同款品牌或销量冲突')
            continue
        g=bucket[0]['group']
        order=policy['groups'][g]['leaves']
        bucket.sort(key=lambda r:(order.index(r['leaf']),r['source_id'],r['line']))
        top=bucket[0]
        for r in bucket[1:]:r.update(state='去重',reason='同款多次命中')
        if len({r['money'] for r in bucket})>1:top.update(money=None,reason='同款价格冲突')
        if type(top['units']) is not int or top['units']<=0:
            top.update(state='缺销量',reason='未提供正整数估量' if top['units']!=0 else '零标记不推断为零成交')
        if top['ref']in policy['forceKeep'] and top['state']=='纳入':top['reason']='人工复核 · '+policy['forceKeep'][top['ref']]
    # 相同子体若挂多个不同父体，也不允许重复进入分母。
    conflict=defaultdict(list)
    for r in items:
        if r.get('state')=='纳入':conflict[r['site'],r['pool'],r['period'],r['asin']].append(r)
    for bucket in conflict.values():
        if len(bucket)>1:
            for r in bucket:r.update(state='待核',reason='同 ASIN 多父体')
    return [r for r in items if 'state'in r]

def evidence_tags(group,s):
    """抽取能回到标题的规格。功率可能是兼容或直通功率，不能推为输出或实测。"""
    t=clean(s);result=[]
    if group=='bank':
        for m in re.finditer(r'(?<![\d.])(\d{1,3}(?:[., ]\d{3})+|\d{4,6})\s*m[Aa][hH]',t,re.I):
            v=int(re.sub('[^0-9]','',m[1]))
            if 1000<=v<=100000:result.append(f'{v:,} mAh');break
    if group in ('charger','hub','bank','cable'):
        if group=='hub' and (m:=re.search(r'(?<![\d.])(\d{1,2})\s*[- ]?(?:in|en|合)\s*[- ]?1(?!\d)',t,re.I)) and 2<=int(m[1])<=30:result.append(m[1]+' 合 1')
        watts=[float(m[1])for m in re.finditer(r'(?<![\d.])([1-9]\d{0,2}(?:\.\d+)?)\s*(?:w(?:att)?s?)(?![a-z0-9])',t,re.I)if float(m[1])<=600]
        if watts:result.append('%g W 标示'%watts[0])
    signals={
      'bank':[('自带线',r'(?:built[- ]?in|integrated) (?:usb[- ]?c |charging )?cables?|ケーブル内蔵'),('磁吸',r'magsafe|magnetic|マグネット')],
      'audio':[('开放式',r'open[- ]?ear|オープンイヤ'),('耳夹式',r'clip[- ]?on|ear clip|イヤーカフ'),('降噪',r'(?:active noise cancel|\banc\b|ノイズキャンセリング)'),('骨传导',r'bone conduction|骨伝導'),('真无线',r'true wireless|\btws\b|完全ワイヤレス')],
      'hub':[('多屏',r'(?:dual|triple|two|2)\s*(?:4k |hdmi )?(?:monitors?|displays?|screens?)|デュアルモニター'),('网口',r'ethernet|rj[- ]?45'),('HDMI',r'\bhdmi\b'),('卡槽',r'\b(?:sd/tf|tf/sd|sd card|micro ?sd)\b')],
      'charger':[('氮化镓',r'(?<![a-z])gan(?:\b|\d)|窒化ガリウム'),('磁吸',r'magsafe|magnetic|qi2'),('多口',r'\b[2-9][- ]ports?\b|多ポート'),('附线',r'with (?:\d+(?:ft|m) )?(?:usb[- ]?[ac] )?(?:cable|cord)')],
      'cable':[('双 USB-C',r'usb[- ]?c (?:to|auf|a|-) (?:usb[- ]?)?c\b|type[- ]?c to (?:type[- ]?)?c\b'),('编织',r'braided|nylon|tresse|編み'),('雷电',r'thunderbolt'),('Lightning',r'lightning')]}
    for label,pattern in signals[group]:
        m=match(pattern,fold(t))
        if m and not match(r'\b(?:non|no|not|without|except|sans|ohne)[ -]+$',fold(t)[:m.start()]):result.append(label)
    return result[:4]
