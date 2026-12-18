"""同业年报前五名客户。支持逐公司调度，单独执行时默认读取本地，--fetch-cninfo 核查最新年报。"""
import sys

import common
import _annual_report_customers as arc

PID = 251
TITLE = '同业大客户集中度'
BACKFILL = 'latest'
TARGET_PIDS = (251, 252, 253, 254)


def run(argv=None):
    args = sys.argv[1:] if argv is None else argv
    requested = {int(arg.upper().removeprefix('P')) for arg in args if not arg.startswith('-')}
    pids = [p for p in TARGET_PIDS if not requested or p in requested]
    if not pids:
        return '跳过', '未匹配目标公司'
    results = [(pid, *arc.collect_company(pid, '--fetch-cninfo' in args)) for pid in pids]
    status = '成功' if all(row[1] == '成功' for row in results) else '跳过'
    return status, ' / '.join(f'P{pid} {detail}' for pid, _, detail in results)


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1].upper().removeprefix('P').isdigit():
        PID = int(sys.argv[1].upper().removeprefix('P'))
        if PID not in TARGET_PIDS:
            raise SystemExit('不支持的公司编号')
    print(common.run_collector(globals()))
