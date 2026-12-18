# -*- coding: utf-8 -*-
"""竞对同业公司参数表（P201-P234系列共用）。
orgId 为巨潮 topSearch/query 实测值（2026-10-27），仅作兜底，采集器运行时会实时解析。"""
import sys
import time

COMPANIES = {
    '奥海': dict(name='奥海科技', code='002993', org='9900038941'),
    '佳禾': dict(name='佳禾智能', code='300793', org='9900037230'),
    '海能': dict(name='海能实业', code='300787', org='9900030659'),
    '绿联': dict(name='绿联科技', code='301606', org='9900055793'),
    '安克': dict(name='安克创新', code='300866', org='gfbj0839473'),
}


def select(jobs, argv=None):
    """jobs: [(pid:int, 短名:str)]。命令行参数为空→全部；
    否则按P号(201/202…)或股票代码(002993…)过滤，支持带不带P前缀。"""
    argv = [a for a in (argv or sys.argv[1:]) if a]
    if not argv:
        return jobs
    toks = {a.upper().lstrip('P') for a in argv}
    out = [(pid, short) for pid, short in jobs
           if str(pid) in toks or COMPANIES[short]['code'] in argv]
    if not out:
        raise SystemExit(f'参数未匹配到任何P号/代码: {argv}')
    return out


def collect_companies(jobs, run_one, label, argv=None):
    """每家单独计时/核验/记日志。即使另一家失败，也保留本公司的成功证据。"""
    import common
    results = []
    for index, (pid, short) in enumerate(select(jobs, argv)):
        if index:
            time.sleep(1)
        status, detail, _ = common.run_collector({
            'PID': pid, 'TITLE': short + '·' + label, 'BACKFILL': 'full_refresh',
            'run': lambda p=pid, s=short: run_one(p, s),
        })
        results.append((status, f'P{pid} {detail}'))
    if len(results) == 1:
        return results[0]
    return ('失败' if any(s != '成功' for s, _ in results) else '成功',
            '；'.join(d for _, d in results))
