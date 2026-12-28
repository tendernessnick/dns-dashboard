"""只读预检一批猎聘 CSV。不访问网站、不写看板、不向其他平台补数。"""
from __future__ import annotations

import argparse
import csv
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
import re
from urllib.parse import urlsplit

TEMPLATE = Path(__file__).resolve().parents[1] / 'schemas/猎聘岗位采集模板.csv'
FIELDS = '平台 采集日期 公司简称 实际招聘主体 平台职位ID 职位标题 城市 区县 平台岗位类型 薪资原文 计薪单位 起薪元 顶薪元 明确薪数 经验 学历 是否实习 平台发布日期 岗位职责摘编 任职要求摘编 薪酬结构原文 来源链接'.split()
PRIVATE = re.compile(r'招聘者|先生|女士|微信号|联系(?:人|方式|电话)|(?<!\d)1[3-9]\d{9}(?!\d)|[\w.+-]+@[\w.-]+\.[a-z]+|api[_-]?key|bearer\s+|cookie[=:]', re.I)
SOURCES = re.compile(r'BOSS\s*直聘|智联招聘|zhipin\.com|zhaopin\.com', re.I)


def parse_day(s):
    d = date.fromisoformat(s)
    if d.isoformat() != s:
        raise ValueError('日期应写作 YYYY-MM-DD')
    return d


def check_file(path):
    """保留月薪、年薪、时薪等原始单位，绝不做月薪折算。"""
    counts, keys, urls, days, dates = Counter(), set(), set(), set(), 0
    today = datetime.now(timezone(timedelta(hours=8))).date()
    with Path(path).open(encoding='utf-8-sig', newline='') as fp:
        csv_file = csv.DictReader(fp)
        if csv_file.fieldnames != FIELDS:
            raise ValueError('列名或顺序与猎聘模板不符，请勿导入其他平台的表格')
        for index, raw in enumerate(csv_file, 2):
            def ensure(ok, msg):
                if not ok:
                    raise ValueError(f'第 {index} 行，{msg}')
            ensure(None not in raw and None not in raw.values(), '字段数量错误')
            r = {k: v.strip() for k, v in raw.items()}
            ensure(r['平台'] == '猎聘' and not any(SOURCES.search(v) for v in r.values()), '含其他招聘平台来源')
            ensure(all(r[k] for k in ('公司简称', '实际招聘主体', '职位标题', '城市', '薪资原文')), '缺少公司、主体、标题、城市或薪资原文')
            ensure(r['是否实习'] in ('是', '否', '待核'), '是否实习须填是、否或待核')
            ensure(r['是否实习'] != '否' or not re.search(r'实\s*习|\bintern(?:ship)?\b', r['职位标题'], re.I), '实习标记与标题矛盾')
            ensure(not any(PRIVATE.search(v) or re.match(r'^[=+@＝＋＠]', v) for k, v in r.items() if k not in ('来源链接', '平台职位ID')), '可能含私人信息或公式')
            try:
                observed = parse_day(r['采集日期'])
                posted = parse_day(r['平台发布日期']) if r['平台发布日期'] else None
            except ValueError:
                raise ValueError(f'第 {index} 行，日期需要 YYYY-MM-DD，未取得的发布日期留空') from None
            ensure(observed <= today and (not posted or posted <= observed), '观测日或发布日期超出范围')
            days.add(observed)
            ensure(len(days) == 1, '不同采集日请拆成两个文件')
            dates += bool(posted)
            job_id, link = r['平台职位ID'], r['来源链接']
            ensure(job_id or link, '至少提供职位 ID 或职位原始链接')
            if job_id:
                ensure(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,99}', job_id) and job_id not in keys, '职位 ID 异常或重复')
                keys.add(job_id)
            if link:
                u = urlsplit(link)
                ensure(u.scheme == 'https' and re.fullmatch(r'(?:[a-z0-9-]+\.)*liepin\.com', u.netloc, re.I)
                       and u.path not in ('', '/') and not u.query and not u.fragment and u.path not in urls,
                       '须填唯一猎聘详情链接，去掉追踪参数和片段')
                urls.add(u.path)
            ensure(r['计薪单位'] in ('月','年','日','时','面议','未显示'), '计薪单位须为月、年、日、时、面议或未显示')
            low, high, months = r['起薪元'], r['顶薪元'], r['明确薪数']
            if low or high:
                ensure(r['计薪单位'] in ('月','年','日','时'), '未知待遇不得填写金额')
                try:
                    a, b = Decimal(low), Decimal(high)
                    valid = a.is_finite() and b.is_finite() and 0 < a <= b
                except InvalidOperation:
                    valid = False
                ensure(valid, '请成对填写有效的起薪元与顶薪元，金额不得倒置')
            if months:
                ensure(r['计薪单位'] == '月' and re.fullmatch(r'[1-9]\d?', months)
                       and re.search(r'(?<!\d)' + months + r'\s*薪', r['薪资原文'] + ' ' + r['薪酬结构原文']), '薪数须有月薪原文明确依据')
            counts[r['是否实习']] += 1
    if not days:
        raise ValueError('模板没有数据，猎聘仍未接入')
    return dict(day=next(iter(days)).isoformat(), rows=sum(counts.values()), non_intern=counts['否'],
                interns=counts['是'], held=counts['待核'], posted=dates)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('file', type=Path, help='本机单日猎聘 CSV')
    args = ap.parse_args()
    try:
        report = check_file(args.file)
    except (OSError, UnicodeError, ValueError, csv.Error) as exc:
        ap.error(str(exc))
    print('猎聘文件通过格式预检，未发布、未入库。', report)
