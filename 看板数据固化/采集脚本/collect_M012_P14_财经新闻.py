# -*- coding: utf-8 -*-
"""P14 财经新闻：CNBC Economy RSS → 资讯数据/财经新闻.json（仅保留最近7天）"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
from _news_common import fetch_rss, parse_items, recent_unique, save_news

PID, TITLE = 14, '财经新闻'
FEEDS = [
    ('https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', 'CNBC Economy'),
    ('https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114', 'CNBC US Top News'),
]


def run():
    try:
        items = []
        used = ''
        for url, name in FEEDS:
            try:
                items = recent_unique(parse_items(fetch_rss(url)))
                if items:
                    used = name
                    break
            except Exception:
                continue
        if not items:
            raise RuntimeError('全部RSS通道失败')
        n = save_news('财经新闻.json', used, items)
        detail = f'{used} RSS · 近7天保留{n}条'
        return '成功', detail
    except Exception as e:  # noqa: BLE001
        return '失败', str(e)


if __name__ == '__main__':
    print(common.run_collector(globals()))
