"""国家统计局工业增加值月报。保留行业行的当月同比和累计同比，1—2 月合并发布不推算单月。"""
import calendar
import os
import re
import sys
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup

import common

PID = 7
TITLE = '电子制造业工业增加值'
BACKFILL = 'latest'
CSV_PATH = common.dataset_csv('宏观数据-P7-电子制造业增加值.csv')
COLUMNS = ['数据日期', '当月同比%', '累计同比%', '单位', '数据来源', '链接', '备注']
ROOT = 'https://www.stats.gov.cn/sj/zxfb/'
INDUSTRY = '计算机、通信和其他电子设备制造业'
MONTHLY = re.compile(r'(20[0-9]{2})年(?:1[—－-])?(1[0-2]|[2-9])月(?:份)?(?:全国)?规模以上工业增加值')


def articles(page):
    """只从官方目录中选择分月工业增加值报告，不从 URL 推测月份。"""
    soup = BeautifulSoup(page, 'html.parser')
    result = {}
    for link in soup.select('a[href]'):
        title = ''.join(link.stripped_strings)
        match = MONTHLY.search(title)
        url = urljoin(ROOT, link['href'])
        parts = urlsplit(url)
        if (match and parts.scheme == 'https' and parts.netloc == 'www.stats.gov.cn'
                and parts.path.startswith('/sj/zxfb/') and parts.path.endswith('.html')):
            result[tuple(map(int, match.groups()))] = url
    return result


def parse_article(html, period, url):
    soup = BeautifulSoup(html, 'html.parser')
    title = MONTHLY.search(soup.title.get_text(strip=True) if soup.title else '')
    if not title or tuple(map(int, title.groups())) != period:
        raise ValueError('工业月报标题与目录报告期不一致')
    year, month = period
    found = set()
    for row in soup.select('tr'):
        cells = [''.join(cell.get_text().split()) for cell in row.find_all('td', recursive=False)]
        if not cells or cells[0] != INDUSTRY:
            continue
        table = row.find_parent('table')
        headers = [''.join(cell.get_text().split()).replace('－', '—').replace('-', '—')
                   for cell in table.find('tr').find_all(['td', 'th'])]
        expected = [f'1—{month}月'] if month == 2 else [f'{month}月', f'1—{month}月']
        if headers[1:] != expected or len(cells) != 1 + len(expected) * 2:
            raise ValueError(f'{period} 分行业表结构变化，需核实当月与累计列 {headers}')
        if any(mark not in ('…', '...', '—') for mark in cells[1::2]):
            raise ValueError('绝对量与同比列位置异常')
        values = [float(v.replace('－', '-')) for v in cells[2::2]]
        found.add((None if month == 2 else values[0], values[-1]))
    if len(found) != 1:
        raise ValueError('行业行缺失或同页数值不一致')
    current, cumulative = found.pop()
    if not all(-100 <= value <= 500 for value in (current, cumulative) if value is not None):
        raise ValueError('同比数值越界')
    return dict(zip(COLUMNS, [f'{year}-{month:02d}-{calendar.monthrange(year, month)[1]}',
                              current, cumulative, '%', '国家统计局', url, INDUSTRY]))


def run():
    # 默认最多回看两个目录页，跨月仍能找到最近一次单月发布。
    history = '--history' in sys.argv
    links = {}
    for i in range(14 if history else 4):
        page_url = ROOT if not i else f'{ROOT}index_{i}.html'
        links.update(articles(common.http_get(page_url, encoding='utf8')))
        if links and not history and any(month != 2 for _, month in links):
            break
    if not links:
        raise RuntimeError('未发现可比单月报告，保留历史')
    ordered = sorted(links, reverse=True)
    months = ordered[:12 if history else (2 if ordered[0][1] == 2 else 1)]
    data = [parse_article(common.http_get(links[month], encoding='utf8'), month, links[month])
            for month in reversed(months)]
    common.save_batch(CSV_PATH, data, COLUMNS)
    return '成功', f'{data[-1]["数据日期"]} 累计同比 {data[-1]["累计同比%"]}% · {len(data)} 期'


if __name__ == '__main__':
    print(common.run_collector(globals()))
