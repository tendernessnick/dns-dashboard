# -*- coding: utf-8 -*-
"""P58 产品品类-存储芯片价格：TrendForce现货价页(DRAM/NAND Flash)解析
DDR4 8Gb、DDR4 16Gb、DDR5 16Gb 与 NAND 256Gb/512Gb TLC 的当日Session Average。
固定页可得性：/price/dram/dram_spot 与 /price/flash/flash_spot 即官方公开固定页（无RSS），
2026-10-27验证两页均含全部5个品类条目。"""
import csv
import datetime
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

PID = 58
TITLE = '存储芯片价格'
BACKFILL = 'latest'
CSV = common.dataset_csv('产品品类-P58-存储芯片价格.csv')
COLS = ['数据日期', 'DDR4_8Gb均价USD', 'DDR4_16Gb均价USD', 'DDR5_16Gb均价USD',
        'NAND_256Gb均价USD', 'NAND_512Gb均价USD', '单位', '数据来源', '备注']
DRAM_URL = 'https://www.trendforce.com/price/dram/dram_spot'
NAND_URL = 'https://www.trendforce.com/price/flash/flash_spot'  # 旧路径/price/nand/nand_spot已404

# (CSV列名, 条目行正则, 量级下限, 上限)
ITEMS = [
    ('DDR4_8Gb均价USD', r'>DDR4 8Gb \(1Gx8\) 3200<', 5, 200),
    ('DDR4_16Gb均价USD', r'>DDR4 16Gb \(2Gx8\) 3200<', 10, 300),
    ('DDR5_16Gb均价USD', r'>DDR5 16Gb \(2Gx8\) 4800/5600<', 20, 200),
    ('NAND_256Gb均价USD', r'>256Gb TLC<', 3, 100),
    ('NAND_512Gb均价USD', r'>512Gb TLC<', 3, 150),
]


def _session_avg(html, item_pat):
    """在含item_pat的表格行(至</tr>为止)内取Session Average（percent-cell前最后一个lcd-num-l数值）。"""
    m = re.search(item_pat, html)
    if not m:
        raise RuntimeError(f'未找到条目 {item_pat}')
    end = html.find('</tr>', m.start())
    if end < 0:
        raise RuntimeError(f'条目 {item_pat} 行未闭合')
    seg = html[m.start():end]
    cells = re.findall(r'class="lcd-num-l">([\d.]+)</td>', seg)
    if not cells:
        raise RuntimeError(f'条目 {item_pat} 行内无数值单元格')
    return float(cells[-1])  # 列序: Daily High,Daily Low,Session High,Session Low,Session Average


def parse_quotes(dram_html, nand_html, today):
    """同一页有多张表。每项只使用其所属表上方的报价日期。"""
    as_of = datetime.date.fromisoformat(today)
    groups, dates = {}, {}
    for col, pat, lo, hi in ITEMS:
        group = 'DRAM' if col.startswith('DDR') else 'NAND'
        html = dram_html if group == 'DRAM' else nand_html
        hit = re.search(pat, html)
        if not hit:
            raise ValueError(f'{col} 未找到报价')
        start = html.rfind('<table', 0, hit.start())
        previous = html.rfind('</table>', 0, hit.start())
        if start < 0 or start <= previous:
            raise ValueError(f'{col} 缺少报价表')
        stamps = re.findall(r'Last\s+Update\s+(\d{4}-\d{2}-\d{2})\s+\d{2}:\d{2}\s*\(GMT\+8\)',
                            html[previous + 8 if previous >= 0 else 0:start], re.I)
        if len(stamps) != 1 or datetime.date.fromisoformat(stamps[0]) > as_of:
            raise ValueError(f'{col} 报价日期缺失、冲突或尚未到达')
        day = stamps[0]
        if dates.setdefault(group, day) != day:
            raise ValueError(f'{group} 组内报价日不一致')
        v = _session_avg(html, pat)
        if not lo < v < hi:
            raise ValueError(f'{col} 数值超量级: {v}')
        groups.setdefault(day, {})[col] = v
    return groups


def quote_rows(groups, existing):
    """不同报价日分行。重跑某一组时保留同日其他已知字段。"""
    rows = []
    for day, values in sorted(groups.items()):
        row = dict.fromkeys(COLS, '')
        row.update(existing.get(day, {}))
        row.update(values)
        row.update({'数据日期': day, '单位': '美元', '数据来源': 'TrendForce 现货价 dram_spot/flash_spot',
                    '备注': '按每个现货表的 Last Update（北京时间）记录 Session Average。空栏表示该日无对应报价。'})
        rows.append(row)
    return rows


def run():
    try:
        dram_html = common.http_get(DRAM_URL)
        time.sleep(1)
        nand_html = common.http_get(NAND_URL)
        groups = parse_quotes(dram_html, nand_html, common.TODAY)
        existing = {}
        if os.path.exists(CSV):
            with open(CSV, encoding='utf-8-sig', newline='') as stream:
                existing = {r['数据日期']: r for r in csv.DictReader(stream, strict=True)}
        common.save_batch(CSV, quote_rows(groups, existing), COLS)
        return '成功', '、'.join(f'{day} {len(values)} 项现货报价' for day, values in sorted(groups.items()))
    except Exception as e:  # noqa: BLE001
        return '失败', str(e)


if __name__ == '__main__':
    print(common.run_collector(globals()))
