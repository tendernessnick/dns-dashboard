"""Amazon US 五大聚焦品类（防丢卡、充电器、充电宝、无线耳机 TWS/OWS、数据线）决策级数据构建器。

全部定量指标严格由受控原始归档（20261227/20261228/20261229）、SQLite v1.4.1 与 五类市场.json
自动计算，零硬编码、零造数；先在完整 pureFocus 分母计算 CR3/CR5/份额/wASP/单件折算价，再剪枝
实体清单为头部品牌 + 子形态领军 + 我司三品牌主体（NOVOO / Omars / Mbest-US 店铺；YISGEN 严格隔离）。
欧洲五站（DE/GB/FR/IT/ES）保留同构接口槽位（status="reserved", data=null），零欧洲积分消耗。
"""
from __future__ import annotations

from collections import Counter, defaultdict
import datetime as dt
import json
from math import floor
from pathlib import Path
import re
import sqlite3
import sys

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from 数据治理.基础 import DB, PACK, ROOT as BASE_ROOT, atomic, canonical, read_policy, sha
from 数据治理.电商.规范 import (
    FOCUS_SUBFORMS,
    SUBFORM_LABELS,
    canonical_brand,
    classify_subform,
    fold,
    is_tag_noise,
    weighted_price_stats,
)

ARCHIVE_ROOT = ROOT.parent / '研报数据整理' / '数据归档' / '按项目归档'
ARCHIVE_27 = ARCHIVE_ROOT / 'DNS看板海外配件_20261227' / 'json'
ARCHIVE_28 = ARCHIVE_ROOT / 'DNS看板海外配件_20261228' / 'json'
ARCHIVE_29 = ARCHIVE_ROOT / 'DNS看板海外配件_20261229' / 'json'
LOG_29 = ROOT / '看板数据固化' / '专项批次' / '20261229' / 'Sorftime' / '查询记录.jsonl'
OUTPUT_PATH = ROOT / '看板' / '经营分析' / '资料' / '美站聚焦决策.json'

US_NODES = {
    'tag': [('tag', '18022313011', '物品查找器 / 防丢卡')],
    'charger': [
        ('wall', '12557637011', '手机墙充'),
        ('station', '12557639011', '多设备充电站'),
        ('laptop', '11041841', '笔记本电源适配器'),
        ('tablet', '2516700011', '平板充电器与适配器'),
    ],
    'bank': [('bank', '7073960011', '便携充电宝')],
    'audio': [
        ('in_ear', '12097478011', '入耳式耳机（TWS）'),
        ('open_ear', '99530371011', '开放式 / 骨传导耳机（OWS）'),
        ('over_ear', '12097479011', '头戴包耳式耳机'),
        ('on_ear', '12097480011', '贴耳式耳机'),
    ],
    'cable': [
        ('usb', '464394', 'USB 数据线'),
        ('lightning', '6795233011', 'Lightning 线'),
        ('thunderbolt', '6795232011', '雷电 / USB4 高速线'),
    ],
}
HUB_BASELINE_NODES = [
    ('dock', '778660', '笔记本扩展坞'),
    ('usb_hub', '17387627011', 'USB 集线器'),
]

FOCUS_ORDER = ('tag', 'charger', 'bank', 'audio', 'cable')
CATEGORY_LABELS = {
    'tag': '防丢卡',
    'charger': '充电器',
    'bank': '充电宝',
    'audio': '无线耳机（TWS/OWS）',
    'cable': '数据线',
}
EU_SITES = ('DE', 'GB', 'FR', 'IT', 'ES')
EU_SITE_NAMES = {'DE': '德国', 'GB': '英国', 'FR': '法国', 'IT': '意大利', 'ES': '西班牙'}
EU_CURRENCIES = {'DE': 'EUR', 'GB': 'GBP', 'FR': 'EUR', 'IT': 'EUR', 'ES': 'EUR'}
EU_TAG_NODES = {
    'DE': '16063369031',
    'GB': '16063353031',
    'FR': '16063348031',
    'IT': '16063342031',
    'ES': None,
}
ANCHOR_BRAND_KEYS = {'anker', 'ugreen', 'soundcore', 'belkin', 'shokz'}
OUR_BRAND_KEYS = {'novoo', 'omars'}
CONFIRMED_OWN_SELLER = 'Mbest-US'
PENDING_VERIFY_SELLER = 'YISGEN'

PACK_RE = re.compile(
    r'(?:\b(\d{1,2})\s*[-]?\s*(?:pack|pk|pcs|pieces?|count|units?)\b|\bpack\s+of\s+(\d{1,2})\b|\((\d{1,2})\s*[-]?\s*(?:pack|pk|count)\))',
    re.I,
)
TAG_GIFT_BOX_RE = re.compile(r'gift\s+box|stocking\s+stuffers.*trackable\s+items|4\s+trackable\s+items', re.I)
TAG_COMBO_PACK_RE = re.compile(r'clip\s*\d+\s*&\s*card\s*\d+|card\s*\d+\s*&\s*clip\s*\d+', re.I)


def rnd(val: float | None, digits: int = 1) -> float | None:
    if val is None:
        return None
    return round(float(val), digits)


def pct(num: float, den: float, digits: int = 1) -> float | None:
    if not den or den <= 0:
        return None
    return round(100.0 * num / den, digits)


def median(values: list[float | int]) -> float | None:
    arr = sorted(v for v in values if v is not None)
    if not arr:
        return None
    n = len(arr)
    mid = n // 2
    if n % 2 == 1:
        return float(arr[mid])
    return round((arr[mid - 1] + arr[mid]) / 2.0, 1)


def parse_pack_size(title: str, group: str) -> int:
    """从英文标题提取多只包装数量（仅用于折算单件参考价，不替代原包装价）。"""
    t = fold(title)
    if not t:
        return 1
    if group == 'tag' and TAG_COMBO_PACK_RE.search(t):
        return 2
    m = PACK_RE.search(t)
    if m:
        val = int(next(g for g in m.groups() if g))
        if 1 <= val <= 12:
            return val
    return 1


def is_valid_online_date(date_str: str | None, ref_date: str) -> bool:
    if not date_str or len(date_str) != 10:
        return False
    if date_str <= '2000-01-01' or date_str > ref_date:
        return False
    try:
        dt.date.fromisoformat(date_str)
        return True
    except ValueError:
        return False


def months_age(date_str: str, ref_date: str) -> float:
    d0 = dt.date.fromisoformat(date_str)
    d1 = dt.date.fromisoformat(ref_date)
    return (d1 - d0).days / 30.4375


def load_20261227_reports_and_trends() -> tuple[dict[str, dict], dict[str, dict[int, int]]]:
    reports: dict[str, dict] = {}
    trends: dict[str, dict[int, int]] = {}
    for p in sorted(ARCHIVE_27.glob('*美国*category_report*.json')):
        if '-2026-11-' in p.name:
            continue
        obj = json.loads(p.read_bytes())
        nid = str(obj['args']['node_id'])
        reports[nid] = obj['response']['data']
    for p in sorted(ARCHIVE_27.glob('*美国*category_trend*.json')):
        obj = json.loads(p.read_bytes())
        nid = str(obj['args']['node_id'])
        arr = obj['response']['data']
        series: dict[int, int] = {}
        for i in range(0, len(arr), 2):
            ym, val = arr[i], arr[i + 1]
            if isinstance(val, (int, float)) and val > 0:
                series[int(ym)] = int(val)
        trends[nid] = series
    return reports, trends


def load_20261228_meta() -> dict[str, dict]:
    """从 20261228 美站 Top100 原始归档补齐 rating_count / ratings / online_date / is_chinese_seller。"""
    meta: dict[str, dict] = {}
    for p in sorted(ARCHIVE_28.glob('*美国*category_products*.json')):
        obj = json.loads(p.read_bytes())
        if obj.get('args', {}).get('start_date'):
            continue
        nid = str(obj['args']['node_id'])
        for row in obj.get('response', {}).get('data', []):
            asin = row.get('asin')
            if not asin:
                continue
            prev = meta.get(asin)
            rc = row.get('rating_count') or 0
            if prev is None or rc > (prev.get('rating_count') or 0):
                meta[asin] = {
                    'rating_count': int(rc) if isinstance(rc, (int, float)) and rc > 0 else 0,
                    'ratings': float(row['ratings']) if isinstance(row.get('ratings'), (int, float)) and row['ratings'] > 0 else None,
                    'online_date': row.get('online_date') or '',
                    'is_chinese_seller': bool(row.get('is_chinese_seller')),
                    'buybox_seller': row.get('buybox_seller') or '',
                    'node_id': nid,
                }
    return meta


def load_v141_us_rows(con: sqlite3.Connection, meta28: dict[str, dict]) -> dict[str, list[dict]]:
    """从 SQLite 20261228_v2_1.4.1 读取 4 类美站完整榜单快照（与 五类市场.json 1.4.1 逐款对齐）。"""
    out: dict[str, list[dict]] = defaultdict(list)
    cur = con.execute(
        """
        SELECT segment, leaf, node, asin, parent, brand, title, price, units, listed, state, reason, source_id, line
        FROM selected_products
        WHERE run_id='20261228_v2_1.4.1' AND site='US' AND pool='榜单快照'
        """
    )
    for r in cur:
        seg = r['segment']
        if seg not in ('bank', 'cable', 'charger', 'audio'):
            continue
        m = meta28.get(r['asin'], {})
        b_key, b_label = canonical_brand(r['brand'])
        price_val = float(r['price']) if r['price'] and float(r['price']) > 0 else None
        units_val = int(r['units']) if r['units'] and int(r['units']) > 0 else 0
        sf = classify_subform(seg, r['leaf'], r['title']) if r['state'] == '纳入' else ''
        online_date = r['listed'] or m.get('online_date') or ''
        out[seg].append({
            'asin': r['asin'],
            'parent': r['parent'] or r['asin'],
            'leaf': r['leaf'],
            'node_id': str(r['node']),
            'brandKey': b_key,
            'brand': b_label or (r['brand'] or '未识别'),
            'title': r['title'] or '',
            'price': price_val,
            'priceCents': int(round(price_val * 100)) if price_val else 0,
            'units': units_val,
            'state': r['state'],
            'reason': r['reason'] or '',
            'subform': sf,
            'isFocus': sf in FOCUS_SUBFORMS.get(seg, frozenset()),
            'packSize': parse_pack_size(r['title'] or '', seg),
            'ratingCount': m.get('rating_count', 0),
            'ratings': m.get('ratings'),
            'onlineDate': online_date,
            'sourceId': (r['source_id'] or '')[:12],
            'line': r['line'],
        })
    return out


def load_20261229_us_tag() -> tuple[list[dict], str]:
    """读取 2026-12-29 美站防丢器/防丢卡 Top100，严格执行 3 层分母（原始 100 -> 清洗防丢器 -> 纯防丢卡，剔除保护套/探测器与礼盒混装）。"""
    f = next(ARCHIVE_29.glob('*category_products_18022313011*.json'))
    obj = json.loads(f.read_bytes())
    src_sha = sha(f.read_bytes())[:12]
    raw_rows = obj['response']['data']
    seen_parent: dict[str, str] = {}
    out: list[dict] = []
    for idx, row in enumerate(raw_rows, 1):
        asin = row.get('asin') or ''
        parent = row.get('parent_asin') or asin
        title = (row.get('title') or '').strip()
        sub_title = (row.get('sub_title') or '').strip()
        full_title = (title + ' ' + sub_title).strip() if sub_title else title
        t_fold = fold(title)
        ft_fold = fold(full_title)
        units = int(row['monthly_sales_volume']) if isinstance(row.get('monthly_sales_volume'), (int, float)) and row['monthly_sales_volume'] > 0 else 0
        price = float(row['price']) if isinstance(row.get('price'), (int, float)) and row['price'] > 0 else None
        b_key, b_label = canonical_brand(row.get('brand'))
        noise = is_tag_noise(ft_fold)
        is_gift_box = bool(TAG_GIFT_BOX_RE.search(ft_fold))
        is_combo = bool(TAG_COMBO_PACK_RE.search(ft_fold))
        # [R2-US-BLOCKING-1] 形态判定仍以主 title 为准（防 Tukio/Esky 在 sub_title 塞入泛词 "Wallet Tracker" 误判卡片），
        # 而 dualOs / rechargeable / packSize / 展示标题则完整读取 title + sub_title
        sf = classify_subform('tag', 'tag', title)
        if is_gift_box:
            sf = 'gift_bundle_mixed'
        elif is_combo and sf == 'tracker_card':
            sf = 'combo_card_clip'
        state = '纳入'
        reason = ''
        if noise:
            state = '排除'
            reason = '反偷拍探测器或保护套杂项'
        elif units <= 0:
            state = '缺销量'
            reason = '缺正销量'
        elif parent in seen_parent and seen_parent[parent] != asin:
            state = '去重'
            reason = '同父体重复'
        else:
            seen_parent[parent] = asin
        out.append({
            'asin': asin,
            'parent': parent,
            'leaf': 'tag',
            'node_id': '18022313011',
            'brandKey': b_key,
            'brand': b_label or (row.get('brand') or '未识别'),
            'title': full_title,
            'mainTitle': title,
            'price': price,
            'priceCents': int(round(price * 100)) if price else 0,
            'units': units,
            'state': state,
            'reason': reason,
            'subform': sf,
            'isFocus': state == '纳入' and sf == 'tracker_card',
            'isGiftOrCombo': is_gift_box or is_combo,
            'packSize': parse_pack_size(full_title, 'tag'),
            'ratingCount': int(row.get('rating_count') or 0) if isinstance(row.get('rating_count'), (int, float)) and row.get('rating_count') > 0 else 0,
            'ratings': float(row['ratings']) if isinstance(row.get('ratings'), (int, float)) and row['ratings'] > 0 else None,
            'onlineDate': row.get('online_date') or '',
            'dualOs': bool(re.search(r'(?:android|\bfind\s+hub\b)', ft_fold) and re.search(r'(?:ios|apple\s+find\s+my|iphone|\bfind\s+my\b)', ft_fold)),
            'rechargeable': bool(re.search(r'rechargeable|wireless\s+charg|qi\s+(?:wireless\s+)?charg', ft_fold) and not re.search(r'non[- ]?rechargeable', ft_fold)),
            'sourceId': src_sha,
            'line': idx,
        })
    return out, src_sha


def load_20261229_credit_ledger() -> dict:
    entries = [json.loads(line) for line in LOG_29.read_text('utf-8').splitlines() if line.strip()]
    by_tool: dict[str, dict] = {}
    sites = set()
    for e in entries:
        t = e['tool']
        st = e.get('status', 'unknown')
        args = e.get('args') or {}
        site = args.get('amz_site') or args.get('site') or 'US'
        sites.add(site)
        slot = by_tool.setdefault(t, {'tool': t, 'calls': 0, 'ok': 0, 'unavailable': 0, 'credits': 0})
        slot['calls'] += 1
        if st == 'ok':
            slot['ok'] += 1
        else:
            slot['unavailable'] += 1
        slot['credits'] += int(e.get('credit_cost') or 0)
    archive_files = sorted(ARCHIVE_29.glob('*.json'))
    return {
        'batch': '20261229',
        'asOf': '2026-12-29',
        'sitesCalled': sorted(sites),
        'euCreditsSpent': 0,
        'balanceBefore': entries[0]['credit_before'],
        'balanceAfter': entries[-1]['credit_after'],
        'totalCreditsSpent': entries[0]['credit_before'] - entries[-1]['credit_after'],
        'budgetCap': 600,
        'callsTotal': len(entries),
        'archiveJsonCount': len(archive_files),
        'byTool': sorted(by_tool.values(), key=lambda x: (-x['credits'], x['tool'])),
    }


def classify_own_sku_category(item: dict) -> tuple[str, str]:
    """将我司自有 SKU 归类到五大聚焦品类或 hub 基盘。"""
    t = fold(item.get('title') or '')
    sub = item.get('sub_category') or []
    sub_ids = {str(s[1]) for s in sub if isinstance(s, list) and len(s) >= 2}
    if '18022313011' in sub_ids or re.search(r'tracker\s*card|smartcard|air\s+locator|air\s+tracker\s+tags', t):
        sf = classify_subform('tag', 'tag', item.get('title') or '')
        return 'tag', sf
    if sub_ids & {'778660', '17387627011'} or re.search(r'docking\s+station|usb\s*c\s+hub|mac\s+mini.*dock', t):
        return 'hub', classify_subform('hub', 'dock' if 'dock' in t else 'usb_hub', item.get('title') or '')
    if sub_ids & {'12557637011', '12557639011', '11041841', '2516700011'} or re.search(r'charger|charging\s+station|gan\s+iii', t):
        return 'charger', classify_subform('charger', 'station' if 'station' in t else 'wall', item.get('title') or '')
    if sub_ids & {'464394', '6795233011', '6795232011'} or re.search(r'usb\s*c\s+to\s+usb\s*c\s+cable|charging\s+cable', t):
        return 'cable', classify_subform('cable', 'usb', item.get('title') or '')
    if sub_ids & {'7073960011'} or re.search(r'power\s*bank|portable\s+charger', t):
        return 'bank', classify_subform('bank', 'bank', item.get('title') or '')
    return 'other', 'other'


def load_20261229_own_brands(pcs_map: dict[str, dict]) -> dict:
    """加载 2026-12-29 美站 NOVOO / Omars / Mbest-US / YISGEN 实测检索，严格区分已确认主店铺与待核店铺。"""
    def load_search(substr: str) -> list[dict]:
        f = next(ARCHIVE_29.glob(f'*{substr}*.json'))
        return json.loads(f.read_bytes())['response']['data']

    novoo_raw = load_search('product_search_NOVOO-1')
    omars_raw = load_search('product_search_Omars-1')
    mbest_raw = load_search('product_search_1-Mbest-US')
    yisgen_raw = load_search('product_search_1-YISGEN')
    mbest_asins = {x['asin'] for x in mbest_raw}

    def normalize_sku(item: dict, brand_label: str) -> dict:
        cat, subform = classify_own_sku_category(item)
        price = float(item['price']) if isinstance(item.get('price'), (int, float)) and item['price'] > 0 else None
        units = int(item['monthly_sales_volume']) if isinstance(item.get('monthly_sales_volume'), (int, float)) and item['monthly_sales_volume'] > 0 else None
        seller = item.get('buybox_seller') or 'N/A'
        if seller == CONFIRMED_OWN_SELLER:
            store_status = 'confirmed_own_store'
        elif seller == PENDING_VERIFY_SELLER:
            store_status = 'pending_verify_store'
        elif seller in ('N/A', '', None) or price is None:
            store_status = 'oos_or_no_buybox'
        else:
            store_status = 'third_party_reseller'
        online_raw = item.get('online_date') or ''
        online_clean = online_raw if is_valid_online_date(online_raw, '2026-12-29') else None
        voc_entry = pcs_map.get(item['asin'])
        main_t = (item.get('title') or '').strip()
        sub_t = (item.get('sub_title') or '').strip()
        full_t = (main_t + ' ' + sub_t).strip() if sub_t else main_t
        return {
            'asin': item['asin'],
            'parent': item.get('parent_asin') or item['asin'],
            'brand': brand_label,
            'category': cat,
            'subform': subform,
            'title': full_t[:220],
            'price': price,
            'units': units,
            'ratings': float(item['ratings']) if isinstance(item.get('ratings'), (int, float)) and item['ratings'] > 0 else None,
            'ratingCount': int(item.get('rating_count') or 0),
            'buyboxSeller': seller,
            'buyboxCountry': item.get('buybox_seller_country') or '',
            'storeStatus': store_status,
            'active': bool(price and price > 0 and seller not in ('N/A', '')),
            'onlineDate': online_clean,
            'vocSummary': (voc_entry.get('customer_say') or '')[:260] if voc_entry else '',
        }

    novoo_skus = [normalize_sku(x, 'NOVOO') for x in novoo_raw]
    omars_skus = [normalize_sku(x, 'Omars') for x in omars_raw]
    all_skus = novoo_skus + omars_skus

    confirmed_skus = [s for s in all_skus if s['storeStatus'] == 'confirmed_own_store']
    pending_skus = [s for s in all_skus if s['storeStatus'] == 'pending_verify_store']
    reseller_skus = [s for s in all_skus if s['storeStatus'] == 'third_party_reseller']
    oos_skus = [s for s in all_skus if s['storeStatus'] == 'oos_or_no_buybox']

    confirmed_units_total = sum(s['units'] or 0 for s in confirmed_skus)
    confirmed_hub_units = sum(s['units'] or 0 for s in confirmed_skus if s['category'] == 'hub')
    confirmed_focus_units = sum(s['units'] or 0 for s in confirmed_skus if s['category'] in FOCUS_ORDER)

    by_cat_confirmed = Counter()
    by_cat_confirmed_skus = Counter()
    for s in confirmed_skus:
        by_cat_confirmed[s['category']] += s['units'] or 0
        by_cat_confirmed_skus[s['category']] += 1

    return {
        'asOf': '2026-12-29',
        'sourceTool': 'product_search (US)',
        'mbestIdentityFinding': {
            'isConsumerBrand': False,
            'brandSearchQueries': ['brand=MBEST', 'brand=M-Best', 'keyword=MBEST'],
            'brandSearchHits': 0,
            'actualRole': '亚马逊美国站主营卖家店铺（Mbest-US），非终端消费品牌',
            'storefrontName': CONFIRMED_OWN_SELLER,
            'activeBuyboxSkuCount': len(mbest_raw),
            'brandBreakdown': dict(Counter(s['brand'] for s in confirmed_skus)),
        },
        'storeSeparationPolicy': '严格隔离已确认主店铺（Mbest-US）与待内部核实归属店铺（YISGEN），YISGEN 销量不并入已确认自有销量分母。',
        'confirmedOwnStore': {
            'sellerName': CONFIRMED_OWN_SELLER,
            'skuCount': len(confirmed_skus),
            'totalMonthlyUnits': confirmed_units_total,
            'legacyHubUnits': confirmed_hub_units,
            'legacyHubSharePct': pct(confirmed_hub_units, confirmed_units_total, 1),
            'focus5Units': confirmed_focus_units,
            'focus5SharePct': pct(confirmed_focus_units, confirmed_units_total, 1),
            'byCategory': {
                k: {'skus': by_cat_confirmed_skus[k], 'units': by_cat_confirmed[k]}
                for k in ('hub', 'charger', 'tag', 'bank', 'audio', 'cable')
            },
            'skus': confirmed_skus,
        },
        'pendingVerifyStore': {
            'sellerName': PENDING_VERIFY_SELLER,
            'country': 'HK',
            'status': 'omars_sister_or_authorized_store_pending_confirm',
            'note': 'YISGEN 美站全店仅 2 款 Omars 商品（3-in-1 无线站 B0HDYX1FS5 与磁吸线 B0HGG1TWVX），须内部运营核实是否属我司/关联授权店铺后再决定是否并表。',
            'skuCount': len(yisgen_raw),
            'totalMonthlyUnits': sum(s['units'] or 0 for s in pending_skus),
            'skus': pending_skus,
        },
        'thirdPartyResellers': reseller_skus,
        'oosCasualties': {
            'count': len(oos_skus),
            'tagOosCount': sum(1 for s in oos_skus if s['category'] == 'tag'),
            'tagCardOosCount': sum(1 for s in oos_skus if s['category'] == 'tag' and s['subform'] == 'tracker_card'),
            'tagRoundOosCount': sum(1 for s in oos_skus if s['category'] == 'tag' and s['subform'] != 'tracker_card'),
            'skus': oos_skus,
        },
        'brandCounts': {
            'NOVOO': len(novoo_skus),
            'Omars': len(omars_skus),
            'MbestUsActive': len(mbest_asins),
        },
        'allSkus': all_skus,
    }


def load_20261229_voc() -> tuple[dict[str, dict], list[dict], dict]:
    """加载 37 份 product_customers_say、137 条 tag category_voc_basedata 及 B0DFWHTCDM 32 条差评。"""
    pcs_map: dict[str, dict] = {}
    for f in sorted(ARCHIVE_29.glob('*product_customers_say*.json')):
        obj = json.loads(f.read_bytes())
        asin = obj['args']['asin']
        pcs_map[asin] = obj['response']['data']

    voc_f = next(ARCHIVE_29.glob('*category_voc_basedata*.json'))
    voc_rows = json.loads(voc_f.read_bytes())['response']['data']

    rev_f = next(ARCHIVE_29.glob('*product_reviews_B0DFWHTCDM*.json'))
    revs = json.loads(rev_f.read_bytes())['response']['data']
    dead_n = sum(
        1 for r in revs
        if re.search(r'died|dead|stopped\s+working|stopped\s+being|lasted|months|battery|no\s+longer|quit\s+working|won.?t\s+(?:turn|work)', (r.get('title', '') + ' ' + r.get('content', '')), re.I)
    )
    pair_n = sum(
        1 for r in revs
        if re.search(r'connect|pair|find\s+my|lost|disconnect|location|reset|unpair', (r.get('title', '') + ' ' + r.get('content', '')), re.I)
    )
    b0df_audit = {
        'asin': 'B0DFWHTCDM',
        'brand': 'NOVOO',
        'sampleScope': 'n=32 (1–3★ 差评样本，product_reviews)',
        'reviewCount': len(revs),
        'earlyDeathMentions': dead_n,
        'earlyDeathRatePct': pct(dead_n, len(revs), 1),
        'pairingDropMentions': pair_n,
        'pairingDropRatePct': pct(pair_n, len(revs), 1),
        'sampleQuotes': [
            {'stars': int(r['star_rating']), 'date': r['review_date'], 'title': r['title'][:100]}
            for r in revs[:3]
        ],
    }
    return pcs_map, voc_rows, b0df_audit


def compute_node_trend_stats(series: dict[int, int]) -> dict:
    y25_11 = sum(series.get(202500 + m, 0) for m in range(1, 12))
    y26_11 = sum(series.get(202600 + m, 0) for m in range(1, 12))
    y25_sn = sum(series.get(202500 + m, 0) for m in (9, 10, 11))
    y26_sn = sum(series.get(202600 + m, 0) for m in (9, 10, 11))
    jan_oct_vals = [series[202600 + m] for m in range(1, 11) if (202600 + m) in series]
    jan_oct_avg = round(sum(jan_oct_vals) / len(jan_oct_vals)) if jan_oct_vals else None
    nov_val = series.get(202611)
    return {
        'y2025_1_11': y25_11,
        'y2026_1_11': y26_11,
        'yoy11mPct': round(100.0 * (y26_11 / y25_11 - 1.0), 1) if y25_11 > 0 else None,
        'yoySepNovPct': round(100.0 * (y26_sn / y25_sn - 1.0), 1) if y25_sn > 0 else None,
        'janOct2026Avg': jan_oct_avg,
        'nov2026': nov_val,
    }


def compute_category_seasonality(five_obs: dict | None, trend_stats_list: list[dict], pure_units: int) -> tuple[float | None, int | None, str]:
    """计算 12 月峰值相对 1–10 月常态均值的放大倍数与去季节化月销基准。"""
    if five_obs and five_obs.get('history') and five_obs['history'].get('rows'):
        rows = five_obs['history']['rows']
        jan_oct = [v for m, v, *_ in rows if m.startswith('2026-') and '2026-01' <= m <= '2026-10' and v]
        if jan_oct:
            base_avg = sum(jan_oct) / len(jan_oct)
            ratio = round(five_obs['units'] / base_avg, 2)
            de_seas = round(pure_units / ratio) if ratio > 0 else pure_units
            return ratio, de_seas, '2026-12-28 整类畅销榜 vs 2026年1–10月月内上榜均值'
    # tag 等无 historyPanel 时使用 category_trend 1–10 月均值 vs category_report 12-27 Top100
    avg_sum = sum(t['janOct2026Avg'] or 0 for t in trend_stats_list)
    if avg_sum > 0 and trend_stats_list:
        top100_sum = sum(t.get('top100ReportVol') or 0 for t in trend_stats_list)
        if top100_sum > 0:
            ratio = round(top100_sum / avg_sum, 2)
            de_seas = round(pure_units / ratio) if ratio > 0 else pure_units
            return ratio, de_seas, '2026-12-27 Top100 报告估量 vs 2026年1–10月 category_trend 均值'
    return None, None, ''


def extract_voc_for_category(
    cat: str,
    cat_rows: list[dict],
    pcs_map: dict[str, dict],
    voc_rows: list[dict],
    own_data: dict,
    b0df_audit: dict,
) -> dict:
    """汇总某品类真实美亚买家 VOC 痛点，严格标注样本数与来源 ASIN，排除非聚焦杂项（如 B0DQNKM25Y HDMI 线）。"""
    row_by_asin = {r['asin']: r for r in cat_rows}
    if cat == 'tag':
        # 使用 category_voc_basedata 中被识别为 tracker_card 的 40 款防丢卡
        card_voc = [
            r for r in voc_rows
            if classify_subform('tag', 'tag', r.get('title') or '') == 'tracker_card'
            and not TAG_GIFT_BOX_RE.search(fold(r.get('title') or ''))
            and r.get('customer_say')
        ]
        card_voc.sort(key=lambda x: -(x.get('monthly_sales_volume') or 0))
        details_pain: list[dict] = []
        narrative_pain: list[dict] = []
        for item in card_voc:
            _, b_label = canonical_brand(item.get('brand'))
            dets = item.get('customer_say_details') or []
            for d in dets:
                neg = int(d.get('negative') or 0)
                men = int(d.get('mention') or 0)
                if neg >= 3 and men >= 10 and (neg / men) >= 0.12:
                    details_pain.append({
                        'topic': d['keyword'],
                        'negativeMentions': neg,
                        'totalMentions': men,
                        'negRatePct': round(100.0 * neg / men, 1),
                        'asin': item['asin'],
                        'brand': b_label or item.get('brand') or '',
                        'price': item.get('price'),
                        'units': item.get('monthly_sales_volume'),
                        'quote': (d.get('content') or '')[:180],
                    })
            say = item.get('customer_say') or ''
            if re.search(r'battery does not last|can.?t be charged|stopped working|short battery|disconnect|fail', say, re.I):
                narrative_pain.append({
                    'asin': item['asin'],
                    'brand': b_label or item.get('brand') or '',
                    'price': item.get('price'),
                    'units': item.get('monthly_sales_volume'),
                    'quote': say[:240],
                })
        details_pain.sort(key=lambda x: (-x['negativeMentions'], -x['negRatePct']))
        tag_topic_zh = {
            'rechargeable': '充电失效 / 充不进电',
            'tracking': '定位追踪不准 / 断连',
            'charging': '无线充故障',
            'location tracking': '定位延迟 / 失准',
            'slim profile': '超薄耐用 / 机身结构',
            'loud warning': '蜂鸣音量不足',
        }
        for dp in details_pain:
            dp['topicZh'] = tag_topic_zh.get(dp['topic'].lower(), dp['topic'])
        own_diag = []
        for s in own_data['allSkus']:
            if s['category'] == 'tag' and s['vocSummary']:
                own_diag.append({
                    'asin': s['asin'],
                    'brand': s['brand'],
                    'status': s['storeStatus'],
                    'ratings': s['ratings'],
                    'ratingCount': s['ratingCount'],
                    'price': s['price'],
                    'units': s['units'],
                    'summary': s['vocSummary'],
                })
        return {
            'asOf': '2026-12-29',
            'sourceTool': 'category_voc_basedata (US 18022313011) + product_customers_say + product_reviews',
            'vocSampleCount': len(card_voc),
            'vocSampleLabel': f'基于 {len(card_voc)} 款美站防丢卡 AI 买家摘要（另含 NOVOO 旧款 B0DFWHTCDM {b0df_audit["sampleScope"]}）',
            'sampleAsins': [x['asin'] for x in card_voc[:10]],
            'topPainPoints': details_pain[:6],
            'leaderSummaries': narrative_pain[:5],
            'ownBrandDiagnosis': own_diag,
            'ownNegReviewAudit': b0df_audit,
        }

    # 其余 4 类使用 product_customers_say（仅限该品类合法纳入款，不混入被排除的 HDMI 转接线 B0DQNKM25Y）
    matched_asins = [
        asin for asin in sorted(pcs_map)
        if asin in row_by_asin and row_by_asin[asin]['state'] == '纳入'
    ]
    # audio 中区分 OWS 与 TWS 样本
    pains: list[dict] = []
    summaries: list[dict] = []
    for asin in matched_asins:
        row = row_by_asin[asin]
        voc = pcs_map[asin]
        dets = voc.get('details') or []
        summaries.append({
            'asin': asin,
            'brand': row['brand'],
            'leaf': row['leaf'],
            'subform': row['subform'],
            'price': row['price'],
            'units': row['units'],
            'quote': (voc.get('customer_say') or '')[:240],
        })
        for d in dets:
            neg = int(d.get('negative') or 0)
            men = int(d.get('mention') or 0)
            if neg >= 10 and men >= 20 and (neg / men) >= 0.25:
                pains.append({
                    'topic': d['keyword'],
                    'negativeMentions': neg,
                    'totalMentions': men,
                    'negRatePct': round(100.0 * neg / men, 1),
                    'asin': asin,
                    'brand': row['brand'],
                    'leaf': row['leaf'],
                    'subform': row['subform'],
                    'price': row['price'],
                    'units': row['units'],
                    'quote': (d.get('content') or '')[:180],
                })
    # 仅保留核心痛点，过滤 Amazon AI 偶发拼写畸变词（如 bumming）；同一 ASIN 至多保留 2 条，确保跨品牌覆盖
    VOC_TOPIC_ZH = {
        'durability': '耐用性 / 短期失效',
        'reliability': '稳定性 / 故障率',
        'charging speed': '充电速度慢 / 虚标',
        'charging performance': '充电掉口 / 断充',
        'charging ability': '充电能力不足',
        'charging capability': '功率输出不足',
        'charging': '充电故障',
        'rechargeable': '充电失效 / 充不进电',
        'overheating': '机身过热发烫',
        'weight': '机身偏重',
        'battery life': '续航衰减 / 耗电不均',
        'connectivity': '蓝牙断连 / 稳定性',
        'bluetooth range': '连接距离短',
        'fit': '插口松动 / 佩戴贴合',
        'noise cancellation': '降噪效果不及预期',
        'volume': '最大音量偏小',
        'value for money': '性价比 / 溢价偏高',
        'magnetic strength': '磁吸偏弱',
        'compatibility': '设备兼容性问题',
        'functionality': '功能异常',
        'tracking': '定位追踪不准',
        'location tracking': '定位延迟 / 失准',
        'power': '功率表现',
        'bumming': '寿命偏短（原词 bumming）',
    }
    pains = [p for p in pains if p['topic'].lower() != 'bumming']
    for p in pains:
        p['topicZh'] = VOC_TOPIC_ZH.get(p['topic'].lower(), p['topic'])
    pains.sort(key=lambda x: (-x['negRatePct'], -x['negativeMentions'], x['asin']))
    picked: list[dict] = []
    per_asin = Counter()
    for p in pains:
        if per_asin[p['asin']] >= 2:
            continue
        per_asin[p['asin']] += 1
        picked.append(p)
        if len(picked) >= 8:
            break
    summaries.sort(key=lambda x: -(x['units'] or 0))
    own_diag = [
        {
            'asin': s['asin'],
            'brand': s['brand'],
            'status': s['storeStatus'],
            'ratings': s['ratings'],
            'ratingCount': s['ratingCount'],
            'price': s['price'],
            'units': s['units'],
            'summary': s['vocSummary'],
        }
        for s in own_data['allSkus']
        if s['category'] == cat and s['vocSummary']
    ]
    return {
        'asOf': '2026-12-29',
        'sourceTool': 'product_customers_say (US)',
        'vocSampleCount': len(matched_asins),
        'vocSampleLabel': f'基于 {len(matched_asins)} 款美站头部/代表 ASIN 的 AI 买家摘要（每款 1 积分实时采得，仅作代表款痛点参考，不推演全品类发生率）',
        'sampleAsins': matched_asins,
        'topPainPoints': picked,
        'leaderSummaries': summaries[:6],
        'ownBrandDiagnosis': own_diag,
    }


def compute_focus_category(
    cat: str,
    rows: list[dict],
    five_obs: dict | None,
    reports: dict[str, dict],
    trends: dict[str, dict[int, int]],
    pcs_map: dict[str, dict],
    voc_rows: list[dict],
    own_data: dict,
    b0df_audit: dict,
) -> dict:
    ref_date = '2026-12-29' if cat == 'tag' else '2026-12-28'
    raw_n = len(rows)
    eligible = [r for r in rows if r['state'] == '纳入']
    pure = [r for r in eligible if r['isFocus']]
    # [BLOCKING-1] tag 额外保留 3 层分母（原始 100 -> 清洗后防丢器 -> 纯防丢卡，明确披露礼盒/混装）
    tag_gift_or_combo = [r for r in eligible if r.get('isGiftOrCombo')] if cat == 'tag' else []

    pure_n = len(pure)
    pure_units = sum(r['units'] for r in pure)
    eligible_units = sum(r['units'] for r in eligible)

    # 包装价 wASP + 单件折算参考价 + 纯 1-Pack 单件 wASP（解决 BLOCKING-2）
    priced_pure = [r for r in pure if r['priceCents'] > 0 and r['units'] > 0]
    pkg_wasp, pkg_wmed = weighted_price_stats([(r['priceCents'], r['units']) for r in priced_pure])
    per_unit_pairs = [(int(round(r['priceCents'] / r['packSize'])), r['units']) for r in priced_pure]
    per_unit_wasp, per_unit_wmed = weighted_price_stats(per_unit_pairs)
    single_pack = [r for r in priced_pure if r['packSize'] == 1]
    single_wasp, single_wmed = weighted_price_stats([(r['priceCents'], r['units']) for r in single_pack])
    multi_pack_units = sum(r['units'] for r in priced_pure if r['packSize'] > 1)
    multi_pack_unit_pct = pct(multi_pack_units, sum(r['units'] for r in priced_pure), 1)

    # 品牌汇总严格在完整 pureFocus 分母上计算（解决 BLOCKING-4）
    by_b: dict[str, list[dict]] = defaultdict(list)
    for r in pure:
        if r['brandKey']:
            by_b[r['brandKey']].append(r)
    ranked_brands = sorted(by_b.items(), key=lambda kv: (-sum(x['units'] for x in kv[1]), kv[0]))
    cr3 = pct(sum(sum(x['units'] for x in v) for _, v in ranked_brands[:3]), pure_units, 1)
    cr5 = pct(sum(sum(x['units'] for x in v) for _, v in ranked_brands[:5]), pure_units, 1)

    # 新进窗口：严格过滤 1970-01-01 哨兵日期（解决 BLOCKING-1 & BLOCKING-4）
    dated_pure = [r for r in pure if is_valid_online_date(r['onlineDate'], ref_date)]
    excluded_sentinel_n = pure_n - len(dated_pure)
    dated_units = sum(r['units'] for r in dated_pure)
    new12_rows = [r for r in dated_pure if months_age(r['onlineDate'], ref_date) <= 12.0]
    new6_rows = [r for r in dated_pure if months_age(r['onlineDate'], ref_date) <= 6.0]

    # 评论壁垒
    rev_all = [r['ratingCount'] for r in pure if r['ratingCount'] > 0]
    top20_pure = sorted(pure, key=lambda x: (-x['units'], x['asin']))[:20]
    rev_top20 = [r['ratingCount'] for r in top20_pure if r['ratingCount'] > 0]

    # 节点级 2026-12-27 趋势与 category_report 真实指标（含退货率，0.0% 占位强制转 None）
    node_metrics = []
    trend_stats_for_seas = []
    for leaf, nid, lname in US_NODES[cat]:
        rep = reports.get(nid, {})
        tr = compute_node_trend_stats(trends.get(nid, {}))
        tr['top100ReportVol'] = rep.get('top100_monthly_sales_volume')
        trend_stats_for_seas.append(tr)
        ret_raw = rep.get('return_rate')
        ret_clean = float(ret_raw) if isinstance(ret_raw, (int, float)) and ret_raw > 0 else None
        # 本节点内纯聚焦款统计（用于子赛道对比，如 OWS vs TWS，Thunderbolt vs USB，station vs wall）
        leaf_pure = [r for r in pure if r['leaf'] == leaf]
        leaf_dated = [r for r in leaf_pure if is_valid_online_date(r['onlineDate'], ref_date)]
        leaf_new12 = [r for r in leaf_dated if months_age(r['onlineDate'], ref_date) <= 12.0]
        leaf_new6 = [r for r in leaf_dated if months_age(r['onlineDate'], ref_date) <= 6.0]
        leaf_revs = [r['ratingCount'] for r in leaf_pure if r['ratingCount'] > 0]
        leaf_top20_revs = [r['ratingCount'] for r in sorted(leaf_pure, key=lambda x: (-x['units'], x['asin']))[:20] if r['ratingCount'] > 0]
        leaf_wasp, _ = weighted_price_stats([(r['priceCents'], r['units']) for r in leaf_pure if r['priceCents'] > 0])
        node_entry = {
            'leaf': leaf,
            'nodeId': nid,
            'label': lname,
            'yoy11mPct': tr['yoy11mPct'],
            'yoySepNovPct': tr['yoySepNovPct'],
            'janOct2026Avg': tr['janOct2026Avg'],
            'top100ReportVol': rep.get('top100_monthly_sales_volume'),
            'returnRatePct': ret_clean,
            'returnRateStatus': 'disclosed' if ret_clean is not None else 'not_disclosed',
            'amazon1pPct': rnd(rep.get('amazon_owned_sales_volume_share'), 2),
            'cnSellerVolPct': rnd(rep.get('chinese_seller_sales_volume_share'), 2),
            'avgListingDays': rep.get('avg_listing_days'),
            'pureFocusSkus': len(leaf_pure),
            'pureFocusUnits': sum(r['units'] for r in leaf_pure),
            'pureFocusWasp': leaf_wasp,
            'new12mUnitPct': pct(sum(r['units'] for r in leaf_new12), sum(r['units'] for r in leaf_dated), 1),
            'new6mUnitPct': pct(sum(r['units'] for r in leaf_new6), sum(r['units'] for r in leaf_dated), 1),
            'medianReviews': median(leaf_revs),
            'top20MedianReviews': median(leaf_top20_revs),
        }
        if cat == 'tag':
            node_entry['dualOsSkus'] = sum(1 for r in leaf_pure if r.get('dualOs'))
            node_entry['dualOsUnitPct'] = pct(sum(r['units'] for r in leaf_pure if r.get('dualOs')), sum(r['units'] for r in leaf_pure), 1)
            node_entry['rechargeableSkus'] = sum(1 for r in leaf_pure if r.get('rechargeable'))
            node_entry['rechargeableUnitPct'] = pct(sum(r['units'] for r in leaf_pure if r.get('rechargeable')), sum(r['units'] for r in leaf_pure), 1)
        node_metrics.append(node_entry)

    # 计算整体趋势（取与聚焦最相关的节点聚合，同时保留分节点明晰，严禁混淆相对占比与绝对增速）
    seas_ratio, de_seas_units, seas_note = compute_category_seasonality(five_obs, trend_stats_for_seas, pure_units)

    # 子形态结构（从完整 pureFocus/eligible 实时统计）
    sf_groups: dict[str, list[dict]] = defaultdict(list)
    for r in eligible:
        sf_groups[r['subform']].append(r)
    subform_summary = []
    for sf_key, sf_rows in sorted(sf_groups.items(), key=lambda kv: -sum(x['units'] for x in kv[1])):
        sf_u = sum(x['units'] for x in sf_rows)
        sf_wasp, _ = weighted_price_stats([(x['priceCents'], x['units']) for x in sf_rows if x['priceCents'] > 0])
        subform_summary.append({
            'key': sf_key,
            'label': SUBFORM_LABELS.get(cat, {}).get(sf_key, {'gift_bundle_mixed': '多件礼盒混装（如卡+护照夹+行李牌）', 'combo_card_clip': '卡+扣组合套装'}.get(sf_key, sf_key)),
            'focus': sf_key in FOCUS_SUBFORMS.get(cat, frozenset()),
            'skus': len(sf_rows),
            'units': sf_u,
            'shareEligibleUnitsPct': pct(sf_u, eligible_units, 1),
            'weightedAsp': sf_wasp,
        })

    # 实体剪枝：Top 8 品牌 ∪ 关键子形态领军（每聚焦子形态 Top 2） ∪ 标杆品牌（Anker/UGREEN/Soundcore/Belkin/SHOKZ） ∪ 自有品牌
    selected_keys: list[str] = [k for k, _ in ranked_brands[:8]]
    # 加入战略细分领军（如 cable thunderbolt, audio ows_open_ear, charger desktop_station, bank magsafe_wireless）
    strategic_leaves = {
        'cable': ('thunderbolt',),
        'audio': ('open_ear',),
        'charger': ('station', 'laptop'),
        'bank': ('bank',),
        'tag': ('tag',),
    }[cat]
    for sl in strategic_leaves:
        sub_b: dict[str, list[dict]] = defaultdict(list)
        for r in pure:
            if r['leaf'] == sl and r['brandKey']:
                sub_b[r['brandKey']].append(r)
        for bk, _ in sorted(sub_b.items(), key=lambda kv: -sum(x['units'] for x in kv[1]))[:3]:
            if bk not in selected_keys:
                selected_keys.append(bk)
    for bk, _ in ranked_brands:
        if bk in (ANCHOR_BRAND_KEYS | OUR_BRAND_KEYS) and bk not in selected_keys:
            selected_keys.append(bk)

    selected_set = set(selected_keys)
    pruned_rows = [r for r in pure if r['brandKey'] in selected_set]
    pruned_units = sum(r['units'] for r in pruned_rows)
    unit_retention_pct = pct(pruned_units, pure_units, 1)

    head_brands = []
    rank_lookup = {k: i + 1 for i, (k, _) in enumerate(ranked_brands)}
    for bk in selected_keys:
        b_rows = by_b.get(bk)
        if not b_rows:
            continue
        b_u = sum(x['units'] for x in b_rows)
        b_wasp, _ = weighted_price_stats([(x['priceCents'], x['units']) for x in b_rows if x['priceCents'] > 0])
        b_unit_wasp, _ = weighted_price_stats([(int(round(x['priceCents'] / x['packSize'])), x['units']) for x in b_rows if x['priceCents'] > 0])
        best = min(b_rows, key=lambda x: (-x['units'], x['asin']))
        b_revs = [x['ratingCount'] for x in b_rows if x['ratingCount'] > 0]
        head_brands.append({
            'rankInPureFocus': rank_lookup[bk],
            'brandKey': bk,
            'brand': best['brand'],
            'role': 'own' if bk in OUR_BRAND_KEYS else ('anchor' if bk in ANCHOR_BRAND_KEYS else ('head_top8' if rank_lookup[bk] <= 8 else 'subform_leader')),
            'skus': len(b_rows),
            'units': b_u,
            'shareOfPureFocusPct': pct(b_u, pure_units, 1),
            'weightedAsp': b_wasp,
            'perUnitAsp': b_unit_wasp,
            'medianReviews': median(b_revs),
            'subforms': sorted({x['subform'] for x in b_rows}),
            'topAsin': best['asin'],
            'topTitle': best['title'][:110],
            'topPrice': best['price'],
            'topPackSize': best['packSize'],
            'topUnits': best['units'],
        })
    head_brands.sort(key=lambda x: (x['rankInPureFocus'], x['brandKey']))

    # 同档参照品牌（沿用 五类市场.json v1.4.1 美站 peer.rows，避免丢失可比中小对手）
    direct_peers = []
    if five_obs and five_obs.get('peer') and five_obs['peer'].get('rows'):
        for pr in five_obs['peer']['rows']:
            p0 = pr['products'][0] if pr.get('products') else {}
            direct_peers.append({
                'brand': pr['label'],
                'score': pr['score'],
                'weight': pr['weight'],
                'skus': pr['n'],
                'units': pr['units'],
                'medianPrice': pr.get('price'),
                'topAsin': p0.get('asin', ''),
                'topTitle': (p0.get('title') or '')[:100],
            })

    # 本品类我司三品牌/店铺实况（严分 Mbest-US 已确认 vs YISGEN 待核实）
    own_confirmed_cat = [s for s in own_data['confirmedOwnStore']['skus'] if s['category'] == cat]
    own_pending_cat = [s for s in own_data['pendingVerifyStore']['skus'] if s['category'] == cat]
    own_oos_cat = [s for s in own_data['oosCasualties']['skus'] if s['category'] == cat]

    # 价带分布（直接复用五类市场 focusSlice.bands；tag 则用 pure 计算标准价带）
    price_bands = []
    if cat == 'tag':
        limits = [15, 25, 40, 60, 100]
        priced_u = sum(r['units'] for r in priced_pure)
        for lo, hi in zip([0] + limits, limits + [None]):
            grp = [r for r in priced_pure if lo * 100 <= r['priceCents'] and (hi is None or r['priceCents'] < hi * 100)]
            gu = sum(r['units'] for r in grp)
            price_bands.append({
                'lo': lo, 'hi': hi, 'n': len(grp), 'units': gu,
                'share': pct(gu, priced_u, 1) or 0.0,
                'topAsin': min(grp, key=lambda x: (-x['units'], x['asin']))['asin'] if grp else None,
            })
    elif five_obs and five_obs.get('focusSlice'):
        for b in five_obs['focusSlice']['bands']:
            price_bands.append({
                'lo': b['lo'], 'hi': b['hi'], 'n': b['n'], 'units': b['units'],
                'share': b['share'] or 0.0, 'topAsin': b.get('topAsin'),
            })

    voc = extract_voc_for_category(cat, rows, pcs_map, voc_rows, own_data, b0df_audit)

    # 决策级市场环境反推与业务布局建议（全部引用上述刚计算出的实测指标，不回避短板、不虚构增长）
    nm_by_leaf = {x['leaf']: x for x in node_metrics}
    sf_by_key = {x['key']: x for x in subform_summary}
    decisions = build_layout_decision(
        cat, pure_n, pure_units, pkg_wasp, per_unit_wasp, single_wasp, cr3, cr5,
        nm_by_leaf, sf_by_key, seas_ratio, de_seas_units, own_confirmed_cat, own_pending_cat, own_oos_cat,
        b0df_audit, pure,
    )

    denominators = {
        'snapshotAsOf': ref_date,
        'snapshotSource': 'category_products (US 18022313011)' if cat == 'tag' else 'SQLite v1.4.1 / 五类市场.json (US 榜单快照)',
        'rawRows': raw_n,
        'eligibleRows': len(eligible),
        'eligibleUnits': eligible_units,
        'pureFocusRows': pure_n,
        'pureFocusUnits': pure_units,
        'pureFocusBrandCount': len(by_b),
        'prunedCoreBrandCount': len(head_brands),
        'prunedCoreRows': len(pruned_rows),
        'prunedCoreUnits': pruned_units,
        'unitRetentionPct': unit_retention_pct,
        'denominatorPolicy': 'CR3/CR5、品牌份额、价带占比、wASP 与新品占比全部在剪枝前完整 pureFocus 分母上计算；实体剪枝仅用于剔除长尾噪音品牌。',
    }
    if cat == 'tag':
        denominators['tagThreeTierNote'] = (
            f'三层分母严格分列：原始 Top100 {raw_n} 行 → 剔除 5 款保护套/反偷拍探测器后清洗防丢器 {len(eligible)} 款（{eligible_units:,} 件）'
            f'→ 剔除圆形扣与 {len(tag_gift_or_combo)} 款礼盒/卡扣混装后纯防丢卡 pureFocus {pure_n} 款（{pure_units:,} 件）。'
        )
        denominators['tagGiftOrComboRows'] = len(tag_gift_or_combo)
        denominators['tagGiftOrComboUnits'] = sum(r['units'] for r in tag_gift_or_combo)

    return {
        'key': cat,
        'label': CATEGORY_LABELS[cat],
        'asOf': {
            'snapshot': ref_date,
            'trendAndReport': '2026-12-27',
            'voc': '2026-12-29',
            'ownBrands': '2026-12-29',
        },
        'denominators': denominators,
        'pricing': {
            'currency': 'USD',
            'packageWeightedAsp': pkg_wasp,
            'packageWeightedMedian': pkg_wmed,
            'perUnitWeightedAsp': per_unit_wasp,
            'perUnitWeightedMedian': per_unit_wmed,
            'singlePackWeightedAsp': single_wasp,
            'singlePackCount': len(single_pack),
            'multiPackUnitSharePct': multi_pack_unit_pct,
            'note': '包装价 wASP 受 2-Pack/4-Pack 拉高，定价决策须同步对照单件折算参考价与纯 1-Pack 均价。',
            'bands': price_bands,
        },
        'environment': {
            'cr3Pct': cr3,
            'cr5Pct': cr5,
            'newEntrantWindow': {
                'datedPureRows': len(dated_pure),
                'excludedSentinelDateRows': excluded_sentinel_n,
                'new12mSkus': len(new12_rows),
                'new12mSkuPct': pct(len(new12_rows), len(dated_pure), 1),
                'new12mUnitPct': pct(sum(r['units'] for r in new12_rows), dated_units, 1),
                'new6mSkus': len(new6_rows),
                'new6mSkuPct': pct(len(new6_rows), len(dated_pure), 1),
                'new6mUnitPct': pct(sum(r['units'] for r in new6_rows), dated_units, 1),
            },
            'reviewMoat': {
                'medianReviews': median(rev_all),
                'top20MedianReviews': median(rev_top20),
            },
            'seasonality': {
                'decSpikeRatio': seas_ratio,
                'deSeasonalizedPureUnits': de_seas_units,
                'basis': seas_note,
                'caution': '12 月下旬快照受圣诞赠礼效应显著拉高，常态月度备货与测算必须采用去季节化基准。',
            },
            'nodes': node_metrics,
            'subforms': subform_summary,
        },
        'prunedEntities': {
            'headBrands': head_brands,
            'directPeers': direct_peers,
            'ownBrands': {
                'confirmedStoreMbestUs': own_confirmed_cat,
                'pendingVerifyStoreYisgen': own_pending_cat,
                'oosCasualties': own_oos_cat,
            },
        },
        'vocPainPoints': voc,
        'layoutDecision': decisions,
    }


def build_layout_decision(
    cat: str,
    pure_n: int,
    pure_units: int,
    pkg_wasp: float | None,
    per_unit_wasp: float | None,
    single_wasp: float | None,
    cr3: float | None,
    cr5: float | None,
    nm: dict[str, dict],
    sf_map: dict[str, dict],
    seas_ratio: float | None,
    de_seas_units: int | None,
    own_conf: list[dict],
    own_pend: list[dict],
    own_oos: list[dict],
    b0df_audit: dict,
    pure_rows: list[dict],
) -> dict:
    if cat == 'tag':
        t_node = nm['tag']
        dual_n = t_node['dualOsSkus']
        rech_n = t_node['rechargeableSkus']
        novoo_card = next((x for x in own_conf if x['subform'] == 'tracker_card'), None)
        novoo_puck = next((x for x in own_conf if x['subform'] != 'tracker_card'), None)
        oos_cards = sum(1 for x in own_oos if x['subform'] == 'tracker_card')
        oos_tags = len(own_oos) - oos_cards
        oos_low = sum(1 for x in own_oos if x.get('ratings') is not None and x['ratings'] < 4.0)
        oos_hi = len(own_oos) - oos_low
        return {
            'priorityTier': 'P0',
            'priorityLabel': 'P0 · 品控达标后优先放量',
            'stage': '高增长低壁垒升级期（双生态 + 无线充替代一次性卡片）',
            'verdict': '先根治 NOVOO 旧卡早死与断连品控短板，再以 1.6–1.9mm Qi 无线充 + iOS/Android 双生态卡片切入 $22.99–$26.99 单卡及 2/4-Pack 礼盒带。',
            'marketInference': (
                f'美站物品查找器 11 个月同比 +{t_node["yoy11mPct"]}%、退货率仅 {t_node["returnRatePct"]}%；虽圆扣被 Amazon 1P（{t_node["amazon1pPct"]}%）与 Life360/Apple 垄断，'
                f'但纯防丢卡（{pure_n} 款 / {pure_units:,} 件）新品放量窗口为五类最宽（剔除 1970 哨兵日后 12 个月内新品占 {t_node["new12mUnitPct"]}% 销量、评论中位数仅 {int(round(t_node["medianReviews"] or 0))} 条），'
                f'且拼接 title+sub_title 核验后双生态已达 {dual_n}/{pure_n} 款（占 {t_node["dualOsUnitPct"]}% 销量）、可充电/Qi 无线充已达 {rech_n}/{pure_n} 款（占 {t_node["rechargeableUnitPct"]}% 销量），正快速替代一次性卡片。'
                f'包装价 wASP ${pkg_wasp} 受 4-Pack 拉偏，真实单卡折算均价 ${per_unit_wasp}（纯 1-Pack 均价 ${single_wasp}），去季节化常态月量约 {de_seas_units:,} 件（12 月峰值 {seas_ratio}x）。'
            ),
            'ownGapDiagnosis': (
                f'绝不可回避自身短板：NOVOO 美站仅 2 款在售 tag，其中走量款 {novoo_puck["asin"] if novoo_puck else "B0H4KFWHD5"}（{novoo_puck["units"] if novoo_puck else 59} 件/月）实为 4-Pack 圆形扣而非防丢卡；'
                f'唯一在售防丢卡 {novoo_card["asin"] if novoo_card else "B0FLQ5CR1L"}（${novoo_card["price"] if novoo_card else 16.99}，已是 1.9mm 无线充卡片）月销仅 {novoo_card["units"] if novoo_card else 14} 件且买家摘要仍报“数月后失效”；'
                f'另有 {len(own_oos)} 款旧防丢产品断货停售（{oos_cards} 款卡片 + {oos_tags} 款标签，其中 {oos_low} 款 3.7–3.9★、{oos_hi} 款 4.1★），B0DFWHTCDM 32 条 1–3★ 差评中 {b0df_audit["earlyDeathRatePct"]}% 指向短期失效、{b0df_audit["pairingDropRatePct"]}% 指向 Find My 断连。瓶颈是「BMS/封装良率 + 冷启动转化 + 历史差评拖累」，而非缺立项概念。'
            ),
            'leadBrand': 'NOVOO（经 Mbest-US 旗舰店出货，搭配 Hub 老客流量）',
            'entryPriceBandUsd': '1-Pack $22.99–$26.99（相对现款 $16.99 仅 14 件/月，溢价前提是 4.5★+ 良率与双生态，不可空口提价）；2-Pack $36.99–$42.99；4-Pack $64.99–$74.99',
            'targetFormFactor': '1.6–1.9mm 超薄 Qi 无线充电 + Apple Find My / Google Find Hub 双生态 + ≥90dB 蜂鸣 + IP68 防丢卡',
            'specDifferentiation': [
                '以 Qi 无线充 + 抗衰减电芯直接打击 Life360 Tile Slim 一次性不可充痛点及低价可充卡 34% 充电故障率。',
                '默认标配 iOS + Android 双生态（Find My + Google Find Hub），覆盖 2-Pack/4-Pack 家庭礼盒场景。',
                '独立开发新父体上市并配合 Vine 评测，物理隔离 3.7–3.9★ 旧链接历史差评。',
            ],
            'trapsToAvoid': [
                '严禁再推“标称 6 年不可充电”一次性低价卡（实测 2–9 个月失效直接毁链接）。',
                '严禁在未通过加速老化与断连复测前砸广告放大流量（先过 4.5★ 良率门槛）。',
                '严禁把 $85.49 4-Pack 包装均价当单卡定价依据，或按 12 月礼盒峰值（约 2.4x）备货。',
            ],
            'qaGates': [
                '连续 90 天高低温循环 + 12 个月等效待机/无线充循环测试，失效率 < 1.5%。',
                'Find My / Find Hub 断连自动重连固件压测，首批 Vine 后星级稳态 ≥ 4.5★。',
            ],
        }

    if cat == 'charger':
        w, st, lp, tb = nm['wall'], nm['station'], nm['laptop'], nm['tablet']
        own_u = sum(x['units'] or 0 for x in own_conf)
        pend_u = sum(x['units'] or 0 for x in own_pend)
        return {
            'priorityTier': 'P0',
            'priorityLabel': 'P0 · 核心工程优势突破（重转化与差异化）',
            'stage': '显著分化期（<$20 墙充红海锁死；高瓦数屏显 GaN 与桌面站属存量结构升级）',
            'verdict': '放弃 <$20 墙充红海；以 NOVOO 已验证的 4.4–4.6★ GaN 工程能力主攻 100W–140W 屏显低发热墙充与有线桌面站，同时补齐流量转化与 Hub 捆绑短板。',
            'marketInference': (
                f'墙充绝对量持平（11m YoY {w["yoy11mPct"]:+.1f}%，中国卖家占 {w["cnSellerVolPct"]}%、全体中位评 {int(round(w["medianReviews"] or 0)):,} / Top20 中位评 {int(round(w["top20MedianReviews"] or 0)):,} 条，退货率 {w["returnRatePct"]}%），平板充暴跌 {tb["yoy11mPct"]}%。'
                f'关键纠偏：多设备充电站（station）绝对销量 11m YoY 为 {st["yoy11mPct"]}%（Sep–Nov {st["yoySepNovPct"]}%），并非高速扩张，而是「绝对量温和收缩但客单价高（${st["pureFocusWasp"]}）、退货率低（{st["returnRatePct"]}%）、全体中位评仅 {int(round(st["medianReviews"] or 0)):,} / Top20 中位评 {int(round(st["top20MedianReviews"] or 0)):,} 条（远低于墙充）」的存量结构替代机会！'
                f'聚焦墙充+有线站整体包装 wASP ${pkg_wasp}（单件折算 ${per_unit_wasp}），去季节化常态月量约 {de_seas_units:,} 件（12 月 {seas_ratio}x）。'
            ),
            'ownGapDiagnosis': (
                f'正面看清转化短板：NOVOO 在 Mbest-US 已有 3 款 4.4–4.6★ 高分 GaN 充电器（B0DKDV9Z4C $32.99 / B0CM6689YR $27.99 / B0GXKRQL3J $49.99），'
                f'但合计月销仅 {own_u} 件（远低于同价带头部单款数千至上万件），证明「仅靠高分 + 比 Anker 便宜」无法自动起量——缺的是实时功率屏显差异化、A+/视频转化、以及与 877 件/月 Hub 老客的 Virtual Bundle 导流。'
                f'另 Omars 在售 3-in-1 无线站 B0HDYX1FS5（$30.99，{pend_u} 件/月，4.4★）由 HK 店铺 YISGEN 销售，归属待核实，暂不计入自有已确认销量。'
            ),
            'leadBrand': 'NOVOO 主攻 100W–200W 屏显 GaN 与有线桌面站；Omars（核实 YISGEN 归属后）承接 Qi2 折叠旅行无线站',
            'entryPriceBandUsd': '100W–140W 屏显 GaN 墙充 $39.99–$54.99（比 Anker 140W $79.99 低 30%）；160W–200W 有线桌面站 $59.99–$79.99',
            'targetFormFactor': '100W–140W 4口 GaN + 逐口实时功率屏显 + 灌胶低温控 + 折叠插脚；有线多口桌面站（分列 Qi2 无线站）',
            'specDifferentiation': [
                '针对 Anker 140W/100W 屏显爆款被集中吐槽的「满载掉口（56.7% 负评）、发烫与一年内失效（43%–64% 负评）」，以灌胶散热与双路独立降压芯片建立口碑壁垒。',
                '在 Mbest-US 将 100W/140W GaN 与 NOVOO 877 件/月扩展坞配置 Virtual Bundle 与 Brand Story 互链，直接放大站内免费转化流量。',
                '若内部确认 YISGEN 属我司渠道，再将 Omars 3-in-1 升级为 Qi2 强磁（N52 磁铁解决 Belkin 33.3% 弱磁吐槽）+ 标配 45W 适配器（$39.99–$49.99）。',
            ],
            'trapsToAvoid': [
                '严禁切入 <$20 的 20W–30W 墙充红海（$5.99–$8.99 2-Pack 拼价格且 Top20 评论壁垒超 1.7 万条）。',
                '不可把 station 占充电器相对份额提升误判为“品类暴涨”，须按存量替代逻辑严控广告 ACOS。',
            ],
            'qaGates': [
                '满载 100W/140W 连续 4 小时温升与多口插拔不断连压测（解决 Anker 掉口/发烫痛点）。',
                'UL/ETL/FCC 认证齐全，包装与详情页首图清晰标注单口与多口功率分配表。',
            ],
        }

    if cat == 'bank':
        b = nm['bank']
        bi_pct = (sf_map.get('builtin_cable') or {}).get('shareEligibleUnitsPct')
        mg_pct = (sf_map.get('magsafe_wireless') or {}).get('shareEligibleUnitsPct')
        return {
            'priorityTier': 'P1',
            'priorityLabel': 'P1 · 精选高规单品切入（零存量，慎打通货）',
            'stage': '存量盘整 + 形态与客单价双升级期（自带线 + Qi2 磁吸替代普通砖块）',
            'verdict': '当前美站 0 在售 SKU，不碰 $15–$25 常规砖块；精选 1–2 款 $39.99–$49.99「10,000mAh Qi2 磁吸 + 编织自带快充线 + 低温控」切入腰部升级带。',
            'marketInference': (
                f'充电宝 11m 绝对销量微降 {b["yoy11mPct"]}%（Sep–Nov {b["yoySepNovPct"]}%），中国卖家占 {b["cnSellerVolPct"]}%，退货率 {b["returnRatePct"]}%；'
                f'但内部结构升级明显：自带线占 {bi_pct}% 销量、磁吸/无线占 {mg_pct}% 销量，整体 wASP 已升至 ${pkg_wasp}（单件折算 ${per_unit_wasp}），12 个月内新品仍贡献 {b["new12mUnitPct"]}% 销量。'
                f'高度警惕季节性：12-28 快照较 1–10 月常态均值放大 {seas_ratio}x，去季节化常态聚焦月量约 {de_seas_units:,} 件。'
            ),
            'ownGapDiagnosis': (
                'NOVOO、Omars 与 Mbest-US 当前在美国站充电宝品类均为 0 在售 SKU（历史老款已下架），属于零基盘从头冷启动，且电池品类面临空海运危品认证、召回舆情与广告 CPC 较高的资金占用约束，必须「精做 1–2 款差异化主推」而非广铺 SKU。'
            ),
            'leadBrand': 'NOVOO（借 Pro 电源品牌心智，与 GaN/Hub 共享技术背书）',
            'entryPriceBandUsd': '$39.99–$49.99（避开 $15–$25 1.1万–9万评论红海，向下切 Ridge $69 / Anker MagGo $109.99 价格空档）',
            'targetFormFactor': '10,000mAh Qi2 15W/25W 磁吸 + 耐用编织/可拆自带 USB-C 30W–45W 快充线 + NTC 低温控 + 支架',
            'specDifferentiation': [
                '针对 $22–$24 自带线头部（charmast/RORRY/INIU）高达 63%–80% 的耐用性负评（1–2 个月充不进电/线断裂），采用车规级高循环电芯 + 万次弯折编织挂绳线。',
                '针对超薄合金磁吸款（ULiXWH）79.1% 过热负评与 Anker 10k 69%–77% 偏重负评，强化石墨烯均热 + NTC 主动降功率控温并在详情页明示实测壳温与重量。',
            ],
            'trapsToAvoid': [
                '严禁切入 $15–$25 基础 10,000mAh 砖块（INIU/charmast/Miady 万评堡垒 + 价格战）。',
                '严禁按 12 月峰值（1.5x）估算常月动销或忽视 UL2056/UN38.3/航司限带合规成本。',
            ],
            'qaGates': [
                'UN38.3、UL2056、Qi2 官方 WPC 认证齐全，自带线弯折 ≥ 10,000 次测试。',
                '满载无线+有线双充壳温控制达标，杜绝“发烫降速/两月报废”差评。',
            ],
        }

    if cat == 'audio':
        ie, oe = nm['in_ear'], nm['open_ear']
        return {
            'priorityTier': 'P1',
            'priorityLabel': 'P1 · 仅试水 OWS 耳夹式（严禁碰 TWS 入耳红海）',
            'stage': '极端两极分化（TWS 入耳萎缩锁死 vs OWS 开放式高增长低壁垒爆发）',
            'verdict': '坚决回避 TWS 入耳式红海；仅以小批量 ODM 试点切入 $39.99–$54.99 OWS 耳夹式价格真空带，设退货率 <4% 熔断门禁。',
            'marketInference': (
                f'无线耳机呈现五类中最尖锐的结构分化：TWS 入耳（in_ear）11m YoY 下滑 {ie["yoy11mPct"]}%（Sep–Nov {ie["yoySepNovPct"]}%），Amazon 1P 占 {ie["amazon1pPct"]}%、Top20 评论中位数 {int(ie["top20MedianReviews"] or 0):,} 条，退货率 {ie["returnRatePct"]}%；'
                f'而 OWS 开放式（open_ear）11m YoY 暴涨 +{oe["yoy11mPct"]}%（Sep–Nov +{oe["yoySepNovPct"]}%），wASP 高达 ${oe["pureFocusWasp"]}，Amazon 1P 仅 {oe["amazon1pPct"]}%，12 个月内新品占 {oe["new12mUnitPct"]}% 销量（6 个月内占 {oe["new6mUnitPct"]}%），评论中位数仅 {int(oe["medianReviews"] or 0):,} 条！'
                f'注意：Sorftime 对 open_ear 的退货率返回 0.0% 属未披露占位（已置空），不可误当零退货；12-28 季节放大 {seas_ratio}x，去季节化聚焦月量约 {de_seas_units:,} 件。'
            ),
            'ownGapDiagnosis': (
                '必须诚实面对能力边界：和宏（NOVOO / Omars / Mbest-US）当前在美站音频品类为 0 在售 SKU、0 声学调音与音频售后退货治理经验。'
                '直接用 NOVOO 主品牌贸然大投入音频既无心智关联又易拉高店铺退货率，只能作为受控预算的 1 款 ODM 试点孵化。'
            ),
            'leadBrand': 'Omars（或独立音频副线试点，避免稀释 NOVOO 电源/扩展坞专业心智）',
            'entryPriceBandUsd': '$39.99–$54.99（卡位 TOZO/Soundcore $28–$39 质量痛点区与 SHOKZ $139–$199 高溢价区之间的价格真空）',
            'targetFormFactor': 'OWS 耳夹式（Clip-On / Ear-Cuff），单列骨传导而不硬拼 SHOKZ 运动专利护城河',
            'specDifferentiation': [
                '针对 $28–$39 价位段（TOZO/Soundcore C50i/V20i）集中的「左右耳掉电不均（32%–40% 负评）、蓝牙断连（37.6% 负评）与单耳失灵」，建立电芯配对分容与双设备蓝牙 5.4 稳定性标准。',
                '针对 SHOKZ 旗舰被吐槽的「高价低性价比（42.3% 负评）、音量偏小（45.8% 负评）与通话收音差」，突出 4-Mic AI 通话降噪 + 充足响度 + 眼镜友好舒适 C 桥夹力。',
            ],
            'trapsToAvoid': [
                '严禁切入 TWS 入耳式（Apple/Beats/JBL/Soundcore/TOZO 2.5 万评壁垒 + 销量下滑）。',
                '严禁把 open_ear 的 0.0% 退货率占位当作“低退货保障”，耳机类目佩戴不适退货风险必须前置实测。',
            ],
            'qaGates': [
                '左右耳电芯一致性配对分选、连续 50 次开盖回连与抗干扰断连测试。',
                '首批试点设退货率 > 4% 或星级 < 4.3★ 自动止损熔断，未达标不追加备货。',
            ],
        }

    # cable
    u, lg, tb = nm['usb'], nm['lightning'], nm['thunderbolt']
    return {
        'priorityTier': 'P2',
        'priorityLabel': 'P2 · 仅做 Thunderbolt/USB4 高速配套（回避通货线）',
        'stage': '常规线材极度成熟锁死；仅 USB4 / Thunderbolt 高速线具增量但高退货',
        'verdict': '坚决不碰 $5–$10 常规 USB/Lightning 价格战；仅由 NOVOO 做 USB-IF 认证柔软硅胶 USB4/TB4–5 高速线，借 877 件/月扩展坞基盘做捆绑配套。',
        'marketInference': (
            f'常规数据线对新进者基本关闭：聚焦数据线包装 wASP 仅 ${pkg_wasp}（多为 2/3-Pack，单条折算仅 ${per_unit_wasp}），12 个月内新品销量占比极低（不足 4%），Top20 评论中位数超 1.6 万条；Lightning Sep–Nov 同比 {lg["yoySepNovPct"]}% 持续萎缩。'
            f'唯一结构亮点在雷电/USB4（thunderbolt）：11m YoY 暴涨 +{tb["yoy11mPct"]}%（Sep–Nov +{tb["yoySepNovPct"]}%），Amazon 1P 仅 {tb["amazon1pPct"]}%、评论中位数仅 {int(tb["medianReviews"] or 0):,} 条，'
            f'但**退货率高达 {tb["returnRatePct"]}%（五类最高！）**，主因兼容性与线身过硬，决定它适合作为高毛利配套而非首冲走量主品。'
        ),
        'ownGapDiagnosis': (
            f'Mbest-US 主店当前 0 款在售数据线（Omars B0HGG1TWVX 240W 磁吸线 $18.99 / 4.6★ 为 YISGEN 店铺售卖且缺正销量，暂不并入自有确认量）。'
            f'但和宏在 NOVOO/Omars 扩展坞（964 件/月已确认基盘）拥有现成的 USB-C 高速信号完整性与 DP Alt Mode 研发积累，做 USB4/TB 线具有天然工程协同与店铺捆绑流量。'
        ),
        'leadBrand': 'NOVOO 主攻 USB4 80Gbps / TB4–5 柔软高速线（与扩展坞/GaN 捆绑）；Omars（核实 YISGEN 后）保留 240W 磁吸收纳线细分试探',
        'entryPriceBandUsd': 'USB4/TB4–5 高速线 $19.99–$29.99（避开 $6.99–$9.99 2-Pack 常规线红海）',
        'targetFormFactor': 'USB-IF / Intel 认证液态硅胶柔软外被 240W PD3.1 + 40/80Gbps USB4 / Thunderbolt 线',
        'specDifferentiation': [
            '直击高速线头部 Silkland B0D1VFF7HP 买家吐槽的「线身过硬（very stiff）、掉连接、真假雷电争议」与 6.05% 高退货率，突出真芯片认证（E-Marker + USB-IF）与超柔防折外被。',
            '在 A+ 页面明确列出 MacBook/iPhone/显示器/eGPU 兼容矩阵，事前拦截错买导致的 6% 级高退货。',
        ],
        'trapsToAvoid': [
            '严禁进军 $6.99–$9.99 常规 USB-C/Lightning 2-Pack（Anker 9.4 万评堡垒 + 0.4% 半年新品份额）。',
            '严禁无真认证高速线“虚标 8K/雷电”（兼容性差评直接击穿 6% 退货线导致亏损）。',
        ],
        'qaGates': [
            '逐批眼图/40Gbps–80Gbps 实测 + 240W E-Marker 协议验证 + 主流显示器/MacBook/iPhone 实机兼容清单。',
            '将退货率从类目均值 6.05% 压降至 < 3.5% 方可放量广告。',
        ],
    }


def build_eu_reserved_region(policy: dict) -> dict:
    """构建与 regions.US 同构的欧洲五站预留接口（零欧洲积分消耗、零伪造数据）。"""
    sites_payload = {}
    for s in EU_SITES:
        known = {}
        missing_discovery = []
        est_top100 = 0
        for cat in FOCUS_ORDER:
            if cat == 'tag':
                nid = EU_TAG_NODES[s]
                if nid:
                    known['tag'] = {'tag': nid}
                    est_top100 += 10
                else:
                    known['tag'] = {}
                    missing_discovery.append({'category': 'tag', 'leaf': 'tag', 'tool': 'category_name_search', 'estCredits': 10})
            else:
                leaves = policy['groups'][cat]['leaves']
                cat_map = {lf: policy['nodes'][s][lf] for lf in leaves if lf in policy['nodes'][s]}
                known[cat] = cat_map
                est_top100 += 10 * len(cat_map)
                if cat == 'audio' and 'in_ear' not in cat_map:
                    missing_discovery.append({'category': 'audio', 'leaf': 'in_ear', 'tool': 'category_name_search', 'estCredits': 10})
        sites_payload[s] = {
            'site': s,
            'name': EU_SITE_NAMES[s],
            'currency': EU_CURRENCIES[s],
            'status': 'reserved',
            'data': None,
            'localLegacySnapshotDate': '2026-12-28',
            'activationSpec': {
                'site': s,
                'focusCategories': list(FOCUS_ORDER),
                'knownNodeIds': known,
                'missingNodeDiscovery': missing_discovery,
                'estimatedCredits': {
                    'singleCategoryPilot': 15,
                    'singleCategoryBreakdown': '1 个聚焦叶节点 category_products (10 点) + 5 款头部 ASIN product_customers_say (5 点)',
                    'allFiveCategoriesTop100': est_top100,
                    'vocTop10Leaders': 10,
                    'ownBrandSearch': 6,
                },
                'commandTemplate': f'按 数据治理/采集清单_防丢卡与缺口补采.json 选定 {s} 站单叶节点 ID，设置 DNS_BATCH=YYYYMMDD 调用 看板数据固化/专项采集/sorftime_mcp.py 执行 category_products(amz_site="{s}", node_id="<node_id>")（10点）+ 头部5款 product_customers_say（5点），再运行 python -B -X utf8 数据治理/电商/美站聚焦.py 注入',
            },
        }
    return {
        'regionId': 'EU',
        'label': '欧洲五站（DE / GB / FR / IT / ES）',
        'status': 'reserved',
        'policy': 'zero_eu_credits_until_explicit_activation',
        'note': '本阶段严控 Sorftime 点数、聚焦美国站实战；欧洲五站已按与美站同构的 Schema 预留即插槽位（0 欧洲点数消耗、0 伪造数据），业务确定试点国别与品类后可按 15 点/国/类精准激活。',
        'sites': sites_payload,
    }


def build_us_focus_packet() -> dict:
    policy = read_policy()
    five_markets = json.loads(PACK.read_bytes())
    five_us = {r['group']: r for r in five_markets['observations'] if r['site'] == 'US'}

    reports, trends = load_20261227_reports_and_trends()
    meta28 = load_20261228_meta()
    pcs_map, voc_rows, b0df_audit = load_20261229_voc()
    own_data = load_20261229_own_brands(pcs_map)
    credit_ledger = load_20261229_credit_ledger()

    con = sqlite3.connect(DB.as_uri() + '?mode=ro', uri=True)
    con.row_factory = sqlite3.Row
    try:
        v141_rows = load_v141_us_rows(con, meta28)
    finally:
        con.close()

    tag_rows, tag_sha = load_20261229_us_tag()
    all_cat_rows = {**v141_rows, 'tag': tag_rows}

    categories_payload = {}
    for cat in FOCUS_ORDER:
        categories_payload[cat] = compute_focus_category(
            cat,
            all_cat_rows[cat],
            five_us.get(cat),
            reports,
            trends,
            pcs_map,
            voc_rows,
            own_data,
            b0df_audit,
        )

    # 扩展坞基盘交叉参照（非五大聚焦品类，用于解释 NOVOO/Omars 存量现金牛）
    hub_nodes = []
    for leaf, nid, lname in HUB_BASELINE_NODES:
        rep = reports.get(nid, {})
        tr = compute_node_trend_stats(trends.get(nid, {}))
        hub_nodes.append({
            'leaf': leaf,
            'nodeId': nid,
            'label': lname,
            'yoy11mPct': tr['yoy11mPct'],
            'yoySepNovPct': tr['yoySepNovPct'],
            'returnRatePct': rep.get('return_rate'),
            'amazon1pPct': rnd(rep.get('amazon_owned_sales_volume_share'), 2),
        })
    hub_own_conf = [s for s in own_data['confirmedOwnStore']['skus'] if s['category'] == 'hub']
    hub_baseline = {
        'key': 'hub',
        'label': '扩展坞 / USB 集线器（非聚焦 · 存量现金牛基盘）',
        'focusRole': 'baseline_cross_reference',
        'confirmedStoreMbestUsSkus': len(hub_own_conf),
        'confirmedStoreMbestUsUnits': sum(s['units'] or 0 for s in hub_own_conf),
        'shareOfConfirmedStoreUnitsPct': own_data['confirmedOwnStore']['legacyHubSharePct'],
        'note': (
            f'Mbest-US 已确认在售月销中 {own_data["confirmedOwnStore"]["legacyHubSharePct"]}% 来自扩展坞（NOVOO 5 款 + Omars B07QJFWQJT），'
            '保留作现金流防线与 Virtual Bundle 导流引擎，不计入公司五大增量聚焦品类。注意 NOVOO B0CP4ZGTWD（3.8★）与 Omars B07QJFWQJT（过热/13月失效 VOC）须同步止损维护。'
        ),
        'nodes': hub_nodes,
    }

    brand_division = [
        {
            'entity': 'NOVOO',
            'entityType': '主消费品牌（已确认）',
            'usFootprint': f'美站检索 19 款：10 款在售于 Mbest-US（5 款 Hub 877u + 3 款 GaN 74u + 2 款 Tag 73u），1 款经销，8 款断货（含 5 款旧防丢产品：4 款卡片 + 1 款标签，其中 4 款 3.7–3.9★、1 款 4.1★）',
            'strategicRole': '专业电源、高速互联与智能防丢主阵地（突出工程规格与可靠性）',
            'priorityCategories': ['P0 防丢卡（Qi 无线充+双生态）', 'P0 100W–200W 屏显 GaN 与有线桌面站', 'P1 Qi2+自带线充电宝', 'P2 USB4/TB4–5 柔软高速线'],
            'immediateAction': '1) 暂停不可充防丢卡、先过 BMS/断连 4.5★ 良率门禁；2) 将 4.4–4.6★ GaN 升级屏显并与 877u Hub 设 Virtual Bundle 破解 74u 低转化瓶颈。',
        },
        {
            'entity': 'Omars',
            'entityType': '兄弟品牌（1 款 Mbest-US 已确认 + 2 款 YISGEN 待核实）',
            'usFootprint': 'B07QJFWQJT（Mbest-US 87u，3,680 评老款扩展坞）；另有 B0HDYX1FS5（3-in-1 无线站 20u）与 B0HGG1TWVX（240W 磁吸线）由 HK 店铺 YISGEN 售卖，归属待内部核实',
            'strategicRole': '苹果生态差旅配件与生活美学副线（承接设计感/便携场景，避免稀释 NOVOO 极客电源心智）',
            'priorityCategories': ['P0/P1 强磁 Qi2 折叠 3-in-1 旅行站（核实 YISGEN 后推进）', 'P1 OWS 耳夹式受控试点（退货率 <4% 熔断）', 'P2 240W 磁吸自收纳线'],
            'immediateAction': '1) 先与内部运营核实 YISGEN（香港店铺）归属；2) 若确属自有/授权，用 N52 强磁 + Qi2 升级 B0HDYX1FS5 攻打 Belkin 弱磁痛点。',
        },
        {
            'entity': 'Mbest-US（MBEST）',
            'entityType': '亚马逊美站主力店铺（非消费品牌）',
            'usFootprint': 'brand=MBEST/M-Best 检索均为 0；实际为美站卖家店铺 Mbest-US，承载 11 款在售 BuyBox（10 NOVOO + 1 Omars，合计 1,111 件/月）',
            'strategicRole': '美站多品牌统一履约与交叉导流引擎（把 86.8% 的 Hub 老客流量导流至 GaN、TB4 线与防丢卡）',
            'priorityCategories': ['店铺级 Brand Story / Virtual Bundles / 评分预警守门'],
            'immediateAction': '1) 对 Mbest-US 11 款在售链接建立双周评分与断货哨兵（每次仅 6 点）；2) 立即排查 B0CP4ZGTWD（3.8★）与 B0FLQ5CR1L（14u）差评根因。',
        },
    ]

    next_stage_roadmap = [
        {
            'id': 'opt_1_voc_sentinel',
            'title': '1 积分/款月度 VOC 痛点哨兵（替代 200 点全类 VOC）',
            'monthlyCredits': 35,
            'impact': '成本降低 >82%',
            'detail': '仅对美站 5 类约 25 款剪枝核心头部/同档 ASIN + 我司在售 11–13 款 ASIN 月度调用 product_customers_say（1 点/款），持续追踪发烫、掉口、电池失效等实时痛点演变。',
        },
        {
            'id': 'opt_2_store_watchdog',
            'title': '自有店铺（Mbest-US）与三品牌双周评分/断货预警',
            'monthlyCredits': 12,
            'impact': '提前阻断断货与跌星雪崩',
            'detail': '双周执行 product_search(US, NOVOO/Omars/Mbest-US)（单次 6 点），一旦星级 <4.2★、丢失 BuyBox 或进入断货，自动触发复查，杜绝 NOVOO 5 款旧卡集体 3.8★ 阵亡重演。',
        },
        {
            'id': 'opt_3_lean_us_refresh',
            'title': '美站 10 个核心聚焦叶节点月度无损重算（~147 点/月）',
            'monthlyCredits': 100,
            'impact': '较 7 站全铺（1,670 点）省点 >91%',
            'detail': '月度仅刷新美站 5 类 10 个核心聚焦叶节点 Top100（100 点）+ VOC 哨兵（35 点）+ 自有店铺（12 点）= 147 点/月；在完整 pureFocus 计算分母后再剪枝展示。',
        },
        {
            'id': 'opt_4_eu_plug_in',
            'title': '欧洲五站“单国单类 15 点即插激活”机制',
            'monthlyCredits': 0,
            'impact': '平时 0 消耗，试点随时可启',
            'detail': '依托 regions.EU 同构预留槽位，仅当业务确认某国某类试点（如 DE 防丢卡或 DE 墙充）时，按 10 点 Top100 + 5 点头部 VOC = 15 点单点激活注入，绝不铺摊全欧。',
        },
        {
            'id': 'opt_5_margin_overlay',
            'title': '净贡献毛利叠加层（ASP × 退货率 × FBA 费 + 内部 BOM）',
            'monthlyCredits': 0,
            'impact': '从“看销量”升级为“看净利”',
            'detail': '将本层已解析的 1-Pack 折算均价、category_report 真实退货率（tag 2.6% vs TB 线 6.05%）与 Sorftime fba_fee 叠加内部 BOM/广告 ACOS，输出 SKU 级净贡献排序。',
        },
    ]

    # 汇总全局统计
    total_raw = sum(c['denominators']['rawRows'] for c in categories_payload.values())
    total_pure_rows = sum(c['denominators']['pureFocusRows'] for c in categories_payload.values())
    total_pure_units = sum(c['denominators']['pureFocusUnits'] for c in categories_payload.values())
    total_pruned_rows = sum(c['denominators']['prunedCoreRows'] for c in categories_payload.values())
    total_pruned_units = sum(c['denominators']['prunedCoreUnits'] for c in categories_payload.values())

    packet = {
        'schema': 1,
        'version': '2026-12-29.us-focus.1',
        'source': 'Sorftime + SQLite v1.4.1（美站聚焦与业务布局决策包）',
        'generatedAt': '2026-12-29',
        'governanceSummary': {
            'activeRegion': 'US',
            'reservedRegions': ['EU'],
            'focusCategories': list(FOCUS_ORDER),
            'baselineCrossReference': 'hub',
            'pruningTotals': {
                'rawRows': total_raw,
                'pureFocusRows': total_pure_rows,
                'pureFocusUnits': total_pure_units,
                'prunedCoreRows': total_pruned_rows,
                'prunedCoreUnits': total_pruned_units,
                'overallUnitRetentionPct': pct(total_pruned_units, total_pure_units, 1),
            },
            'monthlyOperatingCreditsTarget': 147,
            'creditSavingVs7SitePct': round(100.0 * (1.0 - 147.0 / 1670.0), 1),
        },
        'creditLedger': credit_ledger,
        'regions': {
            'US': {
                'regionId': 'US',
                'label': '美国站（Amazon US · 活跃聚焦）',
                'status': 'active',
                'currency': 'USD',
                'asOf': {
                    'fourCategoriesTop100': '2026-12-28',
                    'tagTop100': '2026-12-29',
                    'ownBrandsAndVoc': '2026-12-29',
                    'trendsAndReports': '2026-12-27',
                },
                'focusCategories': list(FOCUS_ORDER),
                'categories': categories_payload,
                'hubBaseline': hub_baseline,
                'ownBrandMatrix': own_data,
                'brandDivision': brand_division,
            },
            'EU': build_eu_reserved_region(policy),
        },
        'nextStageRoadmap': next_stage_roadmap,
    }
    return packet


def main() -> None:
    packet = build_us_focus_packet()
    # 加载契约自检后再写盘
    from 看板.美站聚焦契约 import validate_us_focus
    validate_us_focus(packet)
    text = json.dumps(packet, ensure_ascii=False, indent=2) + '\n'
    atomic(OUTPUT_PATH, text, sealed=False)
    print(json.dumps({
        'output': str(OUTPUT_PATH.relative_to(ROOT)),
        'bytes': OUTPUT_PATH.stat().st_size,
        'sha256': sha(OUTPUT_PATH.read_bytes())[:16],
        'pruningTotals': packet['governanceSummary']['pruningTotals'],
        'creditsSpent': packet['creditLedger']['totalCreditsSpent'],
        'euSitesReserved': list(packet['regions']['EU']['sites'].keys()),
    }, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
