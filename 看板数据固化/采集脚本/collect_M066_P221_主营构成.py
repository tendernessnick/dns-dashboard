# -*- coding: utf-8 -*-
"""P221-P224 竞对同业-主营构成：东财F10经营分析PageAjax的zygcfx，取最新报告期分产品(MAINOP_TYPE=2)各项占比做列
P221奥海 P222佳禾 P223海能 P224绿联；用法: python collect_M066_P221_主营构成.py [P号|代码...]"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
from _comps import COMPANIES, collect_companies

URL = 'https://emweb.securities.eastmoney.com/PC_HSF10/BusinessAnalysis/PageAjax?code=SZ{code}'
SOURCE = '东方财富F10 BusinessAnalysis/PageAjax(zygcfx) 分产品口径'
JOBS = [(221, '奥海'), (222, '佳禾'), (223, '海能'), (224, '绿联')]



PID = 221
TITLE = '竞对主营构成(P221-224)'
BACKFILL = 'full_refresh'
def run_one(pid, short):
    comp = COMPANIES[short]
    csv = common.dataset_csv(f'竞对同业-P{pid}-{short}主营构成.csv')
    d = json.loads(common.http_get(URL.format(code=comp['code']),
                                   referer='https://emweb.securities.eastmoney.com/'))
    items = [x for x in (d.get('zygcfx') or [])
             if str(x.get('MAINOP_TYPE')) == '2' and x.get('MBI_RATIO') is not None]
    if not items:
        raise RuntimeError(f'{short} zygcfx无分产品行(MAINOP_TYPE=2)')
    date = max(str(x['REPORT_DATE'])[:10] for x in items)
    latest = [x for x in items if str(x['REPORT_DATE'])[:10] == date]
    if date > common.TODAY or date[5:] not in {'06-30', '12-31'}:
        raise RuntimeError(f'{short} 主营构成报告期异常')
    for x in latest:
        if str(x.get('SECURITY_CODE') or x.get('SECUCODE') or '').split('.')[0] != comp['code']:
            raise RuntimeError(f'{short} 证券代码不匹配')
    latest.sort(key=lambda x: x.get('MAIN_BUSINESS_INCOME') or 0, reverse=True)
    # 去掉"合计/小计/其他补充"类汇总行
    latest = [x for x in latest
              if not re.search(r'合计|小计|总计', str(x.get('ITEM_NAME', '')))]
    if not (1 <= len(latest) <= 15):
        raise RuntimeError(f'{short} {date} 分产品行数异常: {len(latest)}')
    names = [re.sub(r'\s+', '', str(x.get('ITEM_NAME') or '')) for x in latest]
    if not all(names) or len(set(names)) != len(names):
        raise RuntimeError(f'{short} 科目名为空或重复')
    # v18.8：表头动态扩展——换期产品增删/改名不再触发save_row schema拒写。
    # 新期产品列在前，旧期产品列保留在后（历史行原值不动、新行留空=当期无此项，语义正确）
    prod_new = [f'{n}%' for n in names]
    old_cols = None
    if os.path.exists(csv):
        import csv as _csv   # 注意：run_one里局部变量csv=路径字符串，须用别名取模块
        with open(csv, encoding='utf-8-sig', newline='') as f:
            old_cols = _csv.DictReader(f).fieldnames
    if old_cols:
        prod_old = [c for c in old_cols
                    if c.endswith('%') and c not in prod_new and c != '数据日期']
        cols = ['数据日期'] + prod_new + prod_old + ['单位', '数据来源', '备注']
    else:
        cols = ['数据日期'] + prod_new + ['单位', '数据来源', '备注']
    values = {f'{n}%': round(float(x['MBI_RATIO']) * 100, 2)
              for n, x in zip(names, latest)}
    total = sum(values.values())
    if not 99.8 <= total <= 100.2 or any(not 0 <= v <= 100 for v in values.values()):
        raise RuntimeError(f'{short} 主营构成占比异常，合计{total:.2f}%')
    values['数据来源'] = SOURCE
    values['备注'] = (f'{len(latest)}项业务合计占比{total:.1f}%, '
                     f'按主营收入降排列(占比为占当期营收比重)')
    record = {c: values.get(c, '') for c in cols}
    record.update({'数据日期': date, '单位': '%'})
    common.save_batch(csv, [record], cols, previous_columns=old_cols)
    detail = f'{date} ' + ', '.join(f'{n}{v}%' for n, v in zip(names, values_list(values, names)))
    return '成功', detail


def values_list(values, names):
    return [values[f'{n}%'] for n in names]


def run(argv=None):
    return collect_companies(JOBS, run_one, '主营构成', argv)


if __name__ == '__main__':
    print(run())
