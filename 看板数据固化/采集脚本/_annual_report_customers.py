# -*- coding: utf-8 -*-
"""A股同业年报PDF「前五大客户集中度」通用解析器（覆盖 P80安克 / P251奥海 / P252佳禾 / P253海能 / P254绿联）。
支持：
  1) 多版式正则提取（深交所创业板/主板年报标准字段 + 表格合计行兜底），自动换算元/万元→亿元；
  2) 从本地 看板数据固化/源文件/ 与 看板数据固化/人工投递箱/年报PDF/ 自动匹配公司+年份PDF；
  3) 可选从巨潮资讯网官方公告检索接口（同 P231）自动下载最新正式年报PDF（排除摘要/英文版）。
不伪造任何数值：未命中明确字段或量级异常立即报错。"""
import csv
import datetime as dt
import hashlib
import glob
from pathlib import Path
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)  # 看板数据固化/
SRC_DIR = os.path.join(BASE, '源文件')
DROP_PDF_DIR = os.path.join(BASE, '人工投递箱', '年报PDF')
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import common
from _data_contract import BEIJING
from _comps import COMPANIES

from _ingest_validation import ANNUAL_CORE as OLD_COLS, ANNUAL_COLUMNS as COLS

# P号 -> 公司简称（与 _comps.COMPANIES 对齐）
PEER_CUSTOMER_MAP = {
    80: '安克',
    251: '奥海',
    252: '佳禾',
    253: '海能',
    254: '绿联',
}


def csv_path_for(pid):
    short = PEER_CUSTOMER_MAP[int(pid)]
    return common.dataset_csv(f'竞对同业-P{int(pid)}-{short}大客户集中度.csv')


def extract_top5_customers(text):
    """从年报全文文本中提取 (前五大客户占比%, 金额亿元, 匹配方式说明)。
    兼容深交所标准版式（安克/奥海/佳禾/海能/绿联同属深交所）：
      模式A：前五名客户合计销售金额（元） <金额> + 前五名客户合计销售金额占年度销售总额比例 <占比>%
      模式B：前五名客户合计销售金额（万元） <金额> + 比例 <占比>%
      模式C：前五名客户合计表格行 "合计 <金额> <占比>%"（需上下文出现"前五名客户"）
    """
    norm = re.sub(r'[ \t\u3000]+', ' ', text or '')

    # 模式A/B：标准汇总行（金额单位可为 元 / 万元）
    m_amt = re.search(
        r'前五名客户合计销售金额[（(](万元|元)[）)]\s*([\d,]+\.\d{2})',
        norm,
    )
    m_pct = re.search(
        r'前五名客户合计销售金额占年度销售总额比例\s*([\d.]+)\s*%',
        norm,
    )
    if m_amt and m_pct:
        unit = m_amt.group(1)
        raw_amt = float(m_amt.group(2).replace(',', ''))
        amt_yi = round(raw_amt / (1e4 if unit == '万元' else 1e8), 2)
        share = round(float(m_pct.group(1)), 2)
        if 0.1 <= share <= 100.0 and 0.01 <= amt_yi <= 5000.0:
            return share, amt_yi, f'标准汇总行({unit})'

    # 模式C：前五名客户章节内的 "合计 <金额> <占比>%" 表格行
    for m_sec in re.finditer(r'公司主要销售客户情况|前五名客户', norm):
        win = norm[m_sec.start():m_sec.start() + 3500]
        is_wan = bool(re.search(r'单位[：:]\s*万元|销售额[（(]万元[）)]', win[:600]))
        m_tot = re.search(r'合计\s+([\d,]+\.\d{2})\s+([\d.]+)\s*%', win)
        if m_tot:
            raw_amt = float(m_tot.group(1).replace(',', ''))
            amt_yi = round(raw_amt / (1e4 if is_wan else 1e8), 2)
            share = round(float(m_tot.group(2)), 2)
            if 0.1 <= share <= 100.0 and 0.01 <= amt_yi <= 5000.0:
                return share, amt_yi, '前五名客户表格合计行'

    raise RuntimeError('年报PDF中未定位到「前五名客户合计销售金额/占比」字段，请核对年报版式')


def parse_annual_report_pdf(pdf_path, expected_pid=None):
    """校验年报封面，以原文确定期间。明细可跨页，定位到汇总行开始页。"""
    import pymupdf
    with pymupdf.open(pdf_path) as doc:
        cover = re.sub(r'\s+', '', ''.join(doc[i].get_text() for i in range(min(2, len(doc)))))
        match = re.search(r'(20\d{2})年年度报告', cover)
        if not match or '年度报告摘要' in cover[:250]:
            raise ValueError('未识别正式年度报告封面')
        if expected_pid is not None:
            comp = COMPANIES[PEER_CUSTOMER_MAP[int(expected_pid)]]
            if comp['name'] not in cover:
                raise ValueError('年报发行人不匹配')
        year = int(match.group(1))
        named_year = re.search(r'(20\d{2})年(?:度报告|报)', os.path.basename(pdf_path))
        if named_year and int(named_year[1]) != year:
            raise ValueError('年报文件名年份与原文不一致')
        for i, page in enumerate(doc):
            text = page.get_text()
            if '前五名客户' not in text:
                continue
            # 部分报告在本页给金额、下一页给比例，避免越过供应商分节误取合计值。
            section = text + ('\n' + doc[i + 1].get_text() if i + 1 < len(doc) else '')
            section = re.split(r'公司主要供应商情况|前五名供应商合计', section)[0]
            try:
                share, amount_yi, method = extract_top5_customers(section)
            except RuntimeError:
                continue
            return {'year': year, 'date': f'{year}-12-31', 'page': i + 1, 'share': share,
                    'amount_yi': amount_yi, 'method': method}
    raise RuntimeError('未查到前五名客户销售金额和占比')


def detect_peer_from_filename(filename):
    """根据PDF文件名识别对应的 (pid, short, full_name)，未命中返回 None。"""
    bn = os.path.basename(filename)
    for pid, short in PEER_CUSTOMER_MAP.items():
        comp = COMPANIES[short]
        if short in bn or comp['name'] in bn or comp['code'] in bn:
            return pid, short, comp['name']
    return None


def find_local_pdfs(pid, extra_dirs=None):
    """扫描 源文件/ 与 人工投递箱/年报PDF/ 中匹配该公司的全部年报PDF，按年份升序返回。"""
    short = PEER_CUSTOMER_MAP[int(pid)]
    comp = COMPANIES[short]
    dirs = [SRC_DIR, DROP_PDF_DIR] + list(extra_dirs or [])
    hits = []
    for d in dirs:
        if not os.path.isdir(d):
            continue
        for fp in glob.glob(os.path.join(d, '*.pdf')):
            bn = os.path.basename(fp)
            if any(tok in bn for tok in (short, comp['name'], comp['code'])) and ('年报' in bn or '年度报告' in bn):
                my = re.search(r'(20\d{2})', bn)
                yr = int(my.group(1)) if my else 0
                hits.append((yr, fp))
    hits.sort(key=lambda x: (x[0], x[1]))
    return [fp for _, fp in hits]


def download_latest_annual_report(pid, target_dir=None):
    """通过巨潮资讯网官方公告检索接口查找并下载该公司最新一份正式年度报告PDF。"""
    short = PEER_CUSTOMER_MAP[int(pid)]
    comp = COMPANIES[short]
    target_dir = target_dir or SRC_DIR
    os.makedirs(target_dir, exist_ok=True)
    # 实时解析 orgId（同 P231）
    code, org = comp['code'], comp['org']
    try:
        top = common.http_post(
            'https://www.cninfo.com.cn/new/information/topSearch/query',
            data={'keyWord': comp['name'], 'maxNum': '10'},
            referer='http://www.cninfo.com.cn/new/fulltextSearch',
            as_json=True,
        )
        for x in top or []:
            if isinstance(x, dict) and x.get('zwjc') == comp['name'] and x.get('orgId'):
                code, org = x.get('code') or code, x['orgId']
                break
    except Exception:  # noqa: BLE001
        pass

    data = common.http_post(
        'https://www.cninfo.com.cn/new/hisAnnouncement/query',
        data={
            'pageNum': '1', 'pageSize': '30', 'column': 'szse', 'tabName': 'fulltext',
            'plate': '', 'stock': f'{code},{org}', 'searchkey': '年度报告',
            'secid': '', 'category': 'category_ndbg_szsh;', 'trade': '',
            'seDate': '', 'sortName': '', 'sortType': '', 'isHLtitle': 'false',
        },
        referer='http://www.cninfo.com.cn/new/commonUrl/pageOfSearch?url=disclosure/list/search',
        as_json=True,
    )
    anns = data.get('announcements') or []
    chosen = None
    for a in anns:
        title = re.sub(r'<[^>]+>', '', a.get('announcementTitle') or '')
        if '年度报告' not in title:
            continue
        if any(bad in title for bad in ('摘要', '英文', '更正', '补充', '取消', '修订说明', '问询')):
            continue
        my = re.search(r'(20\d{2})年年度报告', title)
        if (my and a.get('secCode', code) == comp['code']
                and re.fullmatch(r'/?finalpage/\d{4}-\d{2}-\d{2}/\d+\.pdf', a.get('adjunctUrl') or '', re.I)):
            chosen = (int(my.group(1)), title, a['adjunctUrl'])
            break
    if not chosen:
        raise RuntimeError(f'{comp["name"]} 巨潮未检出正式年度报告PDF')

    year, title, adjunct = chosen
    pdf_url = 'https://static.cninfo.com.cn/' + adjunct.lstrip('/')
    dst = os.path.join(target_dir, f'{comp["name"]}{year}年报.pdf')
    blob = common.http_bin(pdf_url, referer='https://www.cninfo.com.cn/',
                           timeout=(10, 60), min_bytes=50_000)
    if not blob:
        raise RuntimeError(f'{comp["name"]}{year}年报PDF下载失败: {pdf_url}')
    tmp = dst + '.part'
    with open(tmp, 'wb') as f:
        f.write(blob)
    try:
        if parse_annual_report_pdf(tmp, pid)['year'] != year:
            raise ValueError('公告年度与年报封面不一致')
        os.replace(tmp, dst)
    finally:
        Path(tmp).unlink(missing_ok=True)
    return dst, year, pdf_url


def ingest_pdf_to_csv(pid, pdf_path, dry_run=False, *, source_url='', collected_at=None):
    """保留每次外部核查的来源、哈希与时间，本地重读不会刷新采集时间。"""
    comp = COMPANIES[PEER_CUSTOMER_MAP[int(pid)]]
    res = parse_annual_report_pdf(pdf_path, pid)
    path = Path(csv_path_for(pid))
    digest = hashlib.sha256(Path(pdf_path).read_bytes()).hexdigest()
    previous, existing = None, {}
    if path.is_file():
        with path.open(encoding='utf-8-sig', newline='') as f:
            reader = csv.DictReader(f)
            previous = reader.fieldnames
            existing = next((row for row in reader if row['数据日期'] == res['date']), {})
    if source_url:
        base = source_url.split('#')[0]
        if not re.fullmatch(r'https://static\.cninfo\.com\.cn/finalpage/\d{4}-\d{2}-\d{2}/\d+\.pdf', base, re.I):
            raise ValueError('无效的巨潮年报原文链接')
        link = f'{base}#page={res["page"]}'
        timestamp = collected_at or dt.datetime.now(BEIJING).isoformat(timespec='seconds')
    else:
        if existing.get('原文SHA256') and existing['原文SHA256'] != digest:
            raise ValueError('本地年报与已核验原文不同，请核对披露版本')
        link, timestamp = existing.get('链接', ''), existing.get('采集时间', '')
    record = dict(zip(COLS, [res['date'], res['share'], res['amount_yi'], '%',
                             f'巨潮资讯 · {comp["name"]}年度报告', f'前五名客户 · {res["method"]}',
                             link, digest, timestamp]))
    if not dry_run:
        common.save_batch(str(path), [record], COLS, previous_columns=previous)
    return dict(res, pid=f'P{int(pid)}', company=comp['name'], csv=str(path))


def collect_company(pid, online):
    if online:
        path, _, url = download_latest_annual_report(pid)
        records = [ingest_pdf_to_csv(pid, path, source_url=url)]
    else:
        records = [ingest_pdf_to_csv(pid, path) for path in find_local_pdfs(pid)]
    if not records:
        return '跳过', '缺少本地年报，使用 --fetch-cninfo 查询巨潮资讯'
    label = '巨潮原文' if online else '本地重解析'
    return '成功', label + ' ' + ' '.join(f'{r["year"]}年 {r["share"]}% 第{r["page"]}页' for r in records)
