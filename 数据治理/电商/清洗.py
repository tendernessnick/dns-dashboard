"""先认站点和目录，再检查标题与重复父体。所有判断都可以回到源行。"""
from __future__ import annotations
import re,unicodedata
from collections import Counter,defaultdict
from decimal import Decimal,ROUND_HALF_UP
from ..基础 import require
from .归集 import clean

UNKNOWN={'na','n/a','n.a.','-','','unknown','generic','unbranded','brandless','no brand','无品牌','not available','ノーブランド品','generisch','genérico','générique','generico','sans marque','marque generique'}
def match(p,s):return re.search(unicodedata.normalize('NFC',p),s,re.I)
def fold(s):
    text=''.join(c for c in unicodedata.normalize('NFKD',s or '').casefold() if not unicodedata.combining(c) or c in '\u3099\u309a')
    return ' '.join(unicodedata.normalize('NFC',text).split())
def brand_id(s):return ' '.join(str(s or '').casefold().split())
def name(s):
    k=brand_id(s);return {'ugreen':'UGREEN','anker':'Anker','novoo':'NOVOO','soundcore':'Soundcore','jlab':'JLab','apple':'Apple'}.get(k,clean(s))
def cents(v):
    if type(v) not in(float,int)or v<=0:return None
    return int((Decimal(str(v))*100).to_integral_value(rounding=ROUND_HALF_UP))or None
def sale_channel(merchant):
    s=fold(merchant)
    if s in UNKNOWN or s in {'unk','--','なし','none','unavailable'}:return '未识别'
    return 'Amazon' if match(r'^amazon(?:\.|\s|$|[-_])|^亚马逊|^アマゾン',s) else '第三方'

# 标题只用于判别样本，信号是原文描述，不能看作实测参数。也不从价格倒推卖家或履约方式。
WIRELESS=r'\bwireless(?:ly)?\b|bluetooth|\btws\b|\btrue wireless\b|kabellos|drahtlos|sans[ -]?fil|inalambric|senza fili|ワイヤレス|無線|ブルートゥース|ブルートウース|蓝牙|無綫|(?:^|[\s/])bt[ -]?[45-9](?:[.,]\d+)?\b'
WIRED=r'\bwired\b|\bearpods\b|kabelgebunden|mit kabel|\bfilaire|cablati|con (?:il )?cavo|con cable|有線'
AUDIO_ACC=r'\b(?:replacement (?:case|tips?|pads?|earpads?|cushions?|cables?)|ear[\s-]?tips?|ear[\s-]?pads?|ear cushions?|silicone (?:case|cover)|protective (?:case|cover)|carrying case for|charger (?:case )?for (?:airpods|earbuds)|case (?:cover )?(?:compatible )?for|charging case (?:only|replacement|for)|adapter for (?:airpods|headphones)|headphone (?:stand|amp|amplifier|hook)|cable for (?:beats|bose|sony))\b|ersatzpolster|oreillettes de rechange|イヤーピース|イヤーパッド|交換用|収納ケース|充電ケースのみ|保護カバー'
RENEW=r'\b(?:renewed|refurbished|remanufactured|reconditionne|ricondizionato|reacondicionado|generaluberholt)\b|整備済|整備品'
CABLE=r'\b(?:cables?|cavi|cavo|kabel|cords?|ladekabel|ladekabeln|datenkabel|netzkabel|anschlusskabel|verlangerungskabel|ladekordel)\b|ケーブル|ケーブル|線材'
CHARGER=r'\b(?:wall charger|power adapter|charging block|charger block|plug|brick|power supply|usb[- ]?[ca]? charger|charging station|charging stand|charging dock|charging pad|gan|adaptador de corriente|cargador de pared|adaptateur secteur|alimentatore|ladegerat|netzteil|stecker|caricatore da muro|chargeur secteur)\b|充電器|電源アダプタ|acアダプタ'
def classify(g,leaf,title):
    t=fold(title)
    if not t:return '缺商品标题'
    if match(RENEW,t):return '翻新或再制造'
    if g=='audio':
        if match(AUDIO_ACC,t):return '耳机配件'
        if match(r'\b(?:hearing protection|hearing aids?|bluetooth transmitter|usb bluetooth adapter|headset stand|headphone splitter|sleep mask cover)\b|送信機のみ',t):return '音频配件'
        if match(r'non[- ]wireless|without bluetooth|not wireless|ohne bluetooth|sin bluetooth|non bluetooth|bluetooth非対応',t):return '无线证据被否定'
        if not match(WIRELESS,t):return '明确有线' if match(WIRED,t) else '缺无线或蓝牙明示'
        if match(r'\b(?:wireless charging case (?:for|only)|bluetooth receiver|wireless (?:adapter|transmitter) for)\b',t):return '音频配件'
        if not match(r'headphones?|ear(?:bud|phone|piece)s?|open[- ]?ear|in[- ]?ear|headsets?|audi[oó]fonos?|auriculare|auricolar|casqu|ecouteur|kopfhor|ohrhor|oreillette|イヤ[ホフ]|ヘッドホ|骨伝導|ヘッドセット|airpods?|freebuds?|buds|ohrhorer|kopfhore|earclip|ear hook|イヤカフ',t):return '耳机主体待核'
    if g=='bank':
        if match(r'starlink|power station|jump start|hand warmer|heated (?:vest|jacket|gloves?|socks?)|heated apparel|heated clothing|ersatzakku|replacement batter|battery (?:case|holder|box)|portable (?:fan|generator)|electric (?:hand warmer|air pump)|batter(?:y|ies) for (?:a |the )?(?:heated|camera|drone|gopro|speaker|headset|cordless|dji|controller)|for heated|heating vest|充電式カイロ|電熱ベスト|モバイルバッテリー用|ポータブル電源',t):return '设备专用电池、户外电源或配件'
        if match(r'(?:carrying|travel|storage|hard|silicone|protective|eva|zipper) (?:travel )?(?:case|pouch|bag)|case (?:replacement |compatible )?(?:for|with) |tasche (?:fur|kompatibel)|hulle fur |coque pour|funda para|etui pour|custodia per|for power ?bank only|(?:case|pouch|bag|holder|cover|strap|cable|hulle) (?:compatible )?(?:for|fur) (?:anker |a |the |iniu )?(?:power ?bank|portable charger)|protective case for|storage case for|power bank (?:case|pouch) (?:for|only)|専用ケース',t):return '充电宝配件'
        if not match(r'power[\s-]?banks?|portable (?:phone )?charg|battery pack|external batter|batterie externe|bateria (?:portatil|externa)|batteria (?:esterna|portatile)|ladeakk[u]|mobiles ladegerat|モバイルバッテリ|モバイル充電器|\d{4,6}\s*mah|携帯充電器',t):return '充电宝主体待核'
    if g=='hub':
        if match(r'\b(?:stand|holder|mount|case|mounter|bracket|cable|sleeve|cover|power supply|power cord|replacement charger|ac adapter) (?:designed |compatible )?(?:for|with) (?:the )?(?:dell |lenovo |anker |hp )?(?:usb.c |thunderbolt |laptop )?(?:dock|hub)|ethernet switch|smart home hub|cooling pad for|airtag|hdmi matrix',t):return '支架、线材或非电脑集线器'
        if match(r'switch 2 dock|nintendo switch|steam deck|rog ally|ps[45] (?:console|digital)|xbox series|switch replacement|スイッチ用',t[:95]) and not match(r'macbook|dell|laptop|ipad|surface pro|ordinateur|notebook',t):return '游戏机专用配件'
        if not match(r'(?:dual|triple|2|3) (?:hdmi|displays?|monitors?).{0,100}(?:power delivery|\bpd\b|usb 3)|\bhubs?\b|hub[- ]?usb|usb[- ]?verteiler|docking|dockstation|\bdock\b|dockteck|dockingstation|station d.accueil|estacion de acoplamiento|repartiteur usb|multipuerto|multi[- ]?port|multi[- ]?puerto|port replicator|usb (?:port )?splitter|usb[- ]?switch|multiport|[3-9]\s*(?:in|en|em|合)\s*1|usbハブ|ハブ|ドック|ドッキング|多機能アダプタ|concentrador|adaptador multiple|adattatore multiplo',t):return '扩展坞主体待核'
    if g=='cable':
        # 视频、音频和工业串口转接线不进入手机/电脑数据线分布。USB-C 接头本身不足以判定是数据线。
        if match(r'usb[ -]?(?:type[- ]?)?c\s*(?:to|auf|zu|vers|a|para|an|[-→>])\s*(?:hdmi|display\s*port|dp\b|vga|dvi|aux)|\b(?:hdmi|display\s*port)\s*(?:[12]\.[0-9a-z]\s*)?(?:cable|kabel|cord|adapter)|(?:usb|type)[ -]?c\s*(?:to|-)?\s*(?:hdmi|displayport).*ケーブル|(?:hdmi|displayport|vga|dvi)\s*(?:to|auf|vers|a|para)\s*usb|usb.{0,12}(?:rs[- ]?232|serial port)|(?:usb|type).{0,9}(?:to|a|auf|vers|-)\s*(?:rj45|ethernet|3[.,]5\s*mm)|\b(?:dvi|vga) (?:kabel|cord|cable)',t):return '视频、网络或专用转接线'
        if match(r'with[\s\w]{0,22}(?:wall charge block|usb c charge plug|brick|foldable block|uk plug|usb plug wall)|(?:with|and|con|avec|mit) (?:a |an )?(?:[1234]\d\s*w )?(?:wall |usb[- ]?c )?(?:wall adapter|charge plug|plug adapter|charger (?:plug|block)|charging (?:brick|cube|block))|ladegerat mit (?:usb|kabel)|netzteil mit .*kabel',t):return '含电源头套装'
        if match(r'charge[- ]?only|charging only|power only|no data (?:sync|transfer)|does not support data|no sync|nur laden|nur zum laden|ohne datenu?bertragung|充電専用|データ転送不可|solo (?:ricarica|carga)|sin datos',t):return '明示仅充电'
        if not match(CABLE,t):return '转接器或缺线材明示'
        if match(r'dc barrel|barrel plug|electric toothbrush|pedicure|massage gun|beard trimmer|replacement (?:charger|cord) for (?:fitbit|shaver|toothbrush)|専用充電ケーブル',t):return '专用充电线'
        if match(r'charger (?:block|cube)|usb wall charger|wall charger (?:block|plug)|with (?:\d{1,3}w )?wall (?:charger|adapter)|(?:charger|wall) block with|plug with (?:usb|cable)|wall charger (?:with|\d)|charg(?:er|ing) (?:adapter|block) (?:with|and|&)|power adapter with|charger cube with|^(?:[a-z0-9 -]{0,12})?(?:earbuds?|headphones?|earphones?|headset)\b|cable ties?|cable management|cable (?:holder|clip|protector|organizer)|splitter for headphones|usb (?:c|type.c) (?:to )?3\.5\s*mm|aux cable|hdmi cable|ethernet cable|displayport cable|audio cable|kabelbinder|保護カバー|イヤホン|変換コネクタのみ',t):return '含电源头套装、其他线材或配件'
    if g=='charger':
        if match(r'\b(?:usb[- ]?c to (?:magnetic|pencil|ipencil)|usb[- ]?c magnetic adapter|usb[- ]?c pencil adapter|(?:angle|degree) adapters?|magnetic adapter pd|pencil charger adapter|adapter for apple pencil|magnetic (?:3|2) adapter)\b|usb[- ]?c charging cable for apple pencil|apple pencil.{0,40}(?:adapter|connector)|pencil.{0,14}ladeadapter|(?:90|180|360).{0,8}(?:winkel|角度|度|degree|°).{0,20}(?:adapter|アダプタ)|(?:magnetic|magnetisch).{0,15}(?:connector|24pin|20pin|9pin|usb[- ]?c adapter)|usb[- ]?c male to (?:usb[- ]?c|lightning) female|female to usb[- ]?c male|専用変換アダプタ',t):return '转接头、磁吸接头或笔配件'
        t=re.sub(r'\b(?:not (?:a |an )?|no |without (?:a |an )?|non[- ]|kein(?:e)? )(?:power ?bank|battery pack)\b','',t)
        if match(r'car charger|cigarette lighter|auto ladegerat|allume.cigare|車載充電器|車用充電器',t):return '车载专用电源'
        if match(r'power ?bank|battery pack|jump starter|portable power station|portable charger.{0,40}\d{4,}\s*mah|replacement batter|organizer (?:case|for)|protective (?:case|cover)|wall mount for|case for (?:apple |macbook |anker )?(?:power adapter|charger)|充電器用|専用収納',t):return '电池或充电器配件'
        if match(r'charger not included|without (?:the )?(?:wall )?(?:plug|adapter|charger)|adapter not included|no (?:wall )?(?:block|adapter|plug) included|cable only|cord only|ケーブルのみ',t) and leaf!='station':return '明示不含充电器'
        if not match(CHARGER,t):
            if match(CABLE,t)and not match(r'\b(?:ac|power|wall|block|plug|adapter|adaptor|cargador|alimentatore|chargeur|stecker|netzteil)\b|\d{1,3}\s*w\b|充電器',t):return '疑似单线'
            if not match(r'charg(?:er|ing)|adapter|adaptor|magsafe|alimentateur|lade|adaptateur|caricabatterie|caricatore|cargador|chargeur|carga (?:rapida|inalambrica)|stazione (?:di )?ricarica|adaptador|alimentation|充電|アダプタ|電源',t):return '充电器主体待核'
    return ''

def classify_batch(items,policy,wireless=None):
    index={(s,n):(g,k)for s,subs in policy['nodes'].items() for k,n in subs.items()for g,v in policy['groups'].items() if k in v['leaves']}
    grouped=defaultdict(list)
    for r in items:
        ident=(r['site'],r['node'])
        if ident not in index:continue
        g,leaf=index[ident]
        r.update(group=g,leaf=leaf,state='纳入',reason='',key=brand_id(r['brand']),channel=sale_channel(r['merchant']))
        r['money']=cents(r['price']) if r['currency']==policy['sites'][r['site']][1]else None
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
