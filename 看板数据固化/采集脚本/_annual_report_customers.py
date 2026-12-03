# -*- coding: utf-8 -*-
"""A股同业年报PDF「前五大客户集中度」通用解析器（覆盖 P80安克 / P251奥海 / P252佳禾 / P253海能 / P254绿联）。
支持：
  1) 多版式正则提取（深交所创业板/主板年报标准字段 + 表格合计行兜底），自动换算元/万元→亿元；
  2) 从本地 看板数据固化/源文件/ 与 看板数据固化/人工投递箱/年报PDF/ 自动匹配公司+年份PDF；
  3) 可选从巨潮资讯网官方公告检索接口（同 P231）自动下载最新正式年报PDF（排除摘要/英文版）。
不伪造任何数值：未命中明确字段或量级异常立即报错。"""
import glob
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
from _comps import COMPANIES

COLS = ['数据日期', '前五大客户占比%', '金额(亿元)', '单位', '数据来源', '备注']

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
    return os.path.join(common.CSV_DIR, f'竞对同业-P{int(pid)}-{short}大客户集中度.csv')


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


def parse_annual_report_pdf(pdf_path):
    """解析单个年报PDF，返回 dict: {year, date, share, amount_yi, method}。"""
    if not os.path.exists(pdf_path):
        raise RuntimeError(f'年报PDF不存在: {pdf_path}')
    import pymupdf
    with pymupdf.open(pdf_path) as doc:
        text = '\n'.join(page.get_text() for page in doc)
    share, amount_yi, method = extract_top5_customers(text)
    # 推断报告年度：优先文件名中的 20xx，其次首页标题
    bn = os.path.basename(pdf_path)
    my = re.search(r'(20\d{2})', bn)
    if not my:
        my = re.search(r'(20\d{2})\s*年年度报告', text[:4000])
    if not my:
        raise RuntimeError(f'无法识别年报年份: {bn}')
    year = int(my.group(1))
    return {
        'year': year,
        'date': f'{year}-12-31',
        'share': share,
        'amount_yi': amount_yi,
        'method': method,
    }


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
        if my and a.get('adjunctUrl'):
            chosen = (int(my.group(1)), title, a['adjunctUrl'])
            break
    if not chosen:
        raise RuntimeError(f'{comp["name"]} 巨潮未检出正式年度报告PDF')

    year, title, adjunct = chosen
    pdf_url = 'https://static.cninfo.com.cn/' + adjunct.lstrip('/')
    dst = os.path.join(target_dir, f'{comp["name"]}{year}年报.pdf')
    if os.path.exists(dst) and os.path.getsize(dst) > 50_000:
        return dst, year, pdf_url
    blob = common.http_bin(pdf_url, referer='https://www.cninfo.com.cn/',
                           timeout=(10, 60), min_bytes=50_000)
    if not blob:
        raise RuntimeError(f'{comp["name"]}{year}年报PDF下载失败: {pdf_url}')
    tmp = dst + '.part'
    with open(tmp, 'wb') as f:
        f.write(blob)
    os.replace(tmp, dst)
    return dst, year, pdf_url


def ingest_pdf_to_csv(pid, pdf_path, dry_run=False):
    """解析单个年报PDF并落库到对应 P80/P251-P254 CSV，返回解析结果 dict。"""
    short = PEER_CUSTOMER_MAP[int(pid)]
    comp = COMPANIES[short]
    res = parse_annual_report_pdf(pdf_path)
    csv_fp = csv_path_for(pid)
    if not dry_run:
        common.save_row(csv_fp, res['date'], {
            '前五大客户占比%': res['share'],
            '金额(亿元)': res['amount_yi'],
            '单位': '%',
            '数据来源': f'{comp["name"]}{res["year"]}年年度报告PDF(前五名客户合计)',
            '备注': f'前五名客户合计销售金额及占年度销售总额比例（{res["method"]}）',
        }, COLS)
    res['pid'] = f'P{int(pid)}'
    res['company'] = comp['name']
    res['csv'] = csv_fp
    return res
