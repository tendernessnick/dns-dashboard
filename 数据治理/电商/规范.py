"""Sorftime 共享治理规范：品牌规范化、多语品类纯度过滤、细分形态拆解与量权价格指标。

Track B（五类市场）与 Track A（竞品销售/选型证据）共用本模块规则，不修改原始归档。
"""
from __future__ import annotations

from collections import Counter
from decimal import Decimal, ROUND_HALF_UP
import json
from pathlib import Path
import re
import unicodedata

UNKNOWN = frozenset({
    'na', 'n/a', 'n.a.', '-', '', 'unknown', 'generic', 'unbranded', 'brandless',
    'no brand', '无品牌', 'not available', 'ノーブランド品', 'generisch', 'genérico',
    'générique', 'generico', 'sans marque', 'marque generique', 'none', 'unk',
    '--', 'なし', 'unavailable',
})

# 独立品牌绝不跨品牌并表：Anker、Soundcore、eufy 始终分列。
BRAND_DISPLAY = {
    'ugreen': 'UGREEN',
    'anker': 'Anker',
    'novoo': 'NOVOO',
    'wie': 'WIE',
    'soundcore': 'Soundcore',
    'eufy': 'eufy',
    'jlab': 'JLab',
    'apple': 'Apple',
    'iniu': 'INIU',
    'baseus': 'Baseus',
    'belkin': 'Belkin',
    'elecom': 'ELECOM',
    'sony': 'Sony',
    'bose': 'Bose',
    'shokz': 'SHOKZ',
    'beats': 'Beats',
    'samsung': 'Samsung',
    'spotminders': 'Spotminders',
    'xiaomi': 'Xiaomi',
    'huawei': 'HUAWEI',
    'miady': 'Miady',
    'beribes': 'BERIBES',
    'amazon basics': 'Amazon Basics',
    'king lucky': 'King Lucky',
    'pebblebee': 'Pebblebee',
    'keysmart': 'KeySmart',
    'sennheiser': 'Sennheiser',
    'buffalo': 'Buffalo',
    'logicool': 'Logicool',
    'logitech': 'Logitech',
    'audio-technica': 'Audio-Technica',
    'satechi': 'Satechi',
    'sabrent': 'SABRENT',
    'wavlink': 'WAVLINK',
    'cuktech': 'CUKTECH',
    'iwalk': 'iWALK',
    'sharge': 'SHARGE',
    'vention': 'Vention',
    'life360': 'Life360',
    'tile': 'Tile',
    'atuvos': 'ATUVOS',
    'reyke': 'Reyke',
    'ekids': 'eKids',
    'jbl': 'JBL',
}

BRAND_ALIASES = {
    # 同一品牌不同书写/附属词，不跨品牌合并
    'anker soundcore': 'soundcore',
    'soundcore by anker': 'soundcore',
    'soundcore di anker': 'soundcore',
    'soundcore von anker': 'soundcore',
    'soundcore par anker': 'soundcore',
    'soundcore de anker': 'soundcore',
    'eufy security': 'eufy',
    'kinglucky': 'king lucky',
    'pebble bee': 'pebblebee',
    'key smart': 'keysmart',
    'sennheiser pro audio': 'sennheiser',
    'amazonbasics': 'amazon basics',
    'amazon basic': 'amazon basics',
    'エレコムelecom': 'elecom',
    'エレコム': 'elecom',
    'バッファロー': 'buffalo',
    'ロジクール': 'logicool',
    'アンカー': 'anker',
    'ユーグリーン': 'ugreen',
    'シャオミ': 'xiaomi',
    'ソニー': 'sony',
    'アップル': 'apple',
    'ボーズ': 'bose',
    'ファーウェイ': 'huawei',
    'サムスン': 'samsung',
    'ベルキン': 'belkin',
    'サウンドコア': 'soundcore',
    'ユーフィ': 'eufy',
}

# 聚焦形态定义（用于 focusSlice 与 purityFocusPct）
SUBFORM_LABELS = {
    'audio': {
        'tws_in_ear': 'TWS 真无线入耳',
        'ows_open_ear': 'OWS 开放式 / 耳夹 / 耳挂',
        'bone_conduction': '骨传导开放式',
        'over_on_ear': '头戴包耳 / 贴耳式',
        'other_audio': '颈挂 / 睡眠 / 游戏及其他',
    },
    'charger': {
        'wall_gan': '墙充 / GaN / USB-C 快充头',
        'desktop_station': '有线桌面多口充电站',
        'wireless_stand': '无线充电底座 / 三合一支架',
        'oem_laptop_brick': '传统圆口 / 专口笔电电源砖',
        'power_strip_other': 'AC 排插及其他电源',
    },
    'cable': {
        'usb_data_charge': 'USB-C / USB-A 充数据线',
        'lightning': 'Lightning 数据线',
        'thunderbolt_highspeed': '雷电 / USB4 高速线',
        'legacy_printer_ext': '打印机 USB-B / 老式接口 / 延长线',
    },
    'bank': {
        'portable_standard': '常规便携充电宝',
        'magsafe_wireless': '磁吸 / 无线充电宝',
        'builtin_cable': '自带线 / 伸缩线充电宝',
        'outdoor_solar': '太阳能 / 户外便携宝',
    },
    'hub': {
        'dock_multi_display': '多屏笔记本扩展坞',
        'usb_hub_basic': '基础 USB 集线器',
    },
    'tag': {
        'tracker_card': '防丢卡（卡片形态）',
        'round_key_tag': '圆形 / 钥匙扣防丢器（如 AirTag/Tile）',
        'tag_noise': '保护套 / 车载 GPS / 防偷拍等杂项',
    },
}

FOCUS_SUBFORMS = {
    'audio': frozenset({'tws_in_ear', 'ows_open_ear'}),
    'charger': frozenset({'wall_gan', 'desktop_station'}),
    'cable': frozenset({'usb_data_charge', 'lightning', 'thunderbolt_highspeed'}),
    'bank': frozenset({'portable_standard', 'magsafe_wireless', 'builtin_cable'}),
    'hub': frozenset({'dock_multi_display', 'usb_hub_basic'}),
    'tag': frozenset({'tracker_card'}),
}

# 五大公司聚焦品类（用于覆盖对齐清单，不删除 hub 自有基盘）
COMPANY_FOCUS_CATEGORIES = (
    {'key': 'bank', 'label': '充电宝', 'inFiveMarkets': True, 'focusRole': 'focus', 'focusScope': '便携充电宝（排除发热服电池、户外大电源与保护套）'},
    {'key': 'cable', 'label': '数据线', 'inFiveMarkets': True, 'focusRole': 'focus', 'focusScope': 'USB / Lightning / 雷电充数据线（隔离视频/音频/转接头/套装/打印机线）'},
    {'key': 'charger', 'label': '充电器', 'inFiveMarkets': True, 'focusRole': 'focus', 'focusScope': '墙充 / GaN 快充头与有线多口桌面站（分列无线支架与传统圆口笔电砖）'},
    {'key': 'audio', 'label': '无线耳机（TWS/OWS）', 'inFiveMarkets': True, 'focusRole': 'focus', 'focusScope': '聚焦 TWS 真无线入耳 + OWS 开放式/耳夹/耳挂（骨传导单列，头戴/贴耳隔离展示）'},
    {'key': 'tag', 'label': '防丢卡', 'inFiveMarkets': False, 'focusRole': 'focus_gap', 'focusScope': '卡片形态防丢卡（Track A 2026-12-27 已覆盖 6 站物品查找器；五类市场待补采 7 站 Top100 与 ES 节点）'},
)


def clean_text(s: str | None) -> str:
    return ' '.join(
        ''.join(
            t for t in unicodedata.normalize('NFKC', str(s or ''))
            if unicodedata.category(t) not in ('Cf', 'Cc')
        ).split()
    )


def fold(s: str | None) -> str:
    text = ''.join(
        c for c in unicodedata.normalize('NFKD', s or '').casefold()
        if not unicodedata.combining(c) or c in '\u3099\u309a'
    )
    text = text.replace('\u2019', "'").replace('\u2018', "'").replace('\u02bc', "'")
    text = re.sub(r'[\u2010-\u2015\u2212]', '-', text)
    return ' '.join(unicodedata.normalize('NFC', text).split())


def match(pattern: str, text: str) -> re.Match[str] | None:
    return re.search(unicodedata.normalize('NFC', pattern), text, re.I)


def _strip_brand_artifacts(raw: str) -> str:
    s = clean_text(raw)
    s = s.replace('\u2019', "'").replace('\u2018', "'").replace('\u02bc', "'")
    s = s.replace('\u201c', '"').replace('\u201d', '"')
    if not s:
        return ''
    # 剥离亚马逊页面抓取脏前缀/后缀
    m = re.match(r'(?i)^see\s+more\s+(.+?)\s+products\s*$', s)
    if m:
        s = m.group(1).strip().rstrip('.').strip()
    m = re.match(r'(?i)^visit\s+the\s+(.+?)\s+store\s*$', s)
    if m:
        s = m.group(1).strip().rstrip('.').strip()
    m = re.match(r'(?i)^(?:brand|marque|marca|marke|store)\s*:\s*(.+)$', s)
    if m:
        s = m.group(1).strip()
    if re.match(r'(?i)^click\s+here\b', s):
        return ''
    # 日站双语括号品牌：支持 Prefix(カナ) 与 カナ(Latin)
    m = re.match(r'^([A-Za-z][A-Za-z0-9 &.\'\-+]{1,40})\s*\(([^()]*[\u3040-\u30ff\u4e00-\u9fff][^()]*)\)$', s)
    if m:
        s = m.group(1).strip()
    else:
        m = re.match(r'^([^()]*[\u3040-\u30ff\u4e00-\u9fff][^()]*)\s*\(([A-Za-z][A-Za-z0-9 &.\'\-+]{1,40})\)$', s)
        if m:
            s = m.group(2).strip()
    # 尾随句点归一（如 "Spotminders." -> "Spotminders"）
    s = s.rstrip('.').strip()
    return ' '.join(s.split())


def canonical_brand(raw: str | None) -> tuple[str, str]:
    """返回 (canonical_key, canonical_display)。无法归属时返回 ('', '')。"""
    stripped = _strip_brand_artifacts(raw or '')
    if not stripped:
        return '', ''
    key = ' '.join(stripped.casefold().split())
    if key in UNKNOWN:
        return '', ''
    key = BRAND_ALIASES.get(key, key)
    if key in UNKNOWN:
        return '', ''
    display = BRAND_DISPLAY.get(key, stripped)
    return key, display


# ==================== 多语品类纯度分类规则（v1.4.0） ====================
# 标题只用于判别样本，信号是原文描述，不能看作实测参数。

WIRELESS = (
    r'\bwireless(?:ly)?\b|bluetooth|\btws\b|\btrue wireless\b|kabellos|drahtlos|'
    r'sans[ -]?fil|inalambric|senza fili|ワイヤレス|無線|ブルートゥース|ブルートウース|'
    r'蓝牙|無綫|(?:^|[\s/])bt[ -]?[45-9](?:[.,]\d+)?\b'
)
# 旗舰纯无线系列白名单（仅当无有线/配件否定证据时作为无线依据）
FLAGSHIP_WIRELESS_AUDIO = (
    r'\b(?:airpods(?!.*earpods)|galaxy\s+buds\w*|aeroclip|openfit|openrun|openswim|'
    r'openmove|opencomm|liberty\s*[345]|sleepbuds|pixel\s+buds|'
    r'beats\s+(?:solo\s*[34]|studio\s*pro|studio\s*buds|fit\s*pro|powerbeats|flex)|'
    r'jbl\s+(?:tune\s+(?:flex|buds|beam)|live\s+(?:buds|beam|flex|pro)|wave\s+(?:buds|beam|flex)|vibe\s+(?:buds|beam|flex))|'
    r'shokz\s+open\w*)\b'
)
WIRED = r'\bwired\b|\bearpods\b|kabelgebunden|mit kabel|\bfilaire|cablati|con (?:il )?cavo|con cable|有線'

# 修复旧版误杀（如 "Soft-Earpad"、"2 ear tip sound modes"、"LED Case for Running"、"収納ケース付き"）
# 同步补齐欧语配件词（hulle/coque/etui/funda/custodia），显式豁免 "with charging case" 等整机附盒表述
AUDIO_ACC = (
    r'\b(?:replacement\s+(?:case|tips?|pads?|earpads?|cushions?|cables?)|'
    r'(?:ear[\s-]?tips?|ear[\s-]?pads?|ear\s+cushions?)\s+(?:for|only|compatible|replacement|set\s+for|pack\s+for)|'
    r'silicone\s+(?:case|cover)\s+(?:for|compatible)|'
    r'protective\s+(?:case|cover)\s+(?:for|compatible)|'
    r'carrying\s+case\s+for|charger\s+(?:case\s+)?for\s+(?:airpods|earbuds)|'
    r'case\s+(?:cover\s+)?(?:compatible\s+)?for\s+(?:apple\s+)?(?:airpods|earbuds|earphones|headphones|beats|bose|sony|jbl|soundcore|galaxy\s+buds|shokz|pixel\s+buds)|'
    r'charging\s+case\s+(?:only|replacement|for)|'
    r'adapter\s+for\s+(?:airpods|headphones)|'
    r'headphone\s+(?:stand|amp|amplifier|hook)|'
    r'cable\s+for\s+(?:beats|bose|sony))\b|'
    r'ersatzpolster|oreillettes\s+de\s+rechange|'
    r'(?:hulle|schutzhulle|coque|etui|funda|custodia)\s+(?:de\s+protection\s+|silicone\s+|protectora\s+|protettiva\s+)?(?:fur|pour|para|per)\s+(?:apple\s+)?(?:airpods|earbuds|ecouteurs|kopfhorer|auriculares|auricolari|cuffie|beats|bose|sony|jbl|soundcore|galaxy\s+buds)|'
    r'イヤーピース(?!付属|付き)|イヤーパッド(?:交換|対応|のみ)|交換用(?:イヤー|パッド|ケース)|収納ケースのみ|充電ケースのみ|保護カバー'
)
AUDIO_CHARGING_CASE_EXEMPT = r'with\s+(?:wireless\s+)?charging\s+case|mit\s+lade(?:case|etui|box)|avec\s+boitier|con\s+custodia\s+di\s+ricarica|con\s+estuche\s+de\s+carga|充電ケース付き|収納ケース付き'
# [BLOCKING-2] 工业防噪/射击护耳/医疗助听主品严格排除，同时放行消费级 AirPods Pro 2/3、儿童 85dB 限量耳机与常规耳罩表述
AUDIO_INDUSTRIAL_HEARING = (
    r'\b(?:osha|nrr|\d{2}\s*db\s*(?:nrr|noise\s+reduction)|earplugs?|'
    r'(?:safety|shooting|hearing\s+protection|noise\s+canceling)\s+earmuffs?|'
    r'jobsite.{0,30}(?:earplug|hearing\s+protection|nrr|osha)|(?:earplug|hearing\s+protection|nrr|osha).{0,30}jobsite|'
    r'gun\s+range|shooting|hearing\s+aids?\s+for\s+(?:seniors|adults|elderly)|otc\s+hearing\s+aids?|'
    r'protection\s+auditive|proteccion\s+auditiva|protezione\s+acustica|gehorschutz)\b'
)
CONSUMER_HEARING_FEATURE_BRAND = r'\b(?:airpods|galaxy\s+buds|sony|bose|jabra|sennheiser|soundcore|beats|jbl)\b'

RENEW = r'\b(?:renewed|refurbished|remanufactured|reconditionne|ricondizionato|reacondicionado|generaluberholt)\b|整備済|整備品'

# [CHALLENGE-1] 去除德语 *kabel 前导 \b 以兼容 Schnellladekabel 等复合词，并补齐中文 电缆|数据线
CABLE = (
    r'\b(?:cables?|cavi|cavo|cavetto|cords?|cordon)\b|'
    r'(?:lade|daten|netz|anschluss|verlangerungs|schnelllade|usb[- ]?)?kabeln?\b|'
    r'ladekordel|ケーブル|線材|电缆|数据线'
)
CABLE_LENGTH = r'(?<![\d.])\d+(?:[.,]\d+)?\s*(?:ft|feet|foot|inch|in\b|cm|mm|m\b|meter|metre|metro|メートル|厘米|米)'

# [CHALLENGE-1] 去除德语 *ladegerat/*netzteil 前导 \b，并补齐意语 caricatore/caricabatterie/ricarica 及 power delivery
CHARGER = (
    r'\b(?:wall\s+charger|power\s+adapter|charging\s+block|charger\s+block|plug|brick|power\s+supply|'
    r'usb[- ]?[ca]?\s*charger|charging\s+station|charging\s+stand|charging\s+dock|charging\s+pad|'
    r'gan|power\s+delivery|adaptador\s+de\s+corriente|cargador\s+de\s+pared|adaptateur\s+secteur|'
    r'alimentatore|stecker|caricatore(?:\s+da\s+muro)?|caricabatterie|stazione\s+di\s+(?:ri)?carica|'
    r'chargeur\s+secteur|station\s+de\s+charge)\b|'
    r'(?:schnell|usb[- ]?)?ladegerat\w*|(?:usb[- ]?)?netzteil\w*|'
    r'充電器|電源アダプタ|acアダプタ'
)

# [BLOCKING-1] 德/法/意/西发热服/电热马甲电池排除词
BANK_HEATED_APPAREL = (
    r'beheizbar|heizweste|heizjacke|heizsocken|heizhandschuh|heizstuhl|'
    r'gilet\s+(?:[a-z]+\s+){0,4}chauffant|veste\s+(?:[a-z]+\s+){0,4}chauffant|'
    r'manteau.{0,25}chauffant|doudoune.{0,25}chauffant|echarpe.{0,25}chauffant|'
    r'gilet\s+riscaldat|giacca\s+riscaldat|giubbotto\s+riscaldat|'
    r'chaleco\s+calefact|chaqueta\s+calefact|prenda\s+calefact|'
    r'heated\s+(?:vest|jacket|gloves?|socks?|apparel|clothing)|heating\s+vest|for\s+heated|電熱ベスト|充電式カイロ'
)
BANK_PORTABLE_SUBJECT = (
    r'power[\s-]?banks?|portable\s+(?:phone\s+)?charg|battery\s+pack|external\s+batter|'
    r'batterie\s+externe|bateria\s+(?:portatil|externa)|batteria\s+(?:esterna|portatile)|'
    r'cargador\s+portatil|chargeur\s+portable|caricabatterie\s+portatile|'
    r'ladeakk[u]|mobiles\s+ladegerat|モバイルバッテリ|モバイル充電器|携帯充電器|'
    r'\d{1,3}[\s.,]?\d{3}\s*mah|\d{4,6}\s*mah'
)

TAG_NOISE_STRICT = (
    r'(?:hidden\s+camera|bug\s+detector|anti[- ]?spy|spy\s+camera|rf\s+signal\s+detector|camera\s+detector|privacy\s+pen|'
    r'car\s+gps|magnetic\s+gps|vehicle\s+tracker|obd\b|sim\s+card|monthly\s+(?:fee|subscription)|pet\s+tracker|kids\s+gps|'
    r'みてねみまもり|見守りgps|キッズgps)|'
    r'(?:(?:silicone|leather|waterproof|protective|rugged|hard|wallet)\s+(?:case|cover|holder|sleeve|pouch|skin|keychain|keyring|strap|band|collar)|'
    r'(?:case|cover|holder|sleeve|pouch|skin|keychain|keyring|hulle|schutzhulle|coque|etui|funda|custodia)\s+(?:compatible\s+|designed\s+)?(?:for|fur|pour|para|per|with)\s+(?:apple\s+)?(?:air\s?tag|smart\s?tag|tile|tracker|galaxy\s+smarttag)|'
    r'card\s+holder\s+for\s+airtag|airtag\s+(?:wallet\s+)?(?:holder|case|card\s+holder|keychain|strap|collar|mount)|'
    r'kartenhalter|airtag[- ]?(?:brieftaschen[- ]?halter|kartenhulle)|'
    r'保護ケース|専用ケース)'
)
# [BLOCKING-1] 仅当无 Find My / Find Hub / Wallet Tracker Card / Air Tracker 蓝牙防丢器主体证据时，才按车/宠物项圈 GPS 判杂项
TAG_NOISE_CONTEXTUAL = r'(?:gps\s+tracker\s+for\s+(?:vehicles|cars?|trucks?|dogs?|cats?|pets?)|dog\s+collar|cat\s+collar)'
TAG_BT_FINDER_SUBJECT = r'(?:apple\s+find\s+my|google\s+find\s+hub|find\s+my\s+device|wallet\s+tracker\s+card|bluetooth\s+(?:air\s+)?tracker|bluetooth\s+smart\s+card|air\s+tracker\s*[-–]?\s*\d*\s*pack|item\s+finder)'


def is_tag_noise(text_folded: str) -> bool:
    if match(TAG_NOISE_STRICT, text_folded):
        return True
    if match(TAG_NOISE_CONTEXTUAL, text_folded) and not match(TAG_BT_FINDER_SUBJECT, text_folded):
        return True
    return False


TAG_NOISE_PATTERN = TAG_NOISE_STRICT + '|' + TAG_NOISE_CONTEXTUAL

TAG_CARD_PATTERN = (
    r'\b(?:(?:wallet|geldborsen|brieftaschen|tracker|tracking|locator|finder|smart[\s-]?track|smart[\s-]?tag|air[\s-]?tag|bluetooth|slim)[\s-]+'
    r'(?:(?:tracker|tracking|locator|finder|smart|gps)[\s-]+)?(?:card|karte|carte|tarjeta|carta)|'
    r'(?:card|credit[\s-]?card|karte|karten|carte|carta|tarjeta)[\s-]+'
    r'(?:tracker|tracking|locator|finder|tag|traceur|localisateur|localizzatore|localizador|air[\s-]?tag|di\s+tracciamento)|'
    r'carte[\s-]+(?:de[\s-]+(?:localisation|suivi)|traceur|ultra[\s-]?fine|air[\s-]?tag)|'
    r'carta[\s-]+(?:di[\s-]+tracciamento|tracker)|'
    r'tarjeta[\s-]+(?:de[\s-]+)?(?:localiza\w*|seguimiento|rastreador)|'
    r'chipolo[\s-]+card|surefind[\s-]+carte|clip\s*\d+\s*&\s*card\s*\d+|'
    r'tile[\s-]+slim|finetrack[\s-]+slim|trackcard|smarttrack[\s-]+card|'
    r'eufy[\s-]+(?:security[\s-]+)?smarttrack[\s-]+card|'
    r'wallet[\s-]+(?:finder|tracker)|kartenfinder|im[\s-]+kartenformat|kreditkartenformat|'
    r'karte[\s-]+fur[\s-]+geldbeutel|format[\s-]+carte[\s-]+de[\s-]+credit|formato[\s-]+(?:de[\s-]+)?tarjeta)\b|'
    r'紛失防止カード|トラッカー\s*カード|カード型|(?:エアタグ|air\s?tag)\s*カード|財布.{0,12}カード'
)


def classify_product(group: str, leaf: str, title: str) -> str:
    """多语品类纯度判定。返回空串表示通过，否则返回排除/待核原因。"""
    t = fold(title)
    if not t:
        return '缺商品标题'
    if match(RENEW, t):
        return '翻新或再制造'

    if group == 'audio':
        if match(AUDIO_ACC, t) and not (match(AUDIO_CHARGING_CASE_EXEMPT, t) and not match(r'\b(?:replacement|only|case\s+for|cover\s+for)\b', t)):
            return '耳机配件'
        if match(AUDIO_INDUSTRIAL_HEARING, t) and not (match(r'gehorschutz', t) and match(r'kinder|kids|85\s*db', t)):
            return '音频配件'
        if match(r'\b(?:hearing\s+protection|hearing\s+aids?)\b', t) and not match(CONSUMER_HEARING_FEATURE_BRAND, t):
            return '音频配件'
        if match(r'\b(?:bluetooth\s+transmitter|usb\s+bluetooth\s+adapter|headset\s+stand|headphone\s+splitter|sleep\s+mask\s+cover)\b|送信機のみ', t):
            return '音频配件'
        if match(r'non[- ]wireless|without\s+bluetooth|not\s+wireless|ohne\s+bluetooth|sin\s+bluetooth|non\s+bluetooth|bluetooth非対応', t):
            return '无线证据被否定'
        if match(WIRED, t) and not match(WIRELESS, t):
            return '明确有线'
        if not match(WIRELESS, t):
            # 仅对白名单纯无线旗舰（且无 3.5mm/USB-C 有线特征）豁免
            if not (match(FLAGSHIP_WIRELESS_AUDIO, t) and not match(r'3[.,]5\s*mm|usb[- ]?c\s+(?:headphones|earbuds|earphones)\b', t)):
                return '明确有线' if match(WIRED, t) else '缺无线或蓝牙明示'
        if match(r'\b(?:wireless\s+charging\s+case\s+(?:for|only)|bluetooth\s+receiver|wireless\s+(?:adapter|transmitter)\s+for)\b', t):
            return '音频配件'
        if not match(
            r'headphones?|ear(?:bud|phone|piece)s?|open[- ]?ear|in[- ]?ear|headsets?|'
            r'audi[oó]fonos?|auriculare|auricolar|casqu|cascos?|cuffi\w*|ecouteur|kopfhor|ohrhor|oreillette|'
            r'イヤ[ホフ]|ヘッドホ|骨伝導|ヘッドセット|airpods?|freebuds?|buds|earclip|ear\s*hook|イヤカフ|sleepbuds|aeroclip|openfit|openrun',
            t,
        ):
            return '耳机主体待核'

    elif group == 'bank':
        # 发热服专用电池必须为主用途（前 90 字符内，或未夹在 iPhone/Samsung/Huawei 兼容列表末尾）
        m_heat = match(BANK_HEATED_APPAREL, t)
        if m_heat and not match(r'iphone|samsung|android|ipad|huawei', t[:m_heat.start()]):
            return '设备专用电池、户外电源或配件'
        if match(
            r'starlink|power\s+station|jump\s+start|hand\s+warmer|replacement\s+batter|'
            r'battery\s+(?:case|holder|box)|portable\s+(?:fan|generator)|electric\s+(?:hand\s+warmer|air\s+pump)|'
            r'batter(?:y|ies)\s+for\s+(?:a\s+|the\s+)?(?:heated|camera|drone|gopro|speaker|headset|cordless|dji|controller)|'
            r'モバイルバッテリー用|ポータブル電源',
            t,
        ):
            return '设备专用电池、户外电源或配件'
        # [BLOCKING-1] 发热服排除后再放宽 ersatzakku：仅在非标准充电宝（无 powerbank/magsafe+mAh）或明确工具/设备替换电池时排除
        if match(r'ersatz[- ]?akku', t):
            is_portable_bank = bool(match(r'power[\s-]?bank|magsafe|portable\s+charger', t) and match(r'\d{1,3}[\s.,]?\d{3}\s*mah|\d{4,6}\s*mah', t))
            if not is_portable_bank or match(r'werkzeug|makita|bosch|dewalt|milwaukee|dyson|e[- ]?bike|kamera|camera|drone|heiz', t):
                return '设备专用电池、户外电源或配件'
        if match(
            r'(?:carrying|travel|storage|hard|silicone|protective|eva|zipper)\s+(?:travel\s+)?(?:case|pouch|bag)|'
            r'case\s+(?:replacement\s+|compatible\s+)?(?:for|with)\s+|tasche\s+(?:fur|kompatibel)|'
            r'hulle\s+fur\s+|(?:coque|etui|funda|custodia)\s+(?:de\s+protection\s+|protectrice\s+|protectora\s+|protettiva\s+)?(?:pour|para|per)\s+(?:anker\s+|iniu\s+|ugreen\s+|la\s+|le\s+|el\s+)?(?:power\s?bank|batterie\s+externe|bateria|portable\s+charger)|'
            r'for\s+power\s?bank\s+only|(?:case|pouch|bag|holder|cover|strap|cable|hulle)\s+(?:compatible\s+)?(?:for|fur)\s+(?:anker\s+|a\s+|the\s+|iniu\s+)?(?:power\s?bank|portable\s+charger)|'
            r'protective\s+case\s+for|storage\s+case\s+for|power\s+bank\s+(?:case|pouch)\s+(?:for|only)|専用ケース',
            t,
        ):
            return '充电宝配件'
        if not match(BANK_PORTABLE_SUBJECT, t):
            return '充电宝主体待核'

    elif group == 'hub':
        if match(
            r'\b(?:stand|holder|mount|case|mounter|bracket|cable|sleeve|cover|power\s+supply|power\s+cord|replacement\s+charger|ac\s+adapter)\s+(?:designed\s+|compatible\s+)?(?:for|with)\s+(?:the\s+)?(?:dell\s+|lenovo\s+|anker\s+|hp\s+)?(?:usb.c\s+|thunderbolt\s+|laptop\s+)?(?:dock|hub)|'
            r'ethernet\s+switch|smart\s+home\s+hub|cooling\s+pad\s+for|airtag|hdmi\s+matrix|faceplate\s+for\s+ps5|zigbee',
            t,
        ):
            return '支架、线材或非电脑集线器'
        if match(r'switch\s+2\s+dock|nintendo\s+switch|steam\s+deck|rog\s+ally|legion\s+go|ps[45]\s+(?:console|digital)|xbox\s+series|switch\s+replacement|スイッチ用', t[:95]) and not match(r'macbook|dell|laptop|ipad|surface\s+pro|ordinateur|notebook', t):
            return '游戏机专用配件'
        # [CHALLENGE-1] 允许德语 Datenhub 等复合词
        if not match(
            r'(?:dual|triple|2|3)\s+(?:hdmi|displays?|monitors?).{0,100}(?:power\s+delivery|\bpd\b|usb\s+3)|'
            r'(?:^|\b|daten|usb|multiport|mini|micro)hubs?\b|hub[- ]?usb|usb[- ]?verteiler|docking|dockstation|\bdock\b|dockteck|dockingstation|'
            r'station\s+d.accueil|estacion\s+de\s+acoplamiento|repartiteur\s+usb|multipuerto|multi[- ]?port|multi[- ]?puerto|'
            r'port\s+replicator|usb\s+(?:port\s+)?splitter|usb[- ]?switch|multiport|[3-9]\s*(?:in|en|em|合)\s*1|'
            r'usbハブ|ハブ|ドック|ドッキング|多機能アダプタ|concentrador|adaptador\s+multiple|adattatore\s+multiplo',
            t,
        ):
            return '扩展坞主体待核'

    elif group == 'cable':
        # 1. 视频、音频、网卡与工业串口转接线
        if match(
            r'usb[ -]?(?:type[- ]?)?c(?:\s*\([^)]{0,24}\))?\s*(?:to|auf|zu|vers|a|para|an|[-→>])\s*(?:hdmi|hdtv|display\s*port|dp\b|vga|dvi|aux)|'
            r'thunderbolt\s*[2345]?\s*(?:to|auf|zu|vers|a|para|-)\s*(?:hdmi|hdtv|display\s*port|dp\b|vga|dvi|mini\s*dp)|'
            r'(?:lightning|iphone)\s*(?:to|vers|a|auf|para|-)\s*(?:hdmi|hdtv|3[.,]5\s*mm|jack|aux)|'
            r'\b(?:hdmi|hdtv|display\s*port)\s*(?:[12]\.[0-9a-z]\s*)?(?:cable|kabel|cord|adapter|adattatore|adaptateur)|'
            r'\bcavo\s+(?:hdmi|aux|displayport)\b|\bcable\s+(?:hdmi|aux|jack)\b|\bmini\s+display\s*port\b|'
            r'(?:usb|type)[ -]?c\s*(?:\([^)]{0,16}\))?\s*(?:to|-)?\s*(?:hdmi|displayport).*ケーブル|'
            r'(?:hdmi|displayport|vga|dvi)\s*(?:to|auf|vers|a|para)\s*usb|'
            r'usb.{0,12}(?:rs[- ]?232|serial\s+port)|(?:usb|type).{0,9}(?:to|a|auf|vers|-)\s*(?:rj45|ethernet|3[.,]5\s*mm)|'
            r'\b(?:dvi|vga)\s+(?:kabel|cord|cable)|10\s*gigabit\s+ethernet|sfp\+|rete\s+in\s+fibra\s+ottica|\bobd2\b|'
            r'cavo\s+adattatore\s+di\s+rete|adattatore\s+lightning\s+a\s+usb.*otg',
            t,
        ):
            return '视频、网络或专用转接线'
        # 2. 车载点烟器电源头套装（不误杀普通 CarPlay 数据线与螺旋车充线）
        if match(r'car\s+phone\s+charger|cigarette\s+lighter|kfz[- ]?ladegerat|chargeur\s+voiture|cargador\s+de\s+coche|caricabatterie\s+auto|シガーソケット', t) or (
            match(r'auto\s+ladegerat', t) and not match(r'spiralkabel|ladekabel', t)
        ):
            return '含电源头套装'
        # 3. 墙充/电源头+线套装（含 IT/FR/DE/GB 常见写法，避免误杀仅在 SEO 词中含 Caricatore/Chargeur 的纯线）
        if match(
            r'with[\s\w]{0,22}(?:wall\s+charge\s+block|usb\s+c\s+charge\s+plug|brick|foldable\s+block|uk\s+plug|usb\s+plug\s+wall)|'
            r'(?:with|and|con|avec|mit)\s+(?:a\s+|an\s+)?(?:[1234]\d\s*w\s+)?(?:wall\s+|usb[- ]?c\s+)?(?:wall\s+adapter|charge\s+plug|plug\s+adapter|charger\s+(?:plug|block)|charging\s+(?:brick|cube|block))|'
            r'ladegerat\s+(?:\d+\s*pack\s+|mit\s+)(?:usb|kabel)|netzteil\s+mit\s+.*kabel|'
            r'caricabatterie\s+con\s+cavo|chargeur\s+(?:apple\s+|mfi\s+|certifie\s+){0,3}(?:et|avec)\s+cable|'
            r'adaptateur\s+secteur\s+usb\s+avec\s+cable|uk\s+plug\s+adapter',
            t,
        ):
            return '含电源头套装'
        # 4. 独立转接头/非线材（无真实线长标记且以转接头为主体）
        if match(
            r'(?:^|\b)(?:\d+\s*[- ]?pack\s+)?(?:[a-z0-9]+\s+){0,2}(?:usb[- ]?c\s+(?:type\s+c\s+)?to\s+lightning|lightning\s+to\s+usb[- ]?c|usb[- ]?c\s+to\s+usb[- ]?a|micro\s+usb\s+to\s+lightning|da\s+lightning\s+a\s+usb[- ]?c|usb[- ]?c\s+(?:femmina|female)\s+(?:a|to)\s+lightning|lightning\s+(?:femmina|female)\s+(?:a|to)\s+usb[- ]?c|micro\s+usb\s+a\s+lightning|usb[- ]?c\s+a\s+lightning)\s+(?:adapter|adaptateur|adattatore|adaptador|converter|dongle)\b|'
            r'^(?:adattatore|adaptador|adaptateur)\s+(?:da\s+|ricarica\s+)?(?:lightning|usb[- ]?c|micro\s+usb)\b',
            t,
        ) and not match(CABLE_LENGTH, t):
            return '转接器或缺线材明示'
        # 5. 明示仅充电
        if match(r'charge[- ]?only|charging\s+only|power\s+only|no\s+data\s+(?:sync|transfer)|does\s+not\s+support\s+data|no\s+sync|nur\s+laden|nur\s+zum\s+laden|ohne\s+datenu?bertragung|充電専用|データ転送不可|solo\s+(?:la\s+)?(?:ricarica|carga)|sin\s+datos', t):
            return '明示仅充电'
        if not match(CABLE, t):
            return '转接器或缺线材明示'
        if match(r'dc\s+barrel|barrel\s+plug|electric\s+toothbrush|pedicure|massage\s+gun|beard\s+trimmer|replacement\s+(?:charger|cord)\s+for\s+(?:fitbit|shaver|toothbrush)|専用充電ケーブル', t):
            return '专用充电线'
        if match(
            r'charger\s+(?:block|cube)|usb\s+wall\s+charger|wall\s+charger\s+(?:block|plug)|with\s+(?:\d{1,3}w\s+)?wall\s+(?:charger|adapter)|'
            r'(?:charger|wall)\s+block\s+with|plug\s+with\s+(?:usb|cable)|wall\s+charger\s+(?:with|\d)|'
            r'charg(?:er|ing)\s+(?:adapter|block)\s+(?:with|and|&)|power\s+adapter\s+with|charger\s+cube\s+with|'
            r'^(?:[a-z0-9 -]{0,12})?(?:earbuds?|headphones?|earphones?|headset)\b|cable\s+ties?|cable\s+management|'
            r'cable\s+(?:holder|clip|protector|organizer)|splitter\s+for\s+headphones|usb\s+(?:c|type.c)\s+(?:to\s+)?3\.5\s*mm|'
            r'aux\s+cable|hdmi\s+cable|ethernet\s+cable|displayport\s+cable|audio\s+cable|kabelbinder|保護カバー|イヤホン|変換コネクタのみ',
            t,
        ):
            return '含电源头套装、其他线材或配件'

    elif group == 'charger':
        if match(r'druckerpatrone|tintenpatrone|ink\s+cartridge|charging\s+cart|32[- ]?(?:device|bay|slot)\s+charging|mobile\s+charging\s+cabinet|netzkabel\s+fur\s+laptop|ac\s+power\s+cord\s+for', t):
            return '非充电器杂项'
        if match(
            r'\b(?:usb[- ]?c\s+to\s+(?:magnetic|pencil|ipencil)|usb[- ]?c\s+magnetic\s+adapter|usb[- ]?c\s+pencil\s+adapter|'
            r'(?:angle|degree)\s+adapters?|magnetic\s+adapter\s+pd|pencil\s+charger\s+adapter|adapter\s+for\s+apple\s+pencil|'
            r'magnetic\s+(?:3|2)\s+adapter)\b|usb[- ]?c\s+charging\s+cable\s+for\s+apple\s+pencil|'
            r'apple\s+pencil.{0,40}(?:adapter|connector)|pencil.{0,14}ladeadapter|'
            r'(?:90|180|360).{0,8}(?:winkel|角度|度|degree|°).{0,20}(?:adapter|アダプタ)|'
            r'(?:magnetic|magnetisch|magnetico).{0,15}(?:connector|24pin|20pin|9pin|usb[- ]?c\s+adapter|adattatore)|'
            r'usb[- ]?c\s+male\s+to\s+(?:usb[- ]?c|lightning)\s+female|female\s+to\s+usb[- ]?c\s+male|'
            r'adattatore\s+(?:per\s+)?(?:lightning|usb[- ]?c).{0,35}(?:femmina|maschio)|'
            r'adattatore\s+ricarica\s+usb[- ]?c\s+compatibile\s+apple\s+pencil|adattatore\s+magnetico\s+usb[- ]?c|専用変換アダプタ',
            t,
        ):
            return '转接头、磁吸接头或笔配件'
        t = re.sub(r'\b(?:not\s+(?:a\s+|an\s+)?|no\s+|without\s+(?:a\s+|an\s+)?|non[- ]|kein(?:e)?\s+)(?:power\s?bank|battery\s+pack)\b', '', t)
        if match(r'car\s+charger|cigarette\s+lighter|auto\s+ladegerat|allume.cigare|車載充電器|車用充電器', t):
            return '车载专用电源'
        if match(
            r'power\s?bank|battery\s+pack|jump\s+starter|portable\s+power\s+station|'
            r'portable\s+charger.{0,40}\d{4,}\s*mah|replacement\s+batter|organizer\s+(?:case|for)|'
            r'protective\s+(?:case|cover)|wall\s+mount\s+for|case\s+for\s+(?:apple\s+|macbook\s+|anker\s+)?(?:power\s+adapter|charger)|充電器用|専用収納',
            t,
        ):
            return '电池或充电器配件'
        if match(r'charger\s+not\s+included|without\s+(?:the\s+)?(?:wall\s+)?(?:plug|adapter|charger)|adapter\s+not\s+included|no\s+(?:wall\s+)?(?:block|adapter|plug)\s+included|cable\s+only|cord\s+only|ケーブルのみ', t) and leaf != 'station':
            return '明示不含充电器'
        if not match(CHARGER, t):
            if match(CABLE, t) and not match(r'\b(?:ac|power|wall|block|plug|adapter|adaptor|cargador|alimentatore|chargeur|stecker|caricatore|caricabatterie)\b|netzteil|\d{1,3}\s*w\b|充電器', t):
                return '疑似单线'
            if not match(r'charg(?:er|ing)|adapter|adaptor|magsafe|alimentateur|lade|adaptateur|caricabatterie|caricatore|cargador|chargeur|carga\s+(?:rapida|inalambrica)|stazione\s+(?:di\s+)?(?:ri)?carica|adaptador|alimentation|充電|アダプタ|電源', t):
                return '充电器主体待核'

    elif group == 'tag':
        if is_tag_noise(t):
            return '防丢器配件或非蓝牙定位设备'

    return ''


def classify_subform(group: str, leaf: str, title: str) -> str:
    """确定性多语细分形态拆解，确保与 FOCUS_SUBFORMS / SUBFORM_LABELS 对齐。"""
    t = fold(title)

    if group == 'audio':
        # [CHALLENGE-2 & R2-BLOCKING-1] 颈挂、睡眠头带/眼罩、冬日耳暖、游戏/办公 UC 耳麦/单耳/TV 严禁混入 tws_in_ear
        if match(
            r'neckband|beats\s+flex|wi[- ]?c\d+|nackenband|tour\s+de\s+cou|ネックバンド|around[- ]?neck|'
            r'sleep\s+(?:headphones|mask|headband|earbuds)|sleepbuds|schlafkopfhorer|schlafmaske|'
            r'(?:masque|casque|bandeau|ecouteurs).{0,22}(?:de\s+sommeil|pour\s+dormir)|ecouteurs\s+sommeil|ecouteurs\s+sleep|bandeau\s+bluetooth|'
            r'cuffie\s+per\s+dormire|fascia.{0,18}bluetooth|auriculares\s+para\s+dormir|睡眠用|アイマスク|ear\s+warmers?|'
            r'gaming[- ]?headset|kraken\s+kitty|gaming\s+und\s+streaming|jbl\s+quantum\s+\d+|beyerdynamic\s+mmx|'
            r'jabra\s+evolve(?!\d*\s*buds)|poly\s+voyager|\bms\s+teams\b|\buc[- ]?headset\b|\bpc\s+headset\b|'
            r'freisprech\s+telefon|bluetooth\s+headset\s+handy|headset\s+mit\s+mikrofon.{0,28}(?:usb[- ]?[ac]|teams|\buc\b)|'
            r'call\s*center|trucker|mono\s+headset|single\s+ear|one\s+ear|片耳|tv\s+headphones|cuffie\s+(?:per\s+)?tv|rf\s+wireless|walkie\s+talkie',
            t,
        ):
            return 'other_audio'
        # [CHALLENGE-2] 骨传导与空气传导 OWS 明确分列
        if match(r'bone\s+conduction|knochenschall|conduction\s+osseuse|conduzione\s+ossea|conduccion\s+osea|骨伝導|openrun|openswim|openmove|opencomm', t):
            return 'bone_conduction'
        if match(
            r'open[- ]?ear|clip[- ]?on|ear[- ]?clip|ear[- ]?cuff|ear[- ]?hook|openfit|aeroclip|aerofit|openfree|'
            r'oreilles?\s+(?:libres?|ouvert\w*)|clip\s+oreille|clip\s+apert\w*|'
            r'オープンイヤー|イヤーカフ|耳掛け|耳かけ|耳を塞がない|空气传导|气传导|开放式|耳夹',
            t,
        ):
            return 'ows_open_ear'
        # [CHALLENGE-2 & R2-BLOCKING-1] 显式头戴/贴耳、儿童头戴与旗舰头戴系列；豁免运动耳挂词组 over-ear hook/earbuds/buds
        explicit_over_on = bool(match(
            r'over[-\s]+ear(?!\s+(?:hook|earbud|ear\s+bud|bud|earphone|fit))|overear|'
            r'on[-\s]+ear(?!\s+(?:hook|earbud|bud))|supra[- ]?aur|circum[- ]?aur|ohrumschliessend|ohraufliegend|'
            r'arceau|diadema|padiglione|airpods\s+max|beats\s+solo(?!\s+buds)|beats\s+studio\s+pro|'
            r'\bwh[- ]?(?:ch|1000|xb)\w*|\bq20i\b|\bq30\b|\bq31i\b|\bspace\s+(?:one|2|q45)\b|'
            r'\bjbl\s+(?:tune\s+[567]\d0|live\s+[67]\d0)(?:nc|bt|btnc)?\b|\bjbl\s+(?:tour\s+one|junior\s+\d+)\b|'
            r'\bsonos\s+ace\b|sennheiser\s+(?:momentum\s+[345](?!.*true\s+wireless)|accentum)|'
            r'bowers\s*&\s*wilkins\s+px\d|nothing\s+headphone|cmf\s+headphone|'
            r'earfun\s+wave|tozo\s+ht\d|marshall\s+(?:major|monitor|milton)|fofun\s+nc95|'
            r'bose\s+quietcomfort(?!.*(?:earbuds?|ecouteurs|auricolari))|'
            r'kinderkopfhorer|kopfhorer\s+(?:fur\s+)?kinder|kinder\s+kopfhorer|headphones\s+for\s+kids|kids\s+(?:wireless\s+)?headphones|'
            r'オーバーイヤー|オンイヤー|ヘッドホン(?!.*イヤホン)',
            t,
        ))
        strict_in_ear = bool(match(
            r'in[- ]?ear|ear[- ]?buds?|true[- ]?wireless|\btws\b|airpods(?!\s+max)|galaxy\s+buds|'
            r'freebuds|\bbuds\b|intra[- ]?auriculair|soundform\s+nano|'
            r'\bliberty\s*\d|\btune\s+(?:flex|beam|buds)|\bwave\s+(?:beam|buds|flex)|'
            r'\blive\s+(?:beam|buds|flex|pro)|\bvibe\s+(?:beam|buds|flex)|'
            r'\bp[234]\d?i\b|earfun\s+(?:air|free)|tozo\s+(?:t\d|a\d|nc\d|crystal)|'
            r'pixel\s+buds|redmi\s+buds|完全ワイヤレス|イヤホン|ワイヤレスイヤホン',
            t,
        ))
        strong_in_ear = strict_in_ear or bool(match(r'ohrhorer|earphones?', t))
        weak_in_ear = bool(match(r'ecouteurs|auricolari', t))
        if explicit_over_on and not strict_in_ear:
            return 'over_on_ear'
        if leaf == 'open_ear' and not explicit_over_on and not strong_in_ear and not weak_in_ear:
            return 'ows_open_ear'
        if leaf in ('over_ear', 'on_ear') and not strict_in_ear:
            return 'over_on_ear'
        if leaf in ('anc', 'bluetooth'):
            # [R2-BLOCKING-1] 混合节点严禁无入耳/TWS线索默认落入 tws_in_ear
            return 'tws_in_ear' if strong_in_ear else 'over_on_ear'
        if strong_in_ear or weak_in_ear or leaf == 'in_ear':
            return 'tws_in_ear'
        return 'other_audio'

    if group == 'charger':
        if match(r'power\s+strip|surge\s+protector|extension\s+cord|ac\s+outlet|steckdosenleiste|mehrfachsteckdose|steckdosenadapter.{0,20}uberspannungsschutz|multiprise|ciabatta|regleta|電源タップ', t):
            return 'power_strip_other'
        # [R2-BLOCKING-3] 补齐 Qi2/Qi2.2 隔功率无线站、Magnetic Wireless Charger、Wireless 2-in-1 及德/英无线充电板
        if match(
            r'3[- ]?in[- ]?1|2[- ]?in[- ]?1.{0,28}(?:watch|magsafe|wireless|foldable)|'
            r'wireless\s+[23][- ]?in[- ]?1|magnetic\s+wireless\s+charg|'
            r'wireless\s+charg(?:er|ing)\s+(?:stand|station|pad|dock)|'
            r'magsafe\s+(?:compatible\s+)?(?:[23][- ]?in[- ]?1|stand|station|pad|dock|charger|foldable)|'
            r'qi2(?:\.2)?\s+(?:\d{1,2}\s*w\s+)?(?:wireless|magsafe|stand|station|pad|foldable|charger)|'
            r'charging\s+pad|ladepad|magnetisches\s+drahtloses\s+ladegerat|kabellose\s+ladestation|'
            r'chargeur\s+sans\s+fil|caricatore\s+wireless|cargador\s+inalambrico|ワイヤレス充電(?:器|スタンド)',
            t,
        ) and not match(r'\bwall\s+charger\b|\bgan\s+(?:ii|iii|prime|iv)?\s*\d{2,3}\s*w\b|\b\d{2,3}\s*w\s+gan\b', t):
            return 'wireless_stand'
        # [R2-BLOCKING-3] 补齐 Surface 专口砖、带乘号圆口孔径及欧/日站无 USB-C/GaN/PD 的传统品牌专口笔电砖
        has_modern_usbc = bool(match(r'\b(?:usb[- ]?c|usbc|type[- ]?c|typ[- ]?c|gan|power\s+delivery|pd)\b|タイプ\s*c|\b[2-6][- ]?ports?\b|multi[- ]?port', t))
        is_explicit_barrel_or_prop = bool(match(
            r'\d[.,]\d\s*[*x×]\s*\d[.,]\d+\s*mm|\b(?:3[.,]0|4[.,]0|4[.,]5|5[.,]5|7[.,]4)\s*mm\b|'
            r'barrel|round\s+tip|square\s+tip|slim\s+tip|blue\s+tip|blaue\s+spitze|青い先端|'
            r'\b[tl][- ]?tip\b|\b2t[- ]?tip\b|magsafe\s*[12]\b|mags\s+safe\s+1\b|magnetic\s*2\b|mag\s*2\b|'
            r'\b1[56]\s*(?:tips?|tipps?|stecker|dc[- ]?adaptern?|fiches)\b|universal.{0,25}(?:18v[- ]?20v|15\s+stecker|16\s+tips)|'
            r'(?:charger|adapter|ladekabel|netzteil|ladegerat|chargeur|alimentation|充電器).{0,35}surface\s+(?:pro|laptop|book|go)|'
            r'surface\s+(?:pro|laptop|book|go|ladekabel|charger|充電器).{0,35}(?:15\s*v\s*4\s*a|charger|adapter|power|ladekabel|netzteil|ladegerat|chargeur|65\s*w)',
            t,
        ))
        is_oem_brand_brick = bool(not has_modern_usbc and match(
            r'(?:for|fur|pour|per|para|fit\s+for|compatible\s+(?:with|avec|mit)|passend\s+fur|対応)\s+(?:[a-z0-9./-]+\s+){0,3}'
            r'(?:hp|dell|lenovo|asus|acer|toshiba|fujitsu|nec|panasonic|レノボ|富士通)\b.{0,35}'
            r'(?:pavilion|inspiron|thinkpad|ideapad|latitude|probook|elitebook|vivobook|zenbook|aspire|swift|spin|chromebook|extensa|lifebook|lavie|v14|v15|let.?s\s*note|レッツノート)|'
            r'(?:lenovo|dell|hp|asus|acer|toshiba|fujitsu|nec)\s*[.,]?\s*(?:ideapad|inspiron|pavilion|elitebook|probook|vivobook|aspire|swift|lifebook|lavie)|'
            r'\b(?:16|18|19(?:\.5)?)\s*v\s+\d|\b19\s*v\s+per\s+sostituzione|\b20\s*v\s+3[.,]25\s*a\b|レッツノート.{0,20}16\s*v',
            t,
        ))
        if (is_explicit_barrel_or_prop and not match(r'\bgan\b|multi[- ]?port|\b[2-6][- ]?ports?\b', t) and not (match(r'usb[- ]?c|type[- ]?c', t) and match(r'magnetic\s*3|magsafe\s*3', t))) or is_oem_brand_brick:
            return 'oem_laptop_brick'
        if leaf == 'station' or match(r'charging\s+station|desktop\s+charger|multi[- ]?device|ladestation|station\s+de\s+charge|stazione\s+di\s+(?:ri)?carica|estacion\s+de\s+carga|充電ステーション', t):
            return 'desktop_station'
        return 'wall_gan'

    if group == 'cable':
        if match(r'printer\s+cable|usb[- ]?b\b|druckerkabel|cavo\s+stampante|cable\s+impresora|mini[- ]?b\b|mini\s+usb|30[- ]?pin|extension\s+cable|verlangerung|rallonge|prolunga|延長ケーブル', t):
            return 'legacy_printer_ext'
        if leaf == 'thunderbolt' or match(r'thunderbolt|usb4|usb\s*4\b|(?:40|80|120)\s*gbps', t):
            return 'thunderbolt_highspeed'
        if leaf == 'lightning' or match(r'\blightning\b', t):
            return 'lightning'
        return 'usb_data_charge'

    if group == 'bank':
        if match(r'solar|ソーラー|camping\s+light|hand\s+crank', t):
            return 'outdoor_solar'
        if match(r'magsafe|qi2|wireless|magnet(?:ic|isch|ique|ico)|マグネット|ワイヤレス', t):
            return 'magsafe_wireless'
        if match(r'(?:built[- ]?in|integrated|retractable).{0,20}(?:cable|cord)|kabel.{0,15}integriert|cables?\s+integres?|cavo\s+integrato|cable\s+integrado|ケーブル内蔵|内蔵ケーブル', t):
            return 'builtin_cable'
        return 'portable_standard'

    if group == 'hub':
        if leaf == 'dock' or match(r'docking|\bdock\b|dual\s+hdmi|triple\s+display|ドッキング', t):
            return 'dock_multi_display'
        return 'usb_hub_basic'

    if group == 'tag':
        if is_tag_noise(t):
            return 'tag_noise'
        is_apple_puck = bool(match(r'^apple\s+air\s?tag\b', t))
        if not is_apple_puck and match(TAG_CARD_PATTERN, t):
            return 'tracker_card'
        return 'round_key_tag'

    return 'other'


def _round2(value: Decimal) -> float:
    return float(value.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP))


def weighted_price_stats(pairs: list[tuple[int, int]] | list[list[int]]) -> tuple[float | None, float | None]:
    """根据 (price_cents, units) 列表计算 (量权均价 weightedAsp, 量权中位价 weightedMedianPrice)。"""
    valid = [(int(p), int(u)) for p, u in pairs if p and p > 0 and u and u > 0]
    if not valid:
        return None, None
    total_units = sum(u for _, u in valid)
    if total_units <= 0:
        return None, None
    total_cents = sum(Decimal(p) * Decimal(u) for p, u in valid)
    weighted_asp = _round2(total_cents / Decimal(total_units) / Decimal(100))
    # 量权中位价：按价格升序累计销量达到 50% 处的单价
    ordered = sorted(valid, key=lambda x: x[0])
    half = total_units / 2
    acc = 0
    w_median = ordered[-1][0]
    for p, u in ordered:
        acc += u
        if acc >= half:
            w_median = p
            break
    return weighted_asp, _round2(Decimal(w_median) / Decimal(100))


def summarize_tag_gap(rivals_path: Path, own_path: Path) -> dict | None:
    """只读提取 Track A（2026-12-27）6 站防丢器/防丢卡核验统计与缺口声明，绝不伪造 12-28 榜单数。"""
    if not rivals_path.is_file():
        return None
    rivals = json.loads(rivals_path.read_bytes())
    own = json.loads(own_path.read_bytes()) if own_path.is_file() else {}
    by_site = {}
    total_rows = total_units = card_rows = card_units = round_rows = noise_rows = 0
    for node in rivals.get('nodes', []):
        if node.get('group') != 'tag' or node.get('archived'):
            continue
        site = node['site']
        sub_n = Counter()
        sub_u = Counter()
        top_cards = []
        for row in node.get('rows', []):
            asin, _, brand, title, units, amount, price = row[:7]
            sf = classify_subform('tag', 'tag', title)
            sub_n[sf] += 1
            sub_u[sf] += units
            if sf == 'tracker_card':
                _, display = canonical_brand(brand)
                top_cards.append({
                    'asin': asin,
                    'brand': display or brand,
                    'units': units,
                    'price': round(price / 100, 2) if price else None,
                    'title': title[:120],
                })
        top_cards.sort(key=lambda x: (-x['units'], x['asin']))
        n_all = len(node.get('rows', []))
        u_all = sum(r[4] for r in node.get('rows', []))
        c_n = sub_n['tracker_card']
        c_u = sub_u['tracker_card']
        by_site[site] = {
            'nodeId': node['id'],
            'label': node['label'],
            'rows': n_all,
            'units': u_all,
            'cardRows': c_n,
            'cardUnits': c_u,
            'cardShareRowsPct': round(100 * c_n / n_all, 1) if n_all else 0.0,
            'cardShareUnitsPct': round(100 * c_u / u_all, 1) if u_all else 0.0,
            'roundRows': sub_n['round_key_tag'],
            'noiseRows': sub_n['tag_noise'],
            'topCards': top_cards[:3],
        }
        total_rows += n_all
        total_units += u_all
        card_rows += c_n
        card_units += c_u
        round_rows += sub_n['round_key_tag']
        noise_rows += sub_n['tag_noise']
    novoo_tag_items = [x for x in own.get('items', []) if x.get('group') == 'tag']
    novoo_tag_recent = sum(x.get('recent') or 0 for x in novoo_tag_items)
    return {
        'status': 'track_a_only_gap_in_five_markets',
        'label': '防丢卡（物品查找器 · 卡片形态）',
        'trackAAsOf': rivals.get('asOf', ''),
        'trackASource': '竞品销售.json（Sorftime product_search · 物品查找器节点）',
        'coveredSites': sorted(by_site),
        'missingSites': ['ES'],
        'missingInFiveMarkets': [
            '2026-12-28 7 站 category_products Top100 畅销榜快照',
            '西班牙站（ES）物品查找器叶节点 ID 发现与采集',
            '美国站近 12 个完整月 historyPanel 月内上榜明细',
            '重点防丢卡 product_detail 二次复查',
        ],
        'collectionSpecFile': '数据治理/采集清单_防丢卡与缺口补采.json',
        'totals': {
            'rows': total_rows,
            'units': total_units,
            'cardRows': card_rows,
            'cardUnits': card_units,
            'cardShareRowsPct': round(100 * card_rows / total_rows, 1) if total_rows else 0.0,
            'cardShareUnitsPct': round(100 * card_units / total_units, 1) if total_units else 0.0,
            'roundRows': round_rows,
            'noiseRows': noise_rows,
            'novooTagItems': len(novoo_tag_items),
            'novooTagRecentUnits': novoo_tag_recent,
            'novooLastMonth': own.get('last', ''),
        },
        'bySite': by_site,
    }
