# -*- coding: utf-8 -*-
"""P32 大宗商品-PP拉丝现货+期货：现货=生意社PP(拉丝)基准价(vane/detail-718，品种均价)；
期货主力=新浪期货日K(PP0)近1年（2026-11-04起主通道；东财114.ppM备用），只补空缺不回写历史。"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common
import _plastic_prices

PID = 32
TITLE = 'PP拉丝价'
BACKFILL = 'full_refresh'
CSV_PATH = common.dataset_csv('大宗商品-P32-PP拉丝价.csv')
COLUMNS = ['数据日期', '数值', '单位', '期货主力元/吨', '数据来源', '备注']
OLD_COLUMNS = ['数据日期', '数值', '单位', '数据来源', '备注']
URL = 'https://www.100ppi.com/vane/detail-718.html'
FUT_SECID = '114.ppM'     # 东财备用通道
FUT_SINA = 'PP0'          # 新浪主通道符号
FUT_NAME = '聚丙烯主连'
FUT_NOTE_EM = '聚丙烯主连收盘(东财回填)'
SPOT_NOTE = 'PP 拉丝级品种基准价'
SPOT_RANGE = (5000, 30000)


def _spot(html):
    m = re.search(r'/news/detail-(\d{8})-\d+\.html"[^>]*>\s*\d{1,2}月\d{1,2}日生意社PP\(拉丝\)基准价为([\d.]+)元/吨', html)
    if not m:
        return None, None
    ymd, val = m.group(1), m.group(2)
    return f'{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}', val


def _futures_kline():
    """期货主力日K：主=新浪(PP0)，备=东财(114.ppM)。v18.9通道逻辑收敛至 common.fut_dual_kline。"""
    return common.fut_dual_kline(FUT_SINA, FUT_SECID, '聚丙烯主连')


def run():
    return _plastic_prices.refresh(globals(), 'pp')


if __name__ == '__main__':
    print(common.run_collector(globals()))   # v18.8：统一走包装器（计时/日志/超时兜底）
