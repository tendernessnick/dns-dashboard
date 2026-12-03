# -*- coding: utf-8 -*-
"""一键端到端数据看板发布流水线（v21，纯本地无推送依赖）：
串联：人工投递箱入库(可选) → 分域并发采集(run_all) → 原子生成数据 → 生成多部门看板
     → 打包单文件版 → 上线质量门禁(Gate Check，异常自动回滚) → 本地健康报告(_最新运行报告.md)

常用命令：
  python run_pipeline.py                     # 每日默认：扫描投递箱 + 按到期频率并发采集 + 全量重建 + 门禁 + 报告
  python run_pipeline.py --build-only        # 离线快速重建：跳过采集，仅重跑 生成数据→生成看板→打包单文件→门禁→报告
  python run_pipeline.py --mode all --force  # 全量强刷71个采集器 + 重建 + 门禁
  python run_pipeline.py --dry-run           # 预览投递箱与采集计划，不联网不改文件
"""
import argparse
import csv
import datetime
import glob
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
FIX = ROOT / '看板数据固化'
SCRIPTS = FIX / '采集脚本'
BOARD = ROOT / '看板'
REPORT_PATH = FIX / '_最新运行报告.md'
PIPELINE_LOG = FIX / 'run_summary.jsonl'

# 各频率默认新鲜度 SLA（自然日），超过即在健康报告中标黄提醒
SLA_DAYS = {
    '每日': 7,
    '每周': 16,
    '每月': 55,
    '每季': 125,
    '半年度': 220,
    '每年': 420,
}


def _run_step(name, cmd, cwd=None, timeout=1800):
    t0 = time.monotonic()
    print(f'\n>>> [{name}] {" ".join(str(x) for x in cmd)}')
    proc = subprocess.run(
        cmd, cwd=str(cwd or ROOT),
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        text=True, encoding='utf-8', errors='replace',
        timeout=timeout,
        env={**os.environ, 'PYTHONIOENCODING': 'utf-8'},
    )
    elapsed = round(time.monotonic() - t0, 1)
    lines = (proc.stdout or '').strip().splitlines()
    for line in lines[-25:]:
        print('  ', line)
    if len(lines) > 25:
        print(f'   ... (共 {len(lines)} 行输出，已展示末 25 行)')
    ok = proc.returncode == 0
    print(f'<<< [{name}] {"OK" if ok else f"EXIT={proc.returncode}"} ({elapsed}s)')
    return {'name': name, 'ok': ok, 'returncode': proc.returncode,
            'elapsed': elapsed, 'tail': lines[-10:]}


def parse_data_js_stats(data_js_path):
    """无Node依赖地解析 data.js 中的核心统计：词条数、ASOF日期、资讯卡数、图文卡数、体积KB。"""
    p = Path(data_js_path)
    if not p.exists():
        return None
    text = p.read_text(encoding='utf-8')
    m = re.search(r'const\s+DDATA\s*=\s*(\{.*?\});\nDDATA\._news=', text, re.S)
    if not m:
        raise RuntimeError('data.js 缺少有效的 const DDATA={...} 声明')
    ddata = json.loads(m.group(1))
    m_news = re.search(r'DDATA\._news\s*=\s*(\{.*?\});\nvar\s+TOPS=', text, re.S)
    news = json.loads(m_news.group(1)) if m_news else {}
    m_rev = re.search(r'var\s+REVIEWS\s*=\s*(\{.*?\});\nvar\s+CAL=', text, re.S)
    reviews = json.loads(m_rev.group(1)) if m_rev else {}
    series_keys = [k for k in ddata if not k.startswith('_')]
    return {
        'size_kb': round(p.stat().st_size / 1024, 1),
        'series_count': len(series_keys),
        'asof': str(ddata.get('_asof') or ''),
        'news_count': len(news),
        'review_count': len(reviews),
    }


def _load_registered_pages():
    cfg_path = BOARD / '页面配置.py'
    spec = importlib.util.spec_from_file_location('_pipeline_page_cfg', cfg_path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.load_pages(base=str(BOARD))


def gate_check(prev_stats=None, board_dir=None):
    """上线前质量门禁：检查 data.js / 多部门页 / 单文件包，返回 (passed: bool, checks: list, stats: dict)。"""
    bdir = Path(board_dir or BOARD)
    checks = []
    stats = {}
    ok = True

    def add(item_ok, label, detail):
        nonlocal ok
        if not item_ok:
            ok = False
        checks.append({'ok': item_ok, 'label': label, 'detail': detail})

    # 1) data.js 结构与数量保护
    data_fp = bdir / 'data.js'
    try:
        stats = parse_data_js_stats(data_fp) or {}
        if not stats:
            add(False, 'data.js 存在性', '文件缺失')
        else:
            min_expected = max(50, (prev_stats.get('series_count', 0) - 3)) if prev_stats else 50
            add(stats['series_count'] >= min_expected, '词条数量底线',
                f"{stats['series_count']} 个（底线 ≥{min_expected}）")
            prev_asof = (prev_stats or {}).get('asof', '')
            asof_ok = bool(stats['asof']) and (not prev_asof or stats['asof'] >= prev_asof)
            add(asof_ok, 'ASOF日期未倒退', f"{stats['asof']}（上次 {prev_asof or '无'}）")
            add(stats['size_kb'] <= 600, 'data.js 体积控制', f"{stats['size_kb']} KB（警戒 ≤600 KB）")
    except Exception as e:  # noqa: BLE001
        add(False, 'data.js 语法与结构', f'解析失败: {e}')

    # 2) 已注册部门页面存在且非空
    try:
        _, pages = _load_registered_pages()
        missing = []
        tiny = []
        for pg in pages:
            fp = bdir / pg['文件']
            if not fp.exists():
                missing.append(pg['文件'])
            elif fp.stat().st_size < 4096:
                tiny.append(f"{pg['文件']}({fp.stat().st_size}B)")
        add(not missing and not tiny, '多部门页面完整',
            f"共 {len(pages)} 页" if (not missing and not tiny) else f"缺失={missing} 过小={tiny}")
    except Exception as e:  # noqa: BLE001
        add(False, '页面配置加载', str(e))

    # 3) 单文件版存在、含标准HTML、严禁 postMessage
    bundle_fp = bdir / '数据看板-单文件版.html'
    if not bundle_fp.exists():
        add(False, '单文件离线包', '数据看板-单文件版.html 缺失')
    else:
        raw = bundle_fp.read_text(encoding='utf-8', errors='replace')
        b_kb = round(bundle_fp.stat().st_size / 1024, 1)
        stats['bundle_kb'] = b_kb
        has_pm = 'postMessage' in raw
        has_doc = '<!DOCTYPE html>' in raw[:200] or '<!doctype html>' in raw[:200]
        add(b_kb >= 100 and has_doc and not has_pm, '单文件离线包完整性',
            f"{b_kb} KB | DOCTYPE={'OK' if has_doc else '缺失'} | postMessage={'发现违规!' if has_pm else '无'}")

    return ok, checks, stats


def compute_freshness_sla(today=None):
    """扫描词条注册表在板词条的新鲜度 SLA，返回逾期列表 [(P号, 词条, 频率, 最新日期, 逾期天, SLA天)]。"""
    today = today or datetime.date.today()
    reg_fp = FIX / '词条注册表.csv'
    csv_dir = FIX / 'CSV数据'
    news_dir = FIX / '资讯数据'
    overdue = []
    if not reg_fp.exists():
        return overdue
    with reg_fp.open(encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    csv_index = {}
    for fp in csv_dir.glob('*.csv'):
        m = re.search(r'-P(\d+)-', fp.name)
        if m:
            csv_index[f'P{int(m.group(1))}'] = fp

    for r in rows:
        if (r.get('状态') or '').strip() != '在板':
            continue
        pid = (r.get('P号') or '').strip()
        freq = (r.get('更新频率') or '').strip()
        sla = SLA_DAYS.get(freq)
        if not sla:
            continue
        latest = ''
        if pid in csv_index:
            try:
                with csv_index[pid].open(encoding='utf-8-sig', newline='') as fh:
                    for row in csv.DictReader(fh):
                        d = (row.get('数据日期') or '').strip()[:10]
                        if re.match(r'^\d{4}-\d{2}-\d{2}$', d) and d <= today.isoformat() and d > latest:
                            latest = d
            except OSError:
                pass
        elif (r.get('资讯文件') or '').strip():
            for fn in (r.get('资讯文件') or '').split(';'):
                fp = news_dir / fn.strip()
                try:
                    d = json.loads(fp.read_text(encoding='utf-8'))
                    upd = str(d.get('updated') or '')[:10]
                    if re.match(r'^\d{4}-\d{2}-\d{2}$', upd) and upd > latest:
                        latest = upd
                except Exception:  # noqa: BLE001
                    pass
        if not latest:
            continue
        try:
            age = (today - datetime.date.fromisoformat(latest)).days
        except ValueError:
            continue
        if age > sla:
            overdue.append((pid, (r.get('词条') or '').strip(), freq, latest, age, sla))
    overdue.sort(key=lambda x: -(x[4] - x[5]))
    return overdue


def write_health_report(mode, steps, gate_ok, checks, stats, wall_sec, report_path=None):
    """生成本地 Markdown 健康日报（无外部推送依赖），供晨间快速验收。"""
    now = datetime.datetime.now().strftime('%Y-%m-%d %H:%M:%S')
    state = {}
    vstate = {}
    try:
        state = json.loads((FIX / '_采集状态.json').read_text(encoding='utf-8'))
    except Exception:  # noqa: BLE001
        pass
    try:
        vstate = json.loads((FIX / '核验状态.json').read_text(encoding='utf-8'))
    except Exception:  # noqa: BLE001
        pass

    entries = state.get('词条') or {}
    streaks = sorted(
        [(p, e.get('连续失败', 0), e.get('名称', ''), e.get('详情', ''))
         for p, e in entries.items() if int(e.get('连续失败', 0)) >= 2],
        key=lambda x: -x[1],
    )
    non_ok = [(p, e.get('状态', ''), e.get('名称', ''), e.get('详情', ''))
              for p, e in sorted(entries.items()) if e.get('状态') not in ('成功', '跳过')]
    cc_sum = vstate.get('对照汇总') or {}
    cc_bad = [(p, d.get('词条', ''), d.get('结果', ''))
              for p, d in sorted((vstate.get('对照') or {}).items()) if d.get('结果') != '通过']
    sus_items = vstate.get('存疑') or {}
    news_bad = [(p, d.get('级别', ''), d.get('说明', ''))
                for p, d in sorted((vstate.get('资讯') or {}).items()) if d.get('级别') != 'ok']
    overdue = compute_freshness_sla()

    lines = [
        f'# DNS 数据看板运行健康报告',
        '',
        f'- **生成时间**：`{now}` ｜ **运行模式**：`{mode}` ｜ **总墙钟耗时**：`{wall_sec}s`',
        f'- **发布门禁**：{"✅ PASS" if gate_ok else "❌ FAIL（已回滚至上一可用版本）"}',
        f'- **构建产物**：`data.js` {stats.get("size_kb", "?")} KB（{stats.get("series_count", "?")} 词条，ASOF `{stats.get("asof", "?")}`）｜ 单文件版 {stats.get("bundle_kb", "?")} KB',
        f'- **采集快照**：run_id `{state.get("run_id", "无")}` ｜ 汇总 `{state.get("汇总", {})}`',
        f'- **双源对照**：通过 `{cc_sum.get("通过", "-")}` ｜ 偏差 `{cc_sum.get("偏差", "-")}` ｜ 失败 `{cc_sum.get("取数失败", "-")}` ｜ 待对齐 `{cc_sum.get("待对齐", "-")}`',
        '',
        '## 1. 流水线各阶段执行结果',
        '',
        '| 阶段 | 状态 | 耗时 |',
        '| :--- | :--- | ---: |',
    ]
    for s in steps:
        rc = s['returncode']
        st_txt = '✅ OK' if s['ok'] else f'⚠️ EXIT={rc}'
        lines.append(f'| {s["name"]} | {st_txt} | {s["elapsed"]}s |')

    lines += ['', '## 2. 上线质量门禁校验', '']
    for c in checks:
        lines.append(f'- {"✅" if c["ok"] else "❌"} **{c["label"]}**：{c["detail"]}')

    lines += ['', '## 3. 重点关注清单', '']
    if streaks:
        lines.append(f'### 连续失败 ≥ 2 次（{len(streaks)} 项）')
        for p, cnt, nm, dtl in streaks:
            lines.append(f'- `{p}` {nm}（连败 **{cnt}** 次）：{dtl[:120]}')
        lines.append('')
    if non_ok:
        lines.append(f'### 最近采集非成功项（{len(non_ok)} 项）')
        for p, st, nm, dtl in non_ok[:15]:
            lines.append(f'- `{p}` [{st}] {nm}：{dtl[:120]}')
        lines.append('')
    if cc_bad:
        lines.append(f'### 双源交叉验证异常（{len(cc_bad)} 项）')
        for p, nm, res in cc_bad:
            lines.append(f'- `{p}` {nm}：{res}')
        lines.append('')
    if sus_items:
        lines.append(f'### 区间/突变存疑告警（{len(sus_items)} 项）')
        for p, d in sorted(sus_items.items()):
            lines.append(f'- `{p}` ({d.get("最近", "")})：{d.get("说明", "")}')
        lines.append('')
    if news_bad:
        lines.append(f'### 资讯时效异常（{len(news_bad)} 项）')
        for p, lvl, desc in news_bad:
            lines.append(f'- `{p}` [{lvl}]：{desc}')
        lines.append('')
    if overdue:
        lines.append(f'### 在板词条新鲜度超 SLA（{len(overdue)} 项，按超期降序前 15）')
        lines.append('')
        lines.append('| P号 | 词条 | 频率 | 最新观测 | 距今天数 | SLA上限 |')
        lines.append('| :--- | :--- | :--- | :--- | ---: | ---: |')
        for pid, title, freq, dt, age, sla in overdue[:15]:
            lines.append(f'| `{pid}` | {title} | {freq} | {dt} | {age}天 | {sla}天 |')
        lines.append('')
    if not (streaks or cc_bad or sus_items or news_bad or overdue):
        lines.append('- 全部指标健康，无高优告警。')

    out_fp = Path(report_path or REPORT_PATH)
    tmp = out_fp.with_suffix(f'.{os.getpid()}.tmp')
    tmp.write_text('\n'.join(lines) + '\n', encoding='utf-8')
    os.replace(tmp, out_fp)
    return out_fp


def resolve_python(explicit=None):
    """解析具备完整依赖（requests + PIL）的 Python 解释器。
    解决 Windows 多环境（如 conda base 缺 Pillow 而 Python314/myenv1 齐全）导致计划任务误踩空环境的痛点。"""
    if explicit:
        return str(explicit)

    def _has_deps(exe):
        try:
            r = subprocess.run(
                [str(exe), '-c', 'import requests, PIL'],
                stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=8,
            )
            return r.returncode == 0
        except Exception:  # noqa: BLE001
            return False

    if _has_deps(sys.executable):
        return sys.executable

    candidates = []
    env_py = (os.environ.get('DNS_PYTHON') or '').strip()
    if env_py:
        candidates.append(Path(env_py))
    candidates.extend([
        ROOT / '.venv' / 'Scripts' / 'python.exe',
        ROOT / '.venv' / 'bin' / 'python',
    ])
    # 扫描同级 conda envs（如 F:\miniforge3\envs\*\python.exe）与系统 Python
    cur = Path(sys.executable).resolve()
    envs_dir = cur.parent / 'envs'
    if envs_dir.is_dir():
        for ep in sorted(envs_dir.glob('*/python.exe')):
            candidates.append(ep)
    for sys_py in (Path(r'C:\Python314\python.exe'), Path(r'C:\Python313\python.exe'),
                   Path(r'C:\Python312\python.exe')):
        candidates.append(sys_py)

    seen = {str(cur).lower()}
    for c in candidates:
        key = str(c).lower()
        if key in seen or not c.exists():
            continue
        seen.add(key)
        if _has_deps(c):
            print(f'[env] 当前解释器({sys.executable})缺少 Pillow/requests，自动切换至: {c}')
            return str(c)
    return sys.executable


def main(argv=None):
    ap = argparse.ArgumentParser(description='DNS 数据看板一键端到端发布流水线')
    ap.add_argument('--mode', default='due', choices=('due', 'all', 'daily', 'weekly', 'monthly'),
                    help='采集调度模式（默认 due 频率感知）')
    ap.add_argument('--workers', type=int, default=4, help='分域并发数（默认 4）')
    ap.add_argument('--retry', type=int, default=1, help='瞬时故障补跑轮数（默认 1）')
    ap.add_argument('--force', action='store_true', help='忽略频率跳过，强制执行采集')
    ap.add_argument('--build-only', action='store_true', help='跳过投递箱与采集，仅离线重建+门禁')
    ap.add_argument('--no-ingest', action='store_true', help='跳过人工投递箱扫描')
    ap.add_argument('--dry-run', action='store_true', help='预览计划，不联网不写文件')
    ap.add_argument('--python', default=None, help='显式指定 Python 解释器路径（也可用环境变量 DNS_PYTHON）')
    args = ap.parse_args(argv)

    py = resolve_python(args.python)
    if args.dry_run:
        print('==== [PIPELINE DRY-RUN] ====')
        ingest_script = SCRIPTS / 'ingest_drops.py'
        if not args.no_ingest and not args.build_only and ingest_script.exists():
            _run_step('投递箱预览', [py, '-X', 'utf8', str(ingest_script), '--dry-run'])
        if not args.build_only:
            cmd = [py, '-X', 'utf8', str(SCRIPTS / 'run_all.py'),
                   '--mode', args.mode, '--workers', str(args.workers),
                   '--retry', str(args.retry), '--dry-run']
            if args.force:
                cmd.append('--force')
            _run_step('采集计划预览', cmd)
        print('后续构建阶段：生成数据.py → 生成看板.py → 打包单文件.py → 门禁校验 → 健康报告')
        return 0

    wall_t0 = time.monotonic()
    steps = []

    # 阶段 1：扫描人工投递箱（有文件才入库，空目录毫秒级跳过）
    ingest_script = SCRIPTS / 'ingest_drops.py'
    if not args.build_only and not args.no_ingest and ingest_script.exists():
        steps.append(_run_step('人工投递箱入库', [py, '-X', 'utf8', str(ingest_script)]))

    # 阶段 2：分域并发采集（含尾部 cross_check）
    if not args.build_only:
        cmd = [py, '-X', 'utf8', str(SCRIPTS / 'run_all.py'),
               '--mode', args.mode, '--workers', str(args.workers),
               '--retry', str(args.retry)]
        if args.force:
            cmd.append('--force')
        steps.append(_run_step('数据采集与对照', cmd))

    # 阶段 3：记录旧版基线 + 备份关键发布产物（供门禁失败时自动回滚）
    prev_stats = None
    try:
        prev_stats = parse_data_js_stats(BOARD / 'data.js')
    except Exception:  # noqa: BLE001
        prev_stats = None

    backup_dir = Path(tempfile.mkdtemp(prefix='.pipeline_bak_', dir=str(BOARD)))
    backup_files = ['data.js', '数据看板-单文件版.html']
    for fn in backup_files:
        src = BOARD / fn
        if src.exists():
            shutil.copy2(src, backup_dir / fn)

    build_failed = False
    try:
        for label, script in (
            ('生成数据(data.js)', BOARD / '生成数据.py'),
            ('生成多部门看板', BOARD / '生成看板.py'),
            ('打包单文件版', BOARD / '打包单文件.py'),
        ):
            st = _run_step(label, [py, '-X', 'utf8', str(script)], cwd=BOARD, timeout=300)
            steps.append(st)
            if not st['ok']:
                build_failed = True
                break

        gate_ok, checks, stats = gate_check(prev_stats=prev_stats)
        if build_failed:
            gate_ok = False
        if not gate_ok:
            print('\n[ROLLBACK] 构建或门禁未通过，正在恢复上一可用版本...')
            for fn in backup_files:
                bak = backup_dir / fn
                if bak.exists():
                    shutil.copy2(bak, BOARD / fn)
            print('[ROLLBACK] 已恢复 data.js 与 数据看板-单文件版.html')
    finally:
        shutil.rmtree(backup_dir, ignore_errors=True)

    wall_sec = round(time.monotonic() - wall_t0, 1)
    mode_tag = 'build-only' if args.build_only else args.mode
    rp = write_health_report(mode_tag, steps, gate_ok, checks, stats, wall_sec)
    print(f'\n==== 流水线完成：{"PASS" if gate_ok else "FAIL"} ({wall_sec}s) | 报告 → {rp} ====')
    return 0 if gate_ok else 2


if __name__ == '__main__':
    raise SystemExit(main())
