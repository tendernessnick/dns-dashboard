# -*- coding: utf-8 -*-
"""P10 宏观数据-欧元区零售销售：Eurostat官方API sts_trtu_m 全历史回填（2000起）
（G47、VOL_SLS、CA口径；指数I21=2021=100定基，同比PCH_SM；EA21固定成员口径）。"""
import os

import common

PID = '10'
TITLE = '欧元区零售销售'
BACKFILL = 'full_refresh'
CSV_PATH = common.dataset_csv('宏观数据-P10-欧元区零售销售.csv')
COLUMNS = ['数据日期', '零售销售指数', '同比%', '数据来源', '备注']
SINCE = '2000-01'


def run():
    try:
        idx = common.estat_series(
            'sts_trtu_m', {'geo': 'EA21', 'nace_r2': 'G47', 'indic_bt': 'VOL_SLS', 's_adj': 'CA', 'unit': 'I21'},
            since=SINCE)
        yoy = common.estat_series(
            'sts_trtu_m', {'geo': 'EA21', 'nace_r2': 'G47', 'indic_bt': 'VOL_SLS', 's_adj': 'CA', 'unit': 'PCH_SM'},
            since=SINCE)
        if len(idx) < 60 or len(yoy) < len(idx) - 12 or max(yoy) != max(idx):
            raise RuntimeError('零售指数和同比不完整或末期不一致，未写入')
        batch = []
        for period, value in sorted(idx.items()):
            change = yoy.get(period)
            if period >= '2001-01' and change is None:
                raise RuntimeError(f'缺少同比: {period}')
            batch.append({'数据日期': common.parse_date_label(period), '零售销售指数': f'{value:.1f}',
                          '同比%': '' if change is None else f'{change:.1f}',
                          '数据来源': 'Eurostat(sts_trtu_m)',
                          '备注': 'EA21 零售量，日历调整、未季调，2021=100。PCH_SM 同比'})
        n = common.save_batch(CSV_PATH, batch, COLUMNS)
        latest = sorted(idx)[-1]
        msg = (f'历史回填{n}个月（2000起，至{latest}），'
               f'最新指数={idx[latest]:.1f} 同比={yoy.get(latest, "-")}%')
        return '成功', msg
    except Exception as e:  # noqa: BLE001
        return '失败', str(e)


if __name__ == '__main__':
    print(common.run_collector(globals()))