# -*- coding: utf-8 -*-
"""P15 地缘政治动态：CNBC International RSS → 资讯数据/地缘政治.json（仅保留最近7天）"""
import re
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
from _news_common import fetch_rss, parse_items, recent_unique, save_news

PID, TITLE = 15, '地缘政治动态'
FEEDS = [
    ('https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100727362', 'CNBC International'),
    ('https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910', 'CNBC Tech'),
]

# World 与备用 Tech 都是综合栏目。先筛选跨境经贸、外交、冲突与运输安全，
# 避免仅因出现在世界新闻首页就把个股行情、财报、体育或产品消息放入 P15。
_TOPIC = re.compile(
    r'\b(?:geopolitic\w*|tariffs?|sanctions?|embargo(?:es)?|trade (?:wars?|deals?|pacts?|talks?|agreements?)|'
    r'(?:import|export) (?:bans?|controls?|curbs?|restrictions?)|diploma(?:cy|tic)|foreign (?:policy|ministers?)|'
    r'ceasefire|truce|peace talks?|airstrikes?|missile attacks?|invasion|armed conflict|blockade|'
    r'strait of hormuz|red sea|taiwan strait|south china sea|NATO|OPEC)\b', re.I)
_COUNTRY = re.compile(
    r'\b(?:U\.S\.?|(?-i:US)|USA|UK|EU|European Union|China|Chinese|Russia|Russian|Ukraine|Ukrainian|Iran|Iranian|'
    r'Israel|Israeli|India|Indian|Japan|Japanese|Korea|Korean|Taiwan|Taiwanese|Gaza|Middle East)\b', re.I)
_ACTION = re.compile(
    r'\b(?:bans?|banned|banning|fined|fines|restrict\w*|war|strikes?|attacks?|troops?|military|'
    r'invades?|invaded|negotiations?|summit|retaliat\w*|tensions?|arms sales?)\b', re.I)


def is_geopolitics(title):
    return bool(_TOPIC.search(title) or (_COUNTRY.search(title) and _ACTION.search(title)))


def run():
    try:
        items = []
        used = ''
        for url, name in FEEDS:
            try:
                items = recent_unique(it for it in parse_items(fetch_rss(url)) if is_geopolitics(it[1]))
                if items:
                    used = name
                    break
            except Exception:
                continue
        if not items:
            raise RuntimeError('RSS 通道不可用或近 7 天无符合地缘政治主题的资讯，保留原快照')
        n = save_news('地缘政治.json', used, items)
        detail = f'{used} RSS · 近7天保留{n}条'
        return '成功', detail
    except Exception as e:  # noqa: BLE001
        return '失败', str(e)


if __name__ == '__main__':
    print(common.run_collector(globals()))
