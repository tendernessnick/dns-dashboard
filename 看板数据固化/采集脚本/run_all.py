# -*- coding: utf-8 -*-
"""批量运行采集器（v21 分域并发 + 频率感知 + 瞬时重跑 + 原子落盘 + 遥测）：
用法：
  python run_all.py                        # 兼容旧用法：全量跑（默认4路分域并发 + 1轮瞬时失败补跑）
  python run_all.py P01 P26                # 指定词条跑（强制执行，不跳过）
  python run_all.py --mode due             # 频率感知调度（仅跑到期/日频/上次失败词条，月/季/年新鲜自动跳过）
  python run_all.py --mode due --dry-run   # 仅打印本次执行/跳过计划与分域桶，不联网不改状态
  python run_all.py --workers 1 --retry 0  # 纯串行、不重跑（排障模式）
  python run_all.py --mode daily|weekly|monthly

核心保障：
  1) 子进程硬超时：每个采集器独立 Python 进程，超时直接 proc.kill() 杜绝僵尸线程挂死；
  2) 多域互斥锁：同一站点/限流族（如 EM_HEAVY 8s、szlcsc 5s、amazon 4s、nbs 3s、100ppi 2.5s）
     严格串行+冷却，不同站点并行跑，不增加任何单站压力；
  3) 状态/日志原子化：_采集状态.json、核验状态.json 全部原子落盘，run_summary.jsonl 留存运行遥测。
每个采集器须暴露 run() -> (状态, 详情)，状态 ∈ 成功/失败/跳过/静默"""
import ast
import calendar
import concurrent.futures
import csv
import datetime
import glob
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = os.path.dirname(HERE)  # 看板数据固化/
sys.path.insert(0, HERE)

import common
from _module_catalog import COLLECTOR_RE, catalog
from _data_contract import FROZEN_PIDS
PROJECT_ROOT = Path(BASE).parent.resolve()
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))
import _pipeline_runtime as runtime
SCRIPT_EVIDENCE = {}
# 这些脚本显式支持单公司参数。每个词条有自己的返回值、重试和成功采集时间。
COMPANY_SCRIPTS = {'201', '211', '221', '231', '251'}

# 东财push2行情族（来源归一期P-C4）：单IP渐进式限流，组内采集器间保持≥8s间隔
EM_HEAVY = {'22', '23', '27', '30', '31', '32', '39', '40', '52'}

# 每P号子进程超时秒数（v18.8；未列出的用默认）
TIMEOUTS = {'93': 620, '95': 300, '69': 300, '4': 420}
DEFAULT_TIMEOUT = 180

# 分域互斥桶冷却秒数（同桶同时最多运行1个子进程，结束后冷却对应秒数）
BUCKET_COOLDOWN = {
    'eastmoney_heavy': 8.0,
    'szlcsc': 5.0,
    'amazon': 4.0,
    'nbs': 3.0,
    '100ppi': 2.5,
    'idc': 2.5,
    'counterpoint': 2.5,
    'eastmoney_dc': 2.0,
    'fred': 2.0,
    'eurostat': 2.0,
    'cninfo': 2.0,
    'chongdiantou': 2.0,
    'ithome': 2.0,
    'sina': 1.5,
    'cnbc': 1.5,
    'local': 0.0,
}

# 显式多域归属（按去前导零的pid键，如 '31'、'90b'；未列出按脚本文本自动探测或独立桶）
PID_BUCKETS = {
    '1': ('fred', 'eastmoney_dc'),
    '4': ('fred',),
    '5': ('nbs', 'eastmoney_dc'),
    '6': ('nbs', 'eastmoney_dc'),
    '8': ('eurostat',),
    '10': ('eurostat',),
    '11': ('eastmoney_dc',),
    '12': ('eurostat',),
    '13': ('eurostat',),
    '14': ('cnbc',),
    '15': ('cnbc',),
    '16': ('eurostat',),
    '22': ('eastmoney_heavy', 'sina'),
    '23': ('eastmoney_heavy', 'sina'),
    '24': ('sina',),
    '25': ('sina',),
    '26': ('sina', 'eastmoney_dc'),
    '27': ('eastmoney_heavy', 'sina'),
    '28': ('100ppi',),
    '30': ('eastmoney_heavy', 'sina'),
    '31': ('eastmoney_heavy', '100ppi', 'sina'),
    '32': ('eastmoney_heavy', '100ppi', 'sina'),
    '33': ('100ppi',),
    '34': ('szlcsc',),
    '35': ('szlcsc',),
    '36': ('sina', 'eastmoney_dc'),
    '39': ('eastmoney_heavy', '100ppi', 'sina'),
    '40': ('eastmoney_heavy', '100ppi', 'sina'),
    '41': ('ithome',),
    '42': ('ithome',),
    '43': ('counterpoint',),
    '44': ('idc',),
    '45': ('counterpoint',),
    '46': ('idc',),
    '47': ('idc',),
    '48': ('idc',),
    '49': ('counterpoint',),
    '52': ('eastmoney_heavy', 'sina'),
    '59': ('chongdiantou',),
    '60': ('chongdiantou',),
    '61': ('chongdiantou',),
    '66': ('amazon',),
    '68': ('amazon',),
    '69': ('fred',),
    '71': ('nbs',),
    '72': ('local',),
    '79': ('eastmoney_dc',),
    '80': ('cninfo',),
    '82': ('eastmoney_dc',),
    '84': ('cninfo',),
    '90': ('chongdiantou',),
    '90b': ('chongdiantou',),
    '92': ('amazon',),
    '96': ('cninfo',),
    '201': ('eastmoney_dc',),
    '211': ('eastmoney_dc',),
    '221': ('eastmoney_dc',),
    '231': ('cninfo',),
    '251': ('cninfo',),
}

# 历史长跑任务优先排程（LPT策略，缩短并发尾部拖延）
SLOW_PRIORITY = {'93': 100, '95': 95, '4': 90, '6': 88, '69': 86, '31': 84,
                 '1': 82, '33': 80, '5': 78, '91': 76, '22': 74, '52': 72,
                 '32': 70, '39': 68, '40': 66, '27': 64, '30': 62, '23': 60}

# 瞬时网络/限流故障判定（可自动补跑1轮）与确定性故障排除词
_TRANSIENT_HINTS = (
    '超时', 'Timeout', 'timed out', 'Connection', 'RemoteDisconnected',
    'Reset by peer', 'BrokenPipe', 'HTTP 502', 'HTTP 503', 'HTTP 504',
    'HTTP 429', 'GET失败', 'POST失败', 'SSLError', 'ProxyError',
    '双通道均失败', 'ReadTimeout', 'ConnectTimeout', '抓取失败',
)
_DETERMINISTIC_HINTS = (
    '数值核验拒绝', '表头不一致', '无表头', '年报PDF不存在', '解析失败',
    '页面无型号', 'SyntaxError', 'NameError', 'ImportError', 'ModuleNotFoundError',
    '未找到', '版式变更', '量级异常',
)

# v20资讯治理A2：内容feed按"最新条目日期"判新鲜（item模式），API快照feed按"采集时间"判（collect模式）
NEWS_COLLECT_MODE = {'P84', 'P93', 'P94', 'P96'}
NEWS_FRESH_LIM = {'每日': 3}

SUMMARY_JSONL = os.path.join(BASE, 'run_summary.jsonl')


def norm_pid_num(pid_raw):
    """把 '01' / 'P01' / '90b' / 'P90B' 规范为去前导零的小写键，如 '1'、'90b'。"""
    s = str(pid_raw).strip()
    if s.upper().startswith('P'):
        s = s[1:]
    m = re.match(r'^(\d+)([a-zA-Z]?)$', s)
    if not m:
        return s.lower()
    return str(int(m.group(1))) + m.group(2).lower()


def get_buckets(pid_key):
    """返回该采集器需要独占的域桶元组（默认以单脚本独享桶，不影响并发）。"""
    return PID_BUCKETS.get(pid_key, (f'solo_{pid_key}',))


def is_transient_failure(detail):
    """判断是否属于网络超时/抖动等瞬时故障（适合批次尾补跑1轮）。"""
    text = str(detail or '')
    if any(k in text for k in _DETERMINISTIC_HINTS):
        return False
    return any(k in text for k in _TRANSIENT_HINTS)


def _prev_month_end(today):
    first = today.replace(day=1)
    return (first - datetime.timedelta(days=1)).isoformat()


def _prev_quarter_end(today):
    q_first_month = ((today.month - 1) // 3) * 3 + 1
    first = datetime.date(today.year, q_first_month, 1)
    return (first - datetime.timedelta(days=1)).isoformat()


def load_registry_meta(base_dir=None):
    """读取 词条注册表.csv → {norm_pid: row_dict}。"""
    base_dir = base_dir or BASE
    fp = os.path.join(base_dir, '词条注册表.csv')
    out = {}
    if not os.path.exists(fp):
        return out
    try:
        with open(fp, encoding='utf-8-sig', newline='') as f:
            for r in csv.DictReader(f):
                pid = (r.get('P号') or '').strip()
                if pid:
                    out[norm_pid_num(pid)] = r
    except OSError:
        pass
    return out


def latest_data_date(pid_key, reg_row=None, base_dir=None):
    """查询该词条本地最新观测日期（YYYY-MM-DD），支持 CSV数据 与 资讯数据。"""
    base_dir = base_dir or BASE
    csv_dir = os.path.join(base_dir, 'CSV数据')
    news_dir = os.path.join(base_dir, '资讯数据')
    # 1) 优先查 CSV
    num_only = re.match(r'^(\d+)$', pid_key)
    candidates = []
    if num_only and os.path.isdir(csv_dir):
        n = int(num_only.group(1))
        for pat in (f'*-P{n}-*.csv', f'*-P{n:02d}-*.csv'):
            candidates.extend(glob.glob(os.path.join(csv_dir, pat)))
    latest = ''
    today_iso = datetime.date.today().isoformat()
    for fp in sorted(set(candidates)):
        try:
            with open(fp, encoding='utf-8-sig', newline='') as f:
                for r in csv.DictReader(f):
                    d = (r.get('数据日期') or '').strip()[:10]
                    if re.match(r'^\d{4}-\d{2}-\d{2}$', d) and d <= today_iso and d > latest:
                        latest = d
        except OSError:
            pass
    if latest:
        return latest
    # 2) 回退查资讯文件 updated / items iso
    if reg_row:
        files = [x.strip() for x in (reg_row.get('资讯文件') or '').split(';') if x.strip()]
        for fn in files:
            fp = os.path.join(news_dir, fn)
            try:
                d = json.load(open(fp, encoding='utf-8'))
                upd = str(d.get('updated') or '')[:10]
                if re.match(r'^\d{4}-\d{2}-\d{2}$', upd) and upd > latest:
                    latest = upd
            except Exception:  # noqa: BLE001
                pass
    return latest


def _parse_iso_date(text):
    s = str(text or '').strip()[:10]
    if not re.match(r'^\d{4}-\d{2}-\d{2}$', s):
        return None
    try:
        return datetime.date.fromisoformat(s)
    except ValueError:
        return None


def evaluate_due(pid_key, reg_row, prev_entry, today=None, mode='all', force=False, data_date=None):
    """频率感知决策：返回 (should_run: bool, reason: str)。
    mode ∈ {'all', 'due', 'daily', 'weekly', 'monthly'}。"""
    today = today or datetime.date.today()
    if isinstance(today, str):
        today = datetime.date.fromisoformat(today)
    freq = ((reg_row or {}).get('更新频率') or '').strip()
    if force or mode == 'all':
        return True, '全量/强制运行'
    if mode == 'daily':
        return (freq in ('每日', '事件驱动', '')), (f'按日筛选({freq or "未标频"})')
    if mode == 'weekly':
        return (freq == '每周'), (f'按周筛选({freq or "未标频"})')
    if mode == 'monthly':
        return (freq in ('每月', '每季', '半年度', '每年')), (f'按月低频筛选({freq or "未标频"})')

    # mode == 'due'
    prev_status = (prev_entry or {}).get('状态', '')
    if prev_status in ('失败', '静默'):
        return True, f'上次{prev_status}自动补跑'
    if freq in ('每日', '事件驱动', ''):
        return True, f'{freq or "默认"}必跑'

    last_run_dt = _parse_iso_date((prev_entry or {}).get('上次运行'))
    run_age = (today - last_run_dt).days if last_run_dt else 999
    latest = data_date if data_date is not None else ''
    data_dt = _parse_iso_date(latest)
    data_age = (today - data_dt).days if data_dt else 999

    # 季报等低频快照也要按已登记的采集期限复查，不能只看报告所属季度。
    row = reg_row or {}
    evidence = (prev_entry or {}).get('execution_evidence') or {}
    checked = _parse_iso_date(evidence.get('collected_at') or (prev_entry or {}).get('collected_at'))
    if row.get('状态') == '在板' and run_age >= 1:
        limit = str(row.get('采集SLA天') or '').strip()
        if limit.isdigit() and int(limit) > 0 and (not checked or (today - checked).days > int(limit)):
            return True, '已超过采集期限，重新核对来源'
        if freq in ('每月', '每季') and row.get('新鲜度依据') == 'period_date' and data_dt:
            next_release = _parse_iso_date(evidence.get('waiting_until'))
            if (evidence.get('waiting_source') is True and evidence.get('waiting_evidence')
                    and evidence.get('waiting_period') == latest and next_release
                    and evidence.get('collect_status') == 'success' and checked and checked <= today < next_release):
                return False, f'已核对原站，下一发布日期 {next_release.isoformat()}'
            limit = str(row.get('新鲜度SLA天') or '').strip()
            if limit.isdigit() and 0 < int(limit) < data_age:
                return True, f'观测期已超期，核对最新发布（数据至{latest}）'

    if freq == '每周':
        if min(run_age, data_age) >= 5:
            return True, f'周频到期(距上次{min(run_age, data_age)}天)'
        if today.weekday() in (0, 4) and run_age >= 2:
            return True, '周频刷新窗口(周一/周五)'
        return False, f'周频未到期(最新{latest or "近期"}, 距上次运行{run_age}天)'

    if freq == '每月':
        prev_me = _prev_month_end(today)
        if latest and latest >= prev_me and run_age < 14:
            return False, f'月频本期已新鲜(数据至{latest}, 距上次运行{run_age}天)'
        if (not latest or latest < prev_me) and today.day <= 25 and run_age >= 1:
            return True, f'月频发布窗待更新(数据至{latest or "空"}, 目标≥{prev_me})'
        if run_age >= 7:
            return True, f'月频周期核查(距上次运行{run_age}天)'
        return False, f'月频近期已查(数据至{latest or "空"}, 距上次运行{run_age}天)'

    if freq == '每季':
        prev_qe = _prev_quarter_end(today)
        if latest and latest >= prev_qe and run_age < 14:
            return False, f'季频本期已新鲜(数据至{latest})'
        if run_age >= 5:
            return True, f'季频周期核查(数据至{latest or "空"}, 距上次运行{run_age}天)'
        return False, f'季频近期已查(数据至{latest or "空"}, 距上次运行{run_age}天)'

    if freq in ('半年度', '每年'):
        target_year = today.year - 1
        has_recent_year = bool(data_dt and data_dt.year >= target_year)
        in_report_season = today.month in (3, 4, 5, 8, 9)
        if has_recent_year and not in_report_season and run_age < 30:
            return False, f'{freq}已新鲜(数据至{latest})'
        if run_age >= (14 if in_report_season else 30):
            return True, f'{freq}周期核查(距上次运行{run_age}天)'
        return False, f'{freq}近期已查(数据至{latest or "空"}, 距上次运行{run_age}天)'

    return True, f'未识别频率({freq})默认运行'


def _parse_child_output(out, returncode):
    """零退出码只表示进程正常结束，成功还须有明确的业务结果。"""
    text = (out or '').strip()
    if text and returncode == 0:
        last = text.splitlines()[-1].strip()
        if last.startswith('('):
            try:
                t = ast.literal_eval(last)
                if isinstance(t, tuple) and len(t) in (2, 3) and t[0] in ('成功', '失败', '静默', '跳过'):
                    return t[0], str(t[1])
            except Exception:  # noqa: BLE001
                pass
    return '失败', f'采集器未返回有效业务状态(退出码{returncode}): {text[-150:]}'


def _collector_targets(files, registry):
    """按注册表拆分支持单词条参数的公司采集器，其他采集器保持一次执行。"""
    for filename in files:
        match = COLLECTOR_RE.fullmatch(filename)
        if not match:
            raise ValueError('采集器名称不合法: ' + filename)
        raw = match[2]
        parent = norm_pid_num(raw)
        dataset = 'P' + re.match(r'\d+', parent)[0]
        if dataset in FROZEN_PIDS:
            continue
        if catalog().by_pid.get(dataset, [None])[0] != match[1]:
            raise ValueError('采集脚本和模块编号不匹配: ' + filename)
        if parent in COMPANY_SCRIPTS:
            targets = [k for k, r in registry.items() if r.get('采集器') == filename]
            if parent not in targets:
                raise ValueError('多公司采集器缺少注册项: ' + filename)
            for key in targets:
                if 'P' + key not in FROZEN_PIDS:
                    yield key, key, filename, parent
        else:
            yield raw, parent, filename, parent


def resolve_targets(files, registry, only):
    """计划及执行使用同一解析。M 号精确到卡片，保留原 P 组号的一次多公司语义。"""
    targets = list(_collector_targets(files, registry))
    if not only:
        return targets
    groups = set(only).intersection(COMPANY_SCRIPTS)
    selected = set()
    for key in only:
        if key.startswith('M'):
            selected.update(norm_pid_num(pid) for pid in catalog().targets(key))
        else:
            selected.add(key)
    # 共用日历文件由 P16 采集器统一维护。
    if '20' in selected:
        selected.remove('20')
        selected.add('16')
    paused = {key for key in selected if 'P' + key in FROZEN_PIDS}
    if paused:
        raise ValueError('采集已暂停: ' + ', '.join('P' + p for p in sorted(paused)))
    unsupported = selected - {key for _, key, _, _ in targets}
    if unsupported:
        raise ValueError('未找到对应采集器: ' + ', '.join('P' + p for p in sorted(unsupported)))
    return [job for job in targets if job[1] in selected or job[3] in groups]


def _run_one_subprocess(filename, pid_raw):
    """在独立子进程中执行单个采集器，返回 (status, detail, elapsed_sec)。"""
    pid_key = norm_pid_num(pid_raw)
    t0 = time.time()
    timeout = TIMEOUTS.get(pid_key, DEFAULT_TIMEOUT)
    script = Path(HERE, filename).resolve()
    evidence = {'script_path': str(script), 'script_sha256': runtime.sha256_file(script),
                'executed_at': datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat()}
    cmd = [sys.executable, '-B', '-X', 'utf8', str(script)]
    match = COLLECTOR_RE.fullmatch(filename)
    if match and norm_pid_num(match[2]) in COMPANY_SCRIPTS:
        cmd.append('P' + pid_key)
    if pid_key in ('80', '251', '252', '253', '254'):
        cmd.append('--fetch-cninfo')
    with runtime.lease_context(PROJECT_ROOT, allow_join=True) as lease:
        result = runtime.run_step(filename, cmd,
                                  cwd=HERE, timeout=timeout, env=runtime.lease_environment(lease))
    if result.get('timed_out') or result.get('error_code'):
        status, detail = '失败', result.get('error_code') or 'collector_failed'
        common.log_result(pid_key, filename, status, detail, elapsed=result['elapsed'], backfill='latest')
    else:
        status, detail = _parse_child_output('\n'.join(result.get('tail') or []), result['returncode'])
    detail = runtime.redact(detail)
    evidence.update(status=status, collect_status={'成功': 'success', '失败': 'failed', '静默': 'silent', '跳过': 'skipped'}.get(status, 'unknown'),
                    detail=detail, timed_out=result.get('timed_out', False), children_stopped=result.get('children_stopped', False),
                    error_code=result.get('error_code'))
    evidence['last_attempt_at'] = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=8))).isoformat()
    if status == '成功' and pid_key not in ('80', '251', '252', '253', '254', '72'):
        evidence['collected_at'] = evidence['last_attempt_at']
    # Evidence belongs only to the collector's explicit dataset; group successes
    # are never silently copied to P202/P203/... child datasets.
    SCRIPT_EVIDENCE['P' + pid_key.upper()] = evidence
    return status, detail, round(time.time() - t0, 1)


def run_concurrent_jobs(jobs, workers=4, runner=None):
    """按多域互斥锁并发调度采集任务列表。
    jobs: [(pid_raw, pid_key, filename, buckets), ...]
    runner: 可注入测试的 fn(filename, pid_raw) -> (status, detail, elapsed)
    返回 [(f'P{pid_raw}', mod_name, status, detail, elapsed), ...]（按原任务顺序）。"""
    runner = runner or _run_one_subprocess
    workers = max(1, int(workers))
    # 长跑任务优先启动，缩短并行尾部
    pending = sorted(enumerate(jobs),
                     key=lambda item: (-SLOW_PRIORITY.get(item[1][1], 0), item[0]))
    bucket_in_flight = set()
    bucket_ready_at = {}
    in_flight = {}  # future -> (orig_idx, pid_raw, pid_key, filename, buckets)
    completed = {}

    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        while pending or in_flight:
            now = time.monotonic()
            # 尽可能填满空闲 worker
            progressed = True
            while progressed and len(in_flight) < workers and pending:
                progressed = False
                for pos, (orig_idx, job) in enumerate(pending):
                    pid_raw, pid_key, filename, buckets = job
                    if any(b in bucket_in_flight for b in buckets):
                        continue
                    if any(now < bucket_ready_at.get(b, 0.0) for b in buckets):
                        continue
                    pending.pop(pos)
                    for b in buckets:
                        bucket_in_flight.add(b)
                    fut = pool.submit(runner, filename, pid_raw)
                    in_flight[fut] = (orig_idx, pid_raw, pid_key, filename, buckets)
                    progressed = True
                    break

            if not in_flight:
                # 所有待跑任务都在等域桶冷却：精算最短唤醒时间
                wait_until = None
                for _, (_, _, _, buckets) in pending:
                    t_need = max(bucket_ready_at.get(b, 0.0) for b in buckets)
                    if wait_until is None or t_need < wait_until:
                        wait_until = t_need
                sleep_sec = max(0.05, (wait_until or now) - time.monotonic())
                time.sleep(min(sleep_sec, 1.0))
                continue

            # 等待任意任务完成（或短超时以便冷却到期的其他域桶立刻起跑）
            done, _ = concurrent.futures.wait(
                in_flight.keys(), timeout=0.25,
                return_when=concurrent.futures.FIRST_COMPLETED)
            finish_now = time.monotonic()
            for fut in done:
                orig_idx, pid_raw, pid_key, filename, buckets = in_flight.pop(fut)
                try:
                    status, detail, elapsed = fut.result()
                except Exception as e:  # noqa: BLE001
                    status, detail, elapsed = '失败', f'执行器异常: {e}', 0.0
                for b in buckets:
                    bucket_in_flight.discard(b)
                    cd = BUCKET_COOLDOWN.get(b, 1.0)
                    bucket_ready_at[b] = max(bucket_ready_at.get(b, 0.0), finish_now + cd)
                rec = (f'P{pid_raw}', filename[:-3], status, detail, elapsed)
                completed[orig_idx] = rec
                print(f'[{status}] {filename[:-3]}  {detail[:80]}  ({elapsed}s)')

    return [completed[i] for i in range(len(jobs))]


def parse_args(argv=None):
    """解析命令行参数，100% 兼容旧用法 `python run_all.py [P01 P26 ...]`。"""
    args = list(sys.argv[1:] if argv is None else argv)
    opts = {
        'mode': 'all',
        'force': False,
        'workers': 4,
        'retry': 1,
        'dry_run': False,
        'no_cross_check': False,
        'only': set(),
    }
    i = 0
    while i < len(args):
        a = args[i]
        if a == '--mode' and i + 1 < len(args):
            opts['mode'] = args[i + 1].lower()
            i += 2
        elif a.startswith('--mode='):
            opts['mode'] = a.split('=', 1)[1].lower()
            i += 1
        elif a == '--workers' and i + 1 < len(args):
            opts['workers'] = max(1, min(12, int(args[i + 1])))
            i += 2
        elif a.startswith('--workers='):
            opts['workers'] = max(1, min(12, int(a.split('=', 1)[1])))
            i += 1
        elif a == '--retry' and i + 1 < len(args):
            opts['retry'] = max(0, min(3, int(args[i + 1])))
            i += 2
        elif a.startswith('--retry='):
            opts['retry'] = max(0, min(3, int(a.split('=', 1)[1])))
            i += 1
        elif a == '--force':
            opts['force'] = True
            i += 1
        elif a == '--dry-run':
            opts['dry_run'] = True
            i += 1
        elif a == '--no-cross-check':
            opts['no_cross_check'] = True
            i += 1
        elif a.startswith('-'):
            i += 1
        else:
            m = re.match(r'^P?(\d+)([a-z]?)$', a, re.IGNORECASE)
            opts['only'].add((str(int(m.group(1))) + m.group(2).lower()) if m else a.upper().lstrip('P'))
            i += 1
    if opts['mode'] not in ('all', 'due', 'daily', 'weekly', 'monthly'):
        raise SystemExit(f'不支持的 --mode: {opts["mode"]}（可选 all/due/daily/weekly/monthly）')
    opts['only'] = opts['only'] or None
    return opts


def _load_prev_state(base_dir=None):
    state_fp = os.path.join(base_dir or BASE, '_采集状态.json')
    try:
        with open(state_fp, encoding='utf-8') as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return {}


def append_run_summary(payload, path=None):
    """向 run_summary.jsonl 追加一行结构化遥测记录（便于长期趋势分析）。"""
    fp = path or SUMMARY_JSONL
    try:
        with open(fp, 'a', encoding='utf-8') as f:
            f.write(json.dumps(payload, ensure_ascii=False) + '\n')
    except OSError:
        pass


def _main(argv=None):
    opts = parse_args(argv)
    SCRIPT_EVIDENCE.clear()
    files = sorted(f for f in os.listdir(HERE)
                   if f.startswith('collect_') and f.endswith('.py'))
    if not files:
        print('未发现任何 collect_Mxxx_P*.py 采集器')
        return 0

    reg_map = load_registry_meta()
    prev_state = _load_prev_state()
    prev_entries = prev_state.get('词条') or {}
    prev_end_date = str(prev_state.get('结束时间') or '')[:10]
    today = datetime.date.today()

    jobs = []
    skipped_due = []
    try:
        targets = resolve_targets(files, reg_map, opts['only'])
    except ValueError as exc:
        print('[阻断]', exc)
        return 2
    for pid_raw, pid_key, f, parent in targets:
        reg_row = reg_map.get(pid_key)
        prev_e = prev_entries.get(f'P{pid_raw}') or prev_entries.get(f'P{pid_key}') or {}
        if prev_e and not prev_e.get('上次运行') and prev_end_date:
            prev_e = dict(prev_e, 上次运行=prev_end_date)
        data_dt = latest_data_date(pid_key, reg_row) if opts['mode'] == 'due' else ''
        should_run, reason = evaluate_due(
            pid_key, reg_row, prev_e, today=today,
            mode='all' if opts['only'] else opts['mode'],
            force=opts['force'], data_date=data_dt,
        )
        if should_run:
            jobs.append((pid_raw, pid_key, f, get_buckets(parent), reason))
        else:
            skipped_due.append((f'P{pid_raw}', f[:-3], '跳过(未到期)', reason, 0.0))

    # 计划内两份上游同步，显式指定单项排障时不自行追加外部请求。
    if not opts['only'] and any(j[1] in ('66', '68', '72') for j in jobs):
        scheduled = {j[1] for j in jobs}
        for raw, key, name, parent in targets:
            if key in ('66', '68', '72') and key not in scheduled:
                jobs.append((raw, key, name, get_buckets(parent), '同日价格带配套刷新'))
                skipped_due = [r for r in skipped_due if norm_pid_num(r[0]) != key]
    if opts['dry_run']:
        print(f'==== [DRY-RUN] mode={opts["mode"]} workers={opts["workers"]} retry={opts["retry"]} ====')
        print(f'计划执行 {len(jobs)} 个 | 频率跳过 {len(skipped_due)} 个')
        for pid_raw, pid_key, f, buckets, reason in jobs:
            print(f'  [RUN ] P{pid_raw:<4} {f[:-3]:<30} buckets={list(buckets)} | {reason}')
        for pid, mod, _st, reason, _el in skipped_due:
            print(f'  [SKIP] {pid:<5} {mod:<30} | {reason}')
        return 0

    wall_t0 = time.monotonic()
    run_id = common.begin_run()
    os.environ[common.RUN_ID_ENV] = run_id
    print(f'==== run_id={run_id} | mode={opts["mode"]} | workers={opts["workers"]} | '
          f'计划={len(jobs)} 频率跳过={len(skipped_due)} ====')

    exec_jobs = [(pid_raw, pid_key, f, buckets) for pid_raw, pid_key, f, buckets, _ in jobs]
    derived = [job for job in exec_jobs if job[1] == '72']
    exec_jobs = [job for job in exec_jobs if job[1] != '72']
    results = run_concurrent_jobs(exec_jobs, workers=opts['workers']) if exec_jobs else []

    # 尾部瞬时故障补跑队列（只重跑网络/超时类，不重跑确定性解析/区间错误）
    retried_recovered = []
    if opts['retry'] > 0 and results:
        idx_by_pid = {r[0]: idx for idx, r in enumerate(results)}
        job_by_pid = {f'P{pid_raw}': (pid_raw, pid_key, f, buckets)
                      for pid_raw, pid_key, f, buckets in exec_jobs}
        for round_no in range(1, opts['retry'] + 1):
            retry_list = [
                job_by_pid[r[0]] for r in results
                if r[2] == '失败' and is_transient_failure(r[3]) and r[0] in job_by_pid
            ]
            if not retry_list:
                break
            print(f'\n---- 瞬时故障补跑第 {round_no} 轮（共 {len(retry_list)} 项）----')
            time.sleep(3)
            retry_res = run_concurrent_jobs(retry_list, workers=min(opts['workers'], 3))
            for rr in retry_res:
                old_idx = idx_by_pid[rr[0]]
                if rr[2] == '成功':
                    retried_recovered.append(rr[0])
                results[old_idx] = rr

    # 等待主轮及重试完全结束，不能让本地任务读到两个不同日期或半批次。
    if derived:
        failed = [pid for pid, _, status, _, _ in results if norm_pid_num(pid) in ('66', '68') and status != '成功']
        if failed:
            detail = '上游榜单未成功: ' + ','.join(failed)
            SCRIPT_EVIDENCE['P72'] = {'collect_status': 'failed', 'detail': detail}
            results.append(('P72', derived[0][2][:-3], '失败', detail, 0.0))
            common.log_result('72', '价格带结构', '失败', detail, elapsed=0)
        else:
            results.extend(run_concurrent_jobs(derived, workers=1))
    wall_sec = round(time.monotonic() - wall_t0, 1)
    ok = sum(1 for r in results if r[2] == '成功')
    skip = sum(1 for r in results if r[2] == '跳过')
    silent = sum(1 for r in results if r[2] == '静默')
    fail = len(results) - ok - skip - silent
    print(f'\n==== 汇总：实跑{len(results)} (成功{ok} 静默{silent} 跳过{skip} 失败{fail}) '
          f'| 频率未到期跳过{len(skipped_due)} | 补跑救回{len(retried_recovered)} | 墙钟{wall_sec}s ====')
    for r in results:
        if r[2] != '成功':
            print(f'  [{r[2]}] {r[0]} {r[1]}: {r[3][:150]}')

    write_state(run_id, opts['only'], ok, skip, fail, results,
                mode=opts['mode'], skipped_due=len(skipped_due), wall_sec=wall_sec)
    write_news_health(results)
    if any(e.get('children_stopped') is False or e.get('error_code') not in
           (None, 'process_exit_nonzero', 'step_timeout') for e in SCRIPT_EVIDENCE.values()):
        print('[阻断] 采集进程监管或启动异常；未继续核验/发布')
        return 2

    cross_check_degraded = False
    if not opts['only'] and not opts['no_cross_check'] and opts['mode'] in ('all', 'due'):
        # v19：全量/到期批次尾部自动跑双源对照（12对，逐对阈值），结果入 核验状态.json（对照段）
        try:
            import cross_check
            vstatus, vdetail, _summary = cross_check.run_checks()
            cross_check_degraded = vstatus != '成功'
            print(f'[核验对照] {vstatus}: {vdetail}')
        except Exception as e:  # noqa: BLE001
            cross_check_degraded = True
            print(f'[核验对照] 降级: {runtime.redact(str(e))}')

    # 结构化运行遥测（run_summary.jsonl）+ 采集日志自动轮转检查
    slow_top5 = [[r[0], r[4]] for r in sorted(results, key=lambda x: -x[4])[:5]]
    failed_pids = [r[0] for r in results if r[2] == '失败']
    append_run_summary({
        'run_id': run_id,
        'time': datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S'),
        'mode': 'subset' if opts['only'] else opts['mode'],
        'workers': opts['workers'],
        'wall_sec': wall_sec,
        'executed': len(results),
        'skipped_due': len(skipped_due),
        'ok': ok,
        'silent': silent,
        'skip': skip,
        'fail': fail,
        'retried_recovered': retried_recovered,
        'failed_pids': failed_pids,
        'slow_top5': slow_top5,
    })
    if not opts['only']:
        try:
            rot = common.rotate_logs()
            if rot['rotated']:
                print(f'采集日志已自动轮转：归档{rot["rotated"]}行 → {rot["archives"]}，活跃保留{rot["kept"]}行')
        except Exception as e:  # noqa: BLE001
            print(f'[warn] 日志轮转跳过: {e}')

    return 0 if fail == 0 and not cross_check_degraded else 1


def write_state(run_id, only, ok, skip, fail, results, mode='all', skipped_due=0, wall_sec=None):
    """v17：采集状态快照（_采集状态.json，机器可读）——连续失败计数跨run累加，供新鲜度/告警消费。
    v18.7：先继承旧文件全部条目再覆盖本次涉及的P号。
    v21加固：原子写盘 + 记录每词条 上次运行 日期（供 --mode due 频率感知）+ 未到期跳过项不污染旧健康状态。"""
    state_fp = os.path.join(BASE, '_采集状态.json')
    streaks = {}
    auto_streaks = {}
    entries = {}
    try:
        with open(state_fp, encoding='utf-8') as f:
            for pid, s in (json.load(f).get('词条') or {}).items():
                streaks[pid] = int(s.get('连续失败', 0))
                auto_streaks[pid] = int(s.get('auto_fail_streak', s.get('连续失败', 0)))
                entries[pid] = s
    except Exception:  # noqa: BLE001
        pass
    now_str = datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    for pid, mod, status, detail, elapsed in results:
        st = streaks.get(pid, 0)
        ast = auto_streaks.get(pid, 0)
        safe = runtime.redact(detail)
        evidence = SCRIPT_EVIDENCE.get('P' + norm_pid_num(pid).upper(), {})
        entries[pid] = {
            '名称': mod,
            '状态': status,
            'auto_status': status,
            'auto_fail_streak': (ast + 1) if status == '失败' else 0,
            'manual_override_at': None,
            '耗时秒': elapsed,
            '连续失败': (st + 1) if status == '失败' else 0,
            '上次运行': now_str[:10],
            '详情': safe[:120],
            '详情完整': safe,
            '详情已截断': len(safe) > 120,
            'execution_evidence': evidence,
        }
    scope = ('指定:' + ','.join(sorted(only))) if only else (
        '全量' if mode == 'all' else f'按模式:{mode}'
    )
    payload = {
        'run_id': run_id,
        '结束时间': now_str,
        '范围': scope,
        '汇总': {
            '成功': ok,
            '静默': sum(1 for r in results if r[2] == '静默'),
            '跳过': skip,
            '未到期跳过': skipped_due,
            '失败': fail,
        },
        '词条': entries,
    }
    if wall_sec is not None:
        payload['墙钟秒'] = wall_sec
    common.write_json_atomic(state_fp, payload, indent=1)
    auto_bad = [p for p, e in entries.items() if e.get('auto_fail_streak', e.get('连续失败', 0)) >= 2]
    print('采集状态已写:', os.path.basename(state_fp),
          '| 连续失败≥2:', [p for p, e in entries.items() if e.get('连续失败', 0) >= 2] or '无',
          '| 自动采集连续失败≥2:', auto_bad or '无')

    # v19：存疑事件并入 核验状态.json（看板附录「最近核验」徽标消费）；已恢复的词条清除旧记录
    vfp = os.path.join(BASE, '核验状态.json')
    try:
        with open(vfp, encoding='utf-8') as f:
            vst = json.load(f)
    except Exception:  # noqa: BLE001
        vst = {}
    sus = [(pid, d) for pid, _mod, _st, d, _el in results if '⚠存疑' in d]
    vst.setdefault('存疑', {})
    now = datetime.datetime.now().strftime('%Y-%m-%d %H:%M')
    for pid, d in sus:
        notes = d.split('⚠存疑:')[-1].strip()
        vst['存疑'][pid] = {'最近': now, '说明': notes[:160], '明细': notes.split('; ')}
    for pid in {p for p, _, st, *_ in results if st == '成功'} - {p for p, _ in sus}:
        vst['存疑'].pop(pid, None)
    if sus:
        print('存疑告警已并入 核验状态.json:', [p for p, _ in sus])
    vst['更新时间'] = now
    common.write_json_atomic(vfp, vst, indent=1)


def write_news_health(results):
    """v20资讯治理A2：注册表驱动扫描 资讯数据/*.json → 核验状态.json['资讯']（附录徽标消费）。
    v21加固：原子写盘，防断电截断。"""
    reg_fp = os.path.join(BASE, '词条注册表.csv')
    news_dir = os.path.join(BASE, '资讯数据')
    now = datetime.datetime.now()
    try:
        with open(reg_fp, encoding='utf-8-sig', newline='') as f:
            rows = list(csv.DictReader(f))
    except Exception:  # noqa: BLE001
        return
    rank = {'ok': 0, 'warn': 1, 'sus': 2}
    ent = {}
    for r in rows:
        pid = (r.get('P号') or '').strip()
        files = [x.strip() for x in (r.get('资讯文件') or '').split(';') if x.strip()]
        if not files:
            continue
        lim = NEWS_FRESH_LIM.get((r.get('更新频率') or '').strip(), 7)
        worst = None
        for fn in files:
            try:
                d = json.load(open(os.path.join(news_dir, fn), encoding='utf-8'))
            except Exception:  # noqa: BLE001
                cand = ('warn', f'{fn} 读取失败（缺失或损坏）')
            else:
                items = d.get('items') or []
                if pid in NEWS_COLLECT_MODE:
                    upd = (d.get('updated') or '')[:10]
                    try:
                        dd = (now.date() - datetime.date.fromisoformat(upd)).days
                    except Exception:  # noqa: BLE001
                        dd = 99
                    cand = ('ok', f'采集正常({upd[5:]})') if dd <= 3 else \
                           ('warn', f'采集停滞{dd}天(>3) 更新于{upd[5:]}')
                elif not items:
                    cand = ('sus', f'{fn} 近7天窗内0条（源静默或关键词待校）')
                else:
                    from _data_contract import news_day
                    iso = max(news_day(i) for i in items)
                    if not iso:
                        cand = ('warn', f'{fn} 缺少完整发布日期，无法核验时效')
                    else:
                        dd = (now.date() - datetime.date.fromisoformat(iso)).days
                        if dd < 0:
                            cand = ('warn', f'最新条目{iso}的发布日期在未来')
                        elif dd <= lim:
                            cand = ('ok', f'最新条目{iso}')
                        else:
                            cand = ('sus', f'最新条目{iso} 距今{dd}天(>{lim}天阈值)')
            if worst is None or rank[cand[0]] > rank[worst[0]]:
                worst = cand
        for p, _m, st, dtl, _e in results:
            if p == pid and st == '失败':
                worst = ('warn', '本次采集异常: ' + dtl[:80])
                break
        ent[pid] = {'级别': worst[0], '说明': worst[1][:120],
                    '最近': now.strftime('%Y-%m-%d %H:%M')}
    vfp = os.path.join(BASE, '核验状态.json')
    try:
        with open(vfp, encoding='utf-8') as f:
            vst = json.load(f)
    except Exception:  # noqa: BLE001
        vst = {}
    vst['资讯'] = ent
    vst['更新时间'] = now.strftime('%Y-%m-%d %H:%M')
    common.write_json_atomic(vfp, vst, indent=1)
    flagged = [p for p, e in ent.items() if e['级别'] != 'ok']
    print('资讯健康已写 核验状态.json | 喂入', len(ent), 'feed | 异常:',
          flagged or '无')


def main(argv=None):
    if parse_args(argv)['dry_run']:
        return _main(argv)
    try:
        with runtime.lease_context(PROJECT_ROOT, allow_join=True):
            return _main(argv)
    except runtime.PipelineBusy:
        print('[未运行] pipeline_busy | exit_code=2')
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
