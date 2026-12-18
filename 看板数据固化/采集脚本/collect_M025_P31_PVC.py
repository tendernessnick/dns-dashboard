# -*- coding: utf-8 -*-
"""P31 大宗商品-PVC现货+期货：现货=生意社PVC基准价(vane/detail-107,SG-5)；
期货主力=新浪期货日K(V0)近1年（2026-11-04起主通道；东财114.VM备用），只补空缺不回写历史。"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common
import _plastic_prices

PID = 31
TITLE = 'PVC现货价'
BACKFILL = 'full_refresh'
CSV_PATH = common.dataset_csv('大宗商品-P31-PVC现货价.csv')
COLUMNS = ['数据日期', '数值', '单位', '期货主力元/吨', '数据来源', '备注']
OLD_COLUMNS = ['数据日期', '数值', '单位', '数据来源', '备注']
URL = 'https://www.100ppi.com/vane/detail-107.html'
FUT_SECID = '114.VM'      # 东财备用通道
FUT_SINA = 'V0'           # 新浪主通道符号
FUT_NAME = 'PVC主连'
FUT_NOTE_EM = 'PVC主连收盘(东财回填)'
SPOT_NOTE = 'PVC SG-5现货基准价'
SPOT_RANGE = (1000, 20000)


def _spot(html):
    m = re.search(r'/news/detail-(\d{8})-\d+\.html"[^>]*>\s*\d{1,2}月\d{1,2}日生意社PVC基准价为([\d.]+)元/吨', html)
    if not m:
        return None, None
    ymd, val = m.group(1), m.group(2)
    return f'{ymd[:4]}-{ymd[4:6]}-{ymd[6:]}', val


def _futures_kline():
    """期货主力日K：主=新浪(V0)，备=东财(114.VM)。v18.9通道逻辑收敛至 common.fut_dual_kline。"""
    return common.fut_dual_kline(FUT_SINA, FUT_SECID, 'PVC主连')


def run():
    return _plastic_prices.refresh(globals(), 'pvc')


if __name__ == '__main__':
    print(common.run_collector(globals()))   # v18.8：统一走包装器（计时/日志/超时兜底）
