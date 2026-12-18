"""安克创新互动易公开问答。按公司精确匹配，保留原文和本次查询样本量。"""
import csv
from pathlib import Path

import common
from collect_M068_P96_四家互动易问答 import prepare_snapshot

PID = 84
TITLE = '安克投资者关系问答'
BACKFILL = 'latest'
CSV = common.dataset_csv('竞对同业-P84-安克投资者关系问答.csv')
COLS = ['数据日期', '问答条数', '最新问答日期', '数据来源', '备注']
SOURCE = '深交所互动易 · 300866 · 问答检索'


def run():
    path, payload, detail = prepare_snapshot('安克')
    items = payload['items']
    if not 0 < len(items) <= 50:
        raise ValueError('问答样本量超出单页上限')
    if Path(CSV).exists():
        with open(CSV, encoding='utf-8-sig', newline='') as stream:
            if any(row['数据来源'] != SOURCE for row in csv.DictReader(stream)):
                raise ValueError('旧关键词检索口径尚未分表，保留原记录')
    row = {'数据日期': common.TODAY, '问答条数': len(items),
           '最新问答日期': max(item['iso'] for item in items), '数据来源': SOURCE,
           '备注': '按证券代码查第一页，最多 50 条，按问题 ID 去重。包含未回复提问，不代表全量或当日新增。'}
    common.save_batch(CSV, [row], COLS)
    common.write_json_atomic(path, payload)
    return '成功', detail


if __name__ == '__main__':
    print(common.run_collector(globals()))
