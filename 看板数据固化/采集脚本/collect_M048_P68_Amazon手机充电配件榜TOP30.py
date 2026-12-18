# -*- coding: utf-8 -*-
"""P68 产品品类-Amazon手机配件榜单快照：Amazon Best Sellers 节点 2407761011
节点TOP30快照(排名/ASIN/标题/价格USD)，节点异常时保留上次样本。
历史口径说明：2026-10-23批次为通用类目回退数据；2026-10-27起为手机配件节点样本（实际含多种配件）。
2026-12-18 起按手机充电器与电源适配器节点采集前 30 名，美元与类目分别核对。
v18.9：解析/抓取/残留清理收敛至 _amazon_common，本文件仅保留词条常量。"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
import _amazon_common as amz

PID = 68
TITLE = 'Amazon手机充电配件榜单快照'
BACKFILL = 'latest'
CSV = common.dataset_csv('产品品类-P68-Amazon手机充电配件榜TOP30.csv')
COLS = ['数据日期', '排名', 'ASIN', '标题', '价格USD', '图片URL', '数据来源']  # v11加图片列（须先迁移CSV表头）
TOP_N = 30
# 依次尝试：固定原样本节点 2407761011，不使用其他类目兜底。
NODES = [
    ('2407761011', 'Amazon US · USD · 2407761011（手机充电器与电源适配器）'),
]


def run():
    best, src, err = amz.fetch_best(NODES, TOP_N)
    priced = sum(1 for it in best.values() if it['价格USD'] is not None)
    if len(best) < 10 or priced < 5:
        reason = f'Amazon榜单解析不足(条目{len(best)}/有价{priced})或访问失败: {err or "页面无榜单数据"}'
        return '失败', reason
    rows = []
    for rank in sorted(best)[:TOP_N]:
        it = best[rank]
        rows.append({'排名': rank, 'ASIN': it['ASIN'], '标题': it['标题'],
                     '价格USD': '' if it['价格USD'] is None else it['价格USD'],
                     '图片URL': it.get('图片URL', ''), '数据来源': src})
    n = common.save_rank_snapshot(CSV, common.TODAY, rows, COLS)
    top1 = best.get(1, {})
    detail = (f'TOP{n}快照(有价{priced})[{src.split("（")[0]}] '
              f'No.1={top1.get("ASIN", "")} ${top1.get("价格USD", "")}')
    return '成功', detail


if __name__ == '__main__':
    print(common.run_collector(globals()))
