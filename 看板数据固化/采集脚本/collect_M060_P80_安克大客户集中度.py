"""安克创新年度报告前五名客户销售集中度。"""
import sys

import common
from _annual_report_customers import collect_company

PID = 80
TITLE = '安克大客户集中度'
BACKFILL = 'latest'


def run():
    return collect_company(PID, '--fetch-cninfo' in sys.argv)


if __name__ == '__main__':
    print(common.run_collector(globals()))
