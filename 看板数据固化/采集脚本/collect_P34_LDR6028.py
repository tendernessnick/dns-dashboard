# -*- coding: utf-8 -*-
"""P34 大宗商品-快充协议芯片(多SKU)：立创商城商品页 JSON-LD / __NEXT_DATA__ 解析
LDR6028/CH224K/IP2726/LDR6328 单价(元/颗)与库存。
商品页ID经实测确认在售：LDR6028=3222591, CH224K=1060460, IP2726=3269586, LDR6328=3222592。
v21加固：改用标准 JSON-LD 与 __NEXT_DATA__ 解析（辅以正则兜底），对瞬时200空壳响应礼貌重试
并输出页面<title>/字节数便于定位；_migrate 改用原子落盘。
v22加固（P0第二波）：空壳礼貌重试 1→2 次（间隔5s）；P35 经 import 复用本实现自动生效。"""
import csv
import json
import os
import re
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common

PID = 34
TITLE = '快充协议芯片LDR6028'
BACKFILL = 'latest'
CSV_PATH = os.path.join(common.CSV_DIR, '大宗商品-P34-LDR6028芯片.csv')
# (CSV列名, 立创商品页ID, 型号)
SKUS = [
    ('LDR6028元', 3222591, 'LDR6028'),
    ('CH224K元', 1060460, 'CH224K'),
    ('IP2726元', 3269586, 'IP2726'),
    ('LDR6328元', 3222592, 'LDR6328'),
]
COLUMNS = ['数据日期'] + [c for c, _, _ in SKUS] + ['单位', '数据来源', '备注']
OLD_COLUMNS = ['数据日期', '单价(元)', '库存', '单位', '数据来源', '备注']


def _parse_json_ld(html):
    """从 <script type="application/ld+json"> 提取 Product.offers 价格与库存。"""
    for raw in re.findall(r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', html, re.S | re.I):
        try:
            obj = json.loads(raw.strip())
        except Exception:  # noqa: BLE001
            continue
        nodes = obj.get('@graph', [obj]) if isinstance(obj, dict) else (obj if isinstance(obj, list) else [])
        for node in nodes:
            if not isinstance(node, dict) or node.get('@type') != 'Product':
                continue
            offers = node.get('offers')
            if isinstance(offers, list) and offers:
                offers = offers[0]
            if not isinstance(offers, dict):
                continue
            price = offers.get('price')
            inv = offers.get('inventoryLevel')
            stock = inv.get('value') if isinstance(inv, dict) else inv
            if price is not None:
                return str(price), (str(stock) if stock is not None else None)
    return None, None


def _parse_next_data(html):
    """备用通道：从 Next.js __NEXT_DATA__ 提取商品阶梯最低单价与库存。"""
    m = re.search(r'<script[^>]+id=["\']__NEXT_DATA__["\'][^>]*>(.*?)</script>', html, re.S | re.I)
    if not m:
        return None, None
    try:
        pp = json.loads(m.group(1)).get('props', {}).get('pageProps', {})
    except Exception:  # noqa: BLE001
        return None, None
    price = stock = None
    pinfo = pp.get('price') or pp.get('webData') or {}
    if isinstance(pinfo, dict):
        plist = pinfo.get('productPriceList') or pinfo.get('priceList') or []
        if isinstance(plist, list) and plist:
            first = plist[0]
            if isinstance(first, dict):
                price = first.get('productPrice') or first.get('price')
        stock = pinfo.get('stockNumber') or pinfo.get('validStockNumber')
    if price is None and isinstance(pp.get('webData'), dict):
        wd = pp['webData']
        price = wd.get('productPrice') or wd.get('price')
        stock = stock if stock is not None else wd.get('stockNumber')
    return (str(price) if price is not None else None), (str(stock) if stock is not None else None)


def _parse(html):
    price, stock = _parse_json_ld(html)
    if price is not None:
        return price, stock
    price, stock = _parse_next_data(html)
    if price is not None:
        return price, stock
    m = re.search(r'"offers":\{"@type":"Offer","priceCurrency":"CNY","price":([\d.]+)'
                  r'.*?"inventoryLevel":\{"@type":"QuantitativeValue","value":(\d+)', html)
    if m:
        return m.group(1), m.group(2)
    p = re.search(r'og:product:price"\s*content="([\d.]+)"', html)
    s = re.search(r'"stockNumber":(\d+)', html)
    if p:
        return p.group(1), (s.group(1) if s else None)
    return None, None


def _page_hint(html):
    mt = re.search(r'<title[^>]*>(.*?)</title>', html, re.S | re.I)
    title = re.sub(r'\s+', ' ', mt.group(1)).strip()[:30] if mt else '无title'
    return f'len={len(html)},title={title}'


def _migrate():
    """旧单SKU表头(单价(元)/库存) → 新多SKU表头：历史LDR6028价归入LDR6028元列，库存折入备注。"""
    if not os.path.exists(CSV_PATH):
        return
    with open(CSV_PATH, encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f)
        if reader.fieldnames == COLUMNS:
            return
        if list(reader.fieldnames or []) != OLD_COLUMNS:
            return
        rows = list(reader)
    out = []
    for r in rows:
        note = r.get('备注', '') or ''
        if r.get('库存'):
            note = (note + f'；库存{r["库存"]}').strip('；')
        out.append({'数据日期': r.get('数据日期', ''), 'LDR6028元': r.get('单价(元)', ''),
                    'CH224K元': '', 'IP2726元': '', 'LDR6328元': '',
                    '单位': r.get('单位', ''), '数据来源': r.get('数据来源', ''), '备注': note})
    common.write_csv_atomic(CSV_PATH, COLUMNS, out)


def _fetch_sku_html(item_id, mpn):
    url = f'https://item.szlcsc.com/{item_id}.html'
    html = common.http_get(url, referer='https://www.szlcsc.com/')
    # v22加固：空壳重试 1→2 次（每次间隔5s礼貌退避，仍不做任何反爬绕过，仅应对偶发CDN/空页）
    retries = 0
    while mpn.upper() not in html.upper() and retries < 2:
        retries += 1
        time.sleep(5)
        html = common.http_get(url, referer='https://www.szlcsc.com/')
    return html


def run():
    try:
        _migrate()
        vals, stocks, misses = {}, [], []
        for col, item_id, mpn in SKUS:
            html = _fetch_sku_html(item_id, mpn)
            if mpn.upper() not in html.upper():
                misses.append(f'{mpn}:页面无型号({_page_hint(html)})')
                time.sleep(2)
                continue
            price, stock = _parse(html)
            try:
                pnum = float(price) if price is not None else -1
            except ValueError:
                pnum = -1
            if 0.01 <= pnum <= 1000:
                vals[col] = f'{pnum:g}'
            else:
                misses.append(f'{mpn}:价格未解析或异常({price})')
            if stock is not None:
                stocks.append(f'{mpn}库存{stock}')
            time.sleep(1.5)
        if not vals:
            return '失败', f'全部SKU解析失败: {misses}'
        parts = ['立创现货报价'] + stocks
        if misses:
            parts.append('缺:' + ','.join(misses))
        note = ';'.join(parts)
        common.save_row(CSV_PATH, common.TODAY, {
            **vals, '数据来源': '立创商城 szlcsc.com', '备注': note}, COLUMNS)
        ok = ' '.join(f'{k.rstrip("元")}={v}' for k, v in vals.items())
        detail = f'{common.TODAY} {ok}; {";".join(stocks)}' + (f'; 缺{misses}' if misses else '')
        return '成功', detail
    except Exception as e:  # noqa: BLE001
        return '失败', repr(e)


if __name__ == '__main__':
    print(common.run_collector(globals()))
