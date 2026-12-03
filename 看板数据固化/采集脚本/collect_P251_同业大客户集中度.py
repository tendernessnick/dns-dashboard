# -*- coding: utf-8 -*-
"""P251-P254 同业大客户集中度（奥海/佳禾/海能/绿联）：复用 _annual_report_customers 通用PDF解析器。
默认只扫描本地 看板数据固化/源文件/ 与 人工投递箱/年报PDF/（离线安全、零外网压力）；
加 --fetch-cninfo 参数时，可从巨潮资讯网官方披露接口按需拉取缺失的正式年报PDF并解析入库。
用法：
  python collect_P251_同业大客户集中度.py                  # 解析本地已有年报PDF
  python collect_P251_同业大客户集中度.py --fetch-cninfo   # 自动从巨潮下载缺失年报PDF并解析
  python collect_P251_同业大客户集中度.py 251 254          # 指定P号
"""
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
if HERE not in sys.path:
    sys.path.insert(0, HERE)

import common
import _annual_report_customers as arc

PID = 251
TITLE = '同业大客户集中度(P251-P254)'
BACKFILL = 'latest'
TARGET_PIDS = (251, 252, 253, 254)


def run(argv=None):
    args = list(sys.argv[1:] if argv is None else argv)
    fetch_cninfo = '--fetch-cninfo' in args
    wanted = [int(a.upper().lstrip('P')) for a in args if not a.startswith('-') and a.upper().lstrip('P').isdigit()]
    pids = [p for p in TARGET_PIDS if not wanted or p in wanted]
    if not pids:
        return '跳过', f'未匹配目标P号: {wanted}'

    ok_msgs, missing, errs = [], [], []
    for pid in pids:
        pdfs = arc.find_local_pdfs(pid)
        if not pdfs and fetch_cninfo:
            try:
                fp, _, _ = arc.download_latest_annual_report(pid)
                pdfs = [fp]
                time.sleep(1.5)
            except Exception as e:  # noqa: BLE001
                errs.append(f'P{pid}下载失败:{str(e)[:60]}')
                continue
        if not pdfs:
            missing.append(f'P{pid}({arc.PEER_CUSTOMER_MAP[pid]})')
            continue
        for fp in pdfs:
            try:
                r = arc.ingest_pdf_to_csv(pid, fp)
                ok_msgs.append(f'P{pid}:{r["year"]}={r["share"]}%/{r["amount_yi"]}亿')
            except Exception as e:  # noqa: BLE001
                errs.append(f'P{pid}({os.path.basename(fp)}):{str(e)[:60]}')

    if not ok_msgs and not errs:
        return '跳过', f'本地尚无待解析年报PDF（缺: {",".join(missing)}；可放入 人工投递箱/年报PDF/ 或加 --fetch-cninfo 拉取）'
    if errs and not ok_msgs:
        return '失败', '; '.join(errs)
    detail = ' '.join(ok_msgs)
    if missing:
        detail += f' | 缺PDF:{",".join(missing)}'
    if errs:
        detail += f' | 异常:{";".join(errs)}'
    return '成功', detail


if __name__ == '__main__':
    print(common.run_collector(globals()))
