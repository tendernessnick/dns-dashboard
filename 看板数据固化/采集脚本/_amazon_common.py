# -*- coding: utf-8 -*-
"""Amazon Best Sellers 榜单共用（v18.9收敛，P66线材榜/P68充电类榜）：
排名徽章切块解析(ASIN/标题/价格/图片) + 节点优先级抓取 + 同日残留行清理。
价格只认本商品的明确美元价签，整页同时校验美元币种和节点标题。
（注意 a-offscreen 会把$9.99渲染成"$999"，无小数的一律不采，防虚高）。"""
import os
from html import unescape
import re
import time

import requests

import common

BASE_URL = 'https://www.amazon.com/Best-Sellers-Cell-Phones-Accessories/zgbs/wireless/'
SESSION = requests.Session()
SESSION.headers.update({
    'User-Agent': common.UA,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',  # requests自动解压gzip，勿手工设Accept-Encoding
})
CATEGORY_TITLE = {
    '21209107011': 'Best Cell Phone Cables & Adapters',
    '2407761011': 'Best Cell Phone Chargers & Power Adapters',
}
CURRENCY = re.compile(r'"currencyInfo"\s*:\s*\{\s*"code"\s*:\s*"([A-Z]{3})"')
PRICE_RE = re.compile(r'(?:p13n-sc-price[^>]*>|a-offscreen">)\s*(?:US)?\$\s?([0-9,]+\.\d{2})\s*<')
SPLIT_PRICE = re.compile(
    r'a-price-symbol">\s*(?:US)?\$\s*</span>\s*<span class="a-price-whole">([\d,]+)'
    r'(?:<span class="a-price-decimal">\.?</span>)?</span>\s*<span class="a-price-fraction">(\d{2})</span>')


def validate_market(html, node):
    """价格字段只有配合 USD 页面上下文和对应类目才有效，拒绝本币重定价和泛类目回退。"""
    currencies = set(CURRENCY.findall(html))
    if currencies != {'USD'}:
        raise ValueError('未确认 USD 币种，保留上期快照')
    title = re.search(r'<title[^>]*>(.*?)</title>', html, re.I | re.S)
    expected = CATEGORY_TITLE.get(node)
    if not title or not expected or unescape(title[1]).strip().split(':')[-1].strip() != expected:
        raise ValueError('榜单标题与商品节点不匹配')


def price_usd(block):
    match = PRICE_RE.search(block)
    if match:
        return float(match[1].replace(',', ''))
    split = SPLIT_PRICE.search(block)
    return float(split[1].replace(',', '') + '.' + split[2]) if split else None


BADGE_RE = re.compile(r'zg-bdg-text[^>]*>\s*#\s*(\d+)')
# v18.8：图床双域都收（Amazon切换m.media-amazon.com时旧正则整列静默置空）
IMG_RE = re.compile(r'(?:https://images-na\.ssl-images-amazon\.com'
                    r'|https://m\.media-amazon\.com)/images/I/([A-Za-z0-9%+\-]+)(?:\._([A-Za-z0-9%,\-._]+)_)?\.jpg')


def product_image(block):
    """保留页面实际提供的图片 URL。同一商品图有多档时取适合高分屏的版本。"""
    images = list(IMG_RE.finditer(block))
    if not images:
        return ''

    def priority(match):
        options = match.group(2) or ''
        size = re.search(r'(?:UL|SL|UX|UY|SX|SY)(\d+)', options)
        # 详情图宽 150 CSS 像素。优先选足够 2x 的最小档，否则用已有最大档。
        pixels = int(size.group(1)) if size else (10000 if not options else 0)
        return (pixels < 300, pixels if pixels >= 300 else -pixels)

    candidates = (m for m in images if m.group(1) == images[0].group(1))
    return min(candidates, key=priority).group(0)


def parse_items(html, top_n=30):
    """按排名徽章切块，每块取ASIN/标题/价格/图片；价格为空的商品保留行、价格留空。返回{rank: item}。"""
    out = {}
    badges = list(BADGE_RE.finditer(html))
    for i, m in enumerate(badges):
        rank = int(m.group(1))
        if rank > top_n or rank in out:
            continue
        end = badges[i + 1].start() if i + 1 < len(badges) else m.start() + 8000
        blk = html[m.start():min(end, m.start() + 8000)]
        ma = re.search(r'/dp/([A-Z0-9]{10})', blk)
        mt = re.search(r'alt="([^"]{5,300})"', blk) or re.search(
            r'class="[^"]*a-link-normal[^"]*"[^>]*>\s*([^<]{10,200})<', blk)
        if not (ma and mt):
            continue
        price = price_usd(blk)
        img = product_image(blk)
        out[rank] = {'排名': rank, 'ASIN': ma.group(1),
                     '标题': re.sub(r'\s+', ' ', unescape(mt.group(1))).strip()[:300],
                     '价格USD': price, '图片URL': img}
    return out


def fetch_best(nodes, top_n=30, tries=3):
    """按节点优先级逐节点试tries次，取该节点内"有价样本最多"的一批；
    节点可用(排名完整且有价>=5)即采纳，不再回退下一节点。返回(items, 来源名, 最后错误)。"""
    last_err = '无请求成功'
    for node, name in nodes:
        best, best_priced = {}, -1
        for _ in range(tries):
            try:
                r = SESSION.get(BASE_URL + node, params={'currency': 'USD', 'language': 'en_US'}, timeout=(8, 25))
                if r.status_code != 200:
                    raise RuntimeError(f'HTTP {r.status_code}')
                validate_market(r.text, node)
                items = parse_items(r.text, top_n)
                if set(items) != set(range(1, top_n + 1)):
                    raise ValueError(f'榜单缺失或超出 1 至 {top_n} 名，保留上期快照')
                if len({v['ASIN'] for v in items.values()}) != top_n:
                    raise ValueError('榜单商品重复')
                priced = sum(1 for it in items.values() if it['价格USD'] is not None)
                if priced < 5:
                    raise ValueError('有价样本不足 5 条，保留上期快照')
                if priced > best_priced:
                    best, best_priced = items, priced
                if len(items) >= top_n and priced >= top_n * 2 // 3:
                    return best, name, ''
            except Exception as e:  # noqa: BLE001
                last_err = str(e)
            time.sleep(2)
        if len(best) == top_n and best_priced >= 5:
            return best, name, ''
    return {}, '', last_err


def drop_stale_ranks(csv_path, columns, keep_ranks):
    """同日重跑且榜单解析变短时（反爬降级页常见），清掉当天不在当前排名里的残留行（v18.7起）。"""
    import csv as _csv
    if not os.path.exists(csv_path):
        return
    with open(csv_path, encoding='utf-8-sig', newline='') as f:
        rows = list(_csv.DictReader(f))
    kept = [r for r in rows
            if r.get('数据日期') != common.TODAY
            or int(r.get('排名') or 0) in keep_ranks]
    if len(kept) == len(rows):
        return
    common.write_csv_atomic(csv_path, columns, kept)
