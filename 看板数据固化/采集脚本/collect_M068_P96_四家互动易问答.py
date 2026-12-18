# -*- coding: utf-8 -*-
"""P96（原P84b） 竞对同业-互动易问答：巨潮互动易searchResult接口(GET)按公司(orgId_代码)拉最新问答(含公司回复优先)
各写 资讯数据/irm-{公司名}.json（奥海/佳禾/海能/绿联。安克由 P84 独立调用同一校验逻辑）
用法: python collect_M068_P96_四家互动易问答.py [奥海|佳禾|海能|绿联|002993...]"""
import datetime
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
import _news_common
from _comps import COMPANIES

API = 'https://irm.cninfo.com.cn/newircs/search/searchResult'
SOURCE = '互动易 irm.cninfo.com.cn(newircs/search/searchResult)'
PID = 96
TITLE = '互动易问答（同业四家）'
MEMBERS = ['奥海', '佳禾', '海能', '绿联']


def fetch_qa(comp):
    """返回[{pubDate(ms), mainContent, attachedContent, indexId}]，按(有回复, 提问日期)降序。"""
    start = '2015-01-01 00:00:00'
    end = common.TODAY + ' 23:59:59'
    from urllib.parse import urlencode
    qs = urlencode({'stockCodes': f'{comp["org"]}_{comp["code"]}', 'keywords': '',
                    'infoTypes': '1,11', 'startDate': start, 'endDate': end,
                    'pageNum': 1, 'pageSize': 50, 'onlyAttentionCompany': 2})
    d = json.loads(common.http_get(f'{API}?{qs}', referer='https://irm.cninfo.com.cn/ircs/search',
                                   extra_headers={'X-Requested-With': 'XMLHttpRequest'}))
    data = d.get('data') or {}
    rows = data.get('results') or []
    rows.sort(key=lambda x: (1 if x.get('attachedContent') else 0, str(x.get('pubDate') or '')), reverse=True)
    return rows


def clean(s):
    return re.sub(r'\s+', ' ', str(s or '')).strip()


def prepare_snapshot(short):
    comp = COMPANIES[short]
    rows = fetch_qa(comp)
    answered = sum(1 for x in rows if x.get('attachedContent'))
    if not rows:
        raise RuntimeError(f'{short}互动易无问答记录')
    items, seen = [], set()
    for x in rows:
        code = str(x.get('stockCode') or '')
        if code != comp['code']:
            raise ValueError(f'{short} 互动易返回了其他公司的记录')
        ts = x.get('pubDate')
        question_id = str(x.get('indexId') or '').strip()
        q = clean(x.get('mainContent'))
        if not ts or not q or not question_id.isdigit() or question_id in seen:
            continue
        try:
            d = datetime.datetime.fromtimestamp(int(ts) / 1000,
                                                datetime.timezone(datetime.timedelta(hours=8)))
        except (ValueError, TypeError, OverflowError, OSError):
            continue
        if d.date().isoformat() > common.TODAY:
            raise ValueError(f'{short} 问答发布日期晚于当前日期')
        a = clean(x.get('attachedContent'))
        title = f'问：{q}／答：{a}' if a else f'问：{q}'
        seen.add(question_id)
        # 卡片自行截行，详情和溯源保留完整问答，以免关键信息被截断。
        items.append({'date': d.strftime('%m-%d'), 'iso': d.date().isoformat(), 'title': title,
                      'url': f'https://irm.cninfo.com.cn/ircs/question/questionDetail?questionId={question_id}'})
        if a and x.get('attachedPubDate'):
            when = datetime.datetime.fromtimestamp(int(x['attachedPubDate']) / 1000, d.tzinfo)
            if when >= d:
                items[-1]['answer_iso'] = when.date().isoformat()
    if not items:
        raise RuntimeError(f'{short}问答均缺有效日期、问题或原文编号')
    payload = {'updated': datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
               'source': SOURCE.split(' ')[0], 'items': items}
    path = os.path.join(_news_common.NEWS_DIR, f'irm-{comp["name"]}.json')
    # 保存整次查询的有效原文。卡面分页与数据留存分开。
    latest = max(item['iso'] for item in items)
    if os.path.isfile(path):
        with open(path, encoding='utf-8-sig') as f:
            previous = json.load(f).get('items', [])
        if latest < max((item.get('iso') or '' for item in previous), default=''):
            raise ValueError(f'{short} 来源回退，保留之前的问答')
    detail = f'{comp["name"]} 问答{len(rows)}条(含回复{answered}) 存{len(items)}条 最新{latest}'
    return path, payload, detail


def run_one(short):
    path, payload, detail = prepare_snapshot(short)
    common.write_json_atomic(path, payload)
    return '成功', detail


def run(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    members = MEMBERS
    if argv:
        members = [m for m in MEMBERS if m in argv or COMPANIES[m]['code'] in argv]
        if not members:
            raise SystemExit(f'参数未匹配到公司: {argv}')
    snapshots, fails = [], []
    for m in members:
        try:
            snapshots.append(prepare_snapshot(m))
        except Exception as e:  # noqa: BLE001
            fails.append(f'{m} {e}')
        time.sleep(1)
    if fails:
        return '失败', '; '.join(fails)
    # 校验完整批次后再替换，任何公司取数失败都不写入半个批次。
    for path, payload, _ in snapshots:
        common.write_json_atomic(path, payload)
    return '成功', ' / '.join(item[2] for item in snapshots)


if __name__ == '__main__':
    print(common.run_collector(globals()))
