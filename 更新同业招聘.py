"""同业招聘日批。默认只校验，--apply 提交九列汇总并构建本地候选，不激活。"""
from __future__ import annotations

import argparse
import contextlib
import datetime as dt
from decimal import Decimal
import hashlib
import io
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parent
HR = ROOT / '同业招聘信息搜集'
FIX = ROOT / '看板数据固化'
SCRIPTS = FIX / '采集脚本'
CLEAN = HR / '_采集脚本'
sys.path[:0] = [str(ROOT), str(SCRIPTS), str(CLEAN)]
import _pipeline_runtime as rt
import _release_transaction as release
from _data_contract import index_csv_datasets, FROZEN_PIDS
from _ingest_validation import RECRUITMENT_TARGETS as TARGETS
from _import_transaction import commit_batch
import ingest_drops as ing
import prepare_recruitment as clean
import run_pipeline as pipeline
from 看板 import hr_talent_contract as talent

CLOCK = dt.timezone(dt.timedelta(hours=8))
CONFIG = CLEAN / 'boss_full/config.json'
FIRST_DAY = '2026-12-26'
FIRST_BATCH = '0030542866af8e936d5c1b1d91c227003b402e48a1c07622c651827d65653df4'
# 只允许首次迁移已核实的旧样本。以后同日异值仍由通用导入器拒绝。
LEGACY = {
    'P83': '5963a9d3df7c9f6daee8b194556a90a03aee1a792d90395b0fd320d394a2c3ff',
    'P266': '4938abfd26e31c457622a6b2157ae7d1f265281f50a530256f79203b844be13c',
    'P269': '911109b97fad598a80eda80babf1bc9b8e9cf4d8fcf0302e562ca9d40bea37d9',
}


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def checked(path, base):
    require(path.is_file() and not path.is_symlink() and path.absolute() == path.resolve()
            and path.resolve().is_relative_to(base.resolve()), '文件缺失或路径越界：' + path.name)
    return path


def prepare(args):
    day = args.date
    folder = HR / '标准汇总' / day
    src = args.from_csv or args.checkpoint
    tag = day.replace('-', '')
    book = folder / '数据复核' / f'同业招聘_{tag}_岗位分析.xlsx'
    staged = FIX / '人工投递箱/同业招聘/待复核' / day / f'同业招聘_{tag}_非实习标准汇总.csv'
    if src and staged.is_file() and (not args.excel or book.is_file()):
        # 已归档的批次不再覆写任何文件，仍核对原始输入与每项复算值。
        checked(src, HR)
        clean.ensure_package(HR, folder, args)
    elif src:
        checked(src, HR)
        cmd = [sys.executable, '-B', '-X', 'utf8', str(CLEAN / 'prepare_recruitment.py'),
               '--date', day, '--from-csv' if args.from_csv else '--checkpoint', str(src), '--stage']
        if args.counts:
            cmd += ['--counts', str(checked(args.counts, HR))]
        if args.excel and not book.exists():
            cmd.append('--excel')
        for name in args.company or []:
            cmd += ['--company', name]
        subprocess.run(cmd, cwd=ROOT, check=True)
    counts = checked(args.counts, HR) if args.counts else None
    require(folder.absolute() == folder.resolve(), '标准汇总目录不可为链接')
    batch = clean.load_batch(ROOT, folder, day, CONFIG, counts, args.company)
    files, output = clean.package(HR, day, batch, args.excel)
    if args.excel:
        # 压缩包的时间戳和压缩器可能不同。必须验证所有内部文件，不能仅比工作簿文件名。
        with zipfile.ZipFile(checked(book, HR)) as saved, zipfile.ZipFile(io.BytesIO(files[book])) as computed:
            require(sorted(saved.namelist()) == sorted(computed.namelist())
                    and all(saved.read(k) == computed.read(k) for k in computed.namelist()), '已存 Excel 与复算内容不符')
    for file, expected in files.items():
        if file.suffix == '.csv':
            require(checked(file, HR).read_bytes() == expected, '复算与归档不符：' + file.name)
    drop = FIX / '人工投递箱/同业招聘/待复核' / day / output.name
    require(checked(drop, FIX).read_bytes() == files[output], '投递文件与明细复算不符')
    evidence = dict(batch[3])
    evidence.update({f: hashlib.sha256(v).hexdigest() for f, v in files.items() if f.suffix == '.csv'})
    if args.excel:
        evidence[book] = digest(book)
    evidence[drop] = digest(drop)
    return drop, batch[0][-1], evidence


def _check_profile_drop(doc, cards, drop, rows, day):
    require(doc['cutoff_date'] == day and doc['sourceHashes'].get(drop.name) == digest(drop),
            '画像、投递来源或日期不符')
    require(len(rows) == len(cards) and {row['pid'] for row in rows} == set(cards), '画像需五家公司同批齐备')
    for row in rows:
        fields = row['values']
        require(fields['数据日期'] == day, '投递日期不符')
        for key, x in zip(talent.CARD_FIELDS, cards[row['pid']], strict=True):
            v = fields[key]
            require((v == '' and x is None) or
                    (v != '' and x is not None and Decimal(str(x)) == Decimal(v)),
                    '画像与九列汇总不符：' + row['pid'] + ' ' + key)


def prepare_talent(day, drop, evidence, apply=False):
    """复用已核验的同日结果。新批先在独立目录试算，预览不发布文件。"""
    rows = ing._parse_recruitment(drop)
    if {r['pid'] for r in rows} != set(talent.COMPANIES.values()):
        return {'status': 'skipped', 'reason': 'partial_company_batch'}
    folder = HR / '标准汇总' / day
    target = folder / '深度分析'
    scripts = HR / '深度分析/scripts'
    program = checked(scripts / 'analyze_hr_profiles.py', HR)
    require(target.resolve() == target.absolute() and not target.is_symlink(), '画像目标路径异常')
    existing = target.exists()
    require(not existing or target.is_dir(), '画像目录冲突')
    # 已存在的结果由分析器全量内存重算，五份输出逐字节比对，拒绝同日异值。
    with contextlib.ExitStack() as stack:
        output = target
        if not existing:
            temp = stack.enter_context(tempfile.TemporaryDirectory(
                prefix='hr-talent-', dir=folder if apply else None))
            output = Path(temp) / '深度分析'
        command = [sys.executable, '-B', '-X', 'utf8', str(program), '--date', day,
                   '--batch-dir', str(folder), '--annual-dir', str(FIX / '源文件'), '--out-dir', str(output)]
        if existing:
            command.append('--check-only')
        proc = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf-8', timeout=300)
        require(proc.returncode == 0, '分析复算失败或同日异值，禁止覆盖：' + rt.redact(proc.stderr[-400:]))
        report = json.loads(proc.stdout)
        body, doc, cards, verified = talent.read_artifact(folder, day, output=output)
        require(report['sha256'] == talent.sha(body) and report['totals'] == doc['totals'], '分析回执不符')
        _check_profile_drop(doc, cards, drop, rows, day)
        proof = json.loads((output / '自检结果.json').read_bytes())
        for name in ('analyze_hr_profiles.py', 'verify_hr_profiles.py', 'profiles_report.py', 'profile_rules.json'):
            file = checked(scripts / name, HR)
            expected = (doc['sourceHashes'] if name.endswith('.json') else proof['scripts'])[name]
            require(digest(file) == expected, '分析规则或脚本在复核期间变更')
            verified[file] = expected
        if apply and not existing:
            # 同卷、只创建。即使另一任务先完成，也不要覆盖已发布的日期目录。
            require(not target.exists() and not target.is_symlink(), '出现同日并发结果，停止并重跑核验')
            output.rename(target)
        for f, h in verified.items():
            if f.parent == output:
                if not existing and not apply:
                    continue
                f = target / f.name
            require(f not in evidence or evidence[f] == h, '分析期间上游证据变更')
            evidence[f] = h
        return {'status': 'reused' if existing else ('created' if apply else 'preview'),
                'cutoff_date': day, 'sha256': talent.sha(body), 'bytes': len(body),
                'inline_sha256': talent.sha(talent.inline_json(doc).encode()),
                'schemaVersion': doc['schemaVersion'], 'ruleVersion': doc['ruleVersion'],
                'totals': doc['totals'], 'scripts': proof['scripts'], 'sourceHashes': doc['sourceHashes']}


def legacy_paths(project, drop, day):
    directory = project / '看板数据固化/CSV数据'
    indexed = index_csv_datasets(directory.glob('*.csv'))
    archive = directory / '_归档/同业招聘_旧口径_20261226'
    require(archive.resolve() == archive.absolute(), '历史存档目录不可为链接')
    paths = []
    for pid, fingerprint in LEGACY.items():
        if pid not in indexed:
            continue
        file = checked(Path(indexed[pid]), directory)
        if digest(file) == fingerprint:
            require(day == FIRST_DAY and digest(drop) == FIRST_BATCH, '旧口径只可由已核对的首批非实习全量数据迁移')
            require(not (archive / file.name).exists(), '历史存档已存在，禁止覆盖')
            paths.append((file, archive / file.name, fingerprint))
    if paths:
        require(len(paths) == 3 and not {'P267', 'P268'} & set(indexed), '旧口径不完整，停止自动迁移')
    return paths


def preflight(project, drop, day, old):
    if not old:
        return ing._preflight([drop], 'recruitment', as_of=day, project_root=project)
    # 用空的隔离目标核验新口径，旧表仍保留在原位。
    with tempfile.TemporaryDirectory(prefix='hr-preview-') as temp:
        scratch = Path(temp) / '看板数据固化'
        scratch.mkdir()
        shutil.copy2(project / '看板数据固化/词条注册表.csv', scratch / '词条注册表.csv')
        return ing._preflight([drop], 'recruitment', as_of=day, project_root=Path(temp))


def publish_rows(project, drop, day, evidence, apply=False):
    lease = rt.lease_context(project, allow_join=True) if apply else contextlib.nullcontext()
    with lease as owner:
        require(all(digest(f) == h for f, h in evidence.items()), '上游证据已变，请重新校验')
        old = legacy_paths(project, drop, day)
        preview = preflight(project, drop, day, old)
        checked_rows = preview['validation']
        require(preview['can_commit'], '预检拒绝：' + ', '.join(sorted({x['code'] for x in checked_rows['issues']})))
        accepted = checked_rows['accepted_rows']
        seen = accepted + checked_rows['skipped_rows']
        require(seen and len({row['pid'] for row in seen}) == len(seen)
                and all(row['values']['数据日期'] == day and row['values']['数据来源'] == 'BOSS直聘企业主页列表（非实习）'
                        and row['pid'] in {p for p, _ in TARGETS.values()} for row in seen),
                '仅接受同日、逐公司唯一的非实习汇总')
        for change in preview['changes']:
            require(change['pid'] not in FROZEN_PIDS, '冻结编号禁止写入')
        details = {'counts': checked_rows['counts'], 'legacy_archive': [str(y) for _, y, _ in old]}
        if not apply or not accepted:
            return dict(details, state='PREVIEW' if not apply else 'UNCHANGED')
        if old:
            require(len(accepted) == len(TARGETS), '首次切换口径要求五家公司齐备')
        moved = []
        try:
            for source, dest, expected in old:
                dest.parent.mkdir(parents=True, exist_ok=True)
                require(source.resolve() == source and dest.resolve() == dest and not dest.exists()
                        and digest(source) == expected, '归档目标冲突或旧表已更改')
                source.rename(dest)
                moved.append((source, dest, expected))
            plan = ing._preflight([drop], 'recruitment', as_of=day, project_root=project)
            require(plan['can_commit'] and plan['validation']['counts'] == checked_rows['counts']
                    and {x['pid']: x['after_sha256'] for x in plan['changes']}
                    == {x['pid']: x['after_sha256'] for x in preview['changes']}, '预检后目标有变化')
            require(all(digest(f) == h for f, h in evidence.items()), '提交前上游证据已变')
            outcome = commit_batch(plan, journal_root=project / '._pipeline/imports', lease=owner)
            require(outcome['state'] == 'COMMITTED', '导入事务未提交，请检查受控日志')
        except BaseException:
            for source, dest, expected in reversed(moved):
                if not source.exists() and dest.is_file() and digest(dest) == expected:
                    dest.rename(source)
            raise
        require(all(digest(Path(x['path'])) == x['after_sha256'] for x in plan['changes']), '提交后目标摘要不一致')
        require(all(digest(dst) == h for _, dst, h in moved), '历史归档与旧表不一致')
        replay = ing.ingest_recruitment_file(drop, dry_run=True, as_of=day, project_root=project)
        require(replay['can_commit'] and replay['counts']['skipped_rows'] == len(seen), '重放检查未通过')
        return dict(details, state=outcome['state'], batch_id=outcome['batch_id'], counts=outcome['counts'])


def verify_candidate(directory, drop, day, profile=None):
    manifest = release.validate_release(directory)
    data = pipeline._data_js(directory / 'data.js')['DDATA']
    require(data['_analytics']['version'] == 1 and not set(data).intersection(FROZEN_PIDS), '分析或冻结契约异常')
    rows = ing._parse_recruitment(drop)
    for row in rows:
        series = data[row['pid']]
        values = [x for x in series['rows'] if x[0] == day]
        require(len(values) == 1 and series['cols'][0] == '在招职位数', '候选缺失当日记录或主列不正确')
        actual = dict(zip(series['cols'], values[0][1:]))
        for field in clean.COLUMNS[2:7]:
            expected = row['values'][field]
            observed = actual.get(field)
            require((expected == '' and observed is None) or
                    (expected != '' and observed is not None and Decimal(str(observed)) == Decimal(expected)),
                    '候选值与本次投递不一致：' + row['pid'] + ' ' + field)
    html = (directory / 'hr.html').read_text(encoding='utf-8')
    if {r['pid'] for r in rows} == set(talent.COMPANIES.values()):
        if profile is None:
            _, doc, _, _ = talent.read_artifact(HR / '标准汇总' / day, day)
            expected = talent.sha(talent.inline_json(doc).encode())
        else:
            expected = profile['inline_sha256']
        embedded = talent.verify_page(html, data, expected)
        require(embedded['cutoff_date'] == day and embedded['sourceHashes'].get(drop.name) == digest(drop),
                '候选与本次招聘批次不一致')
    else:
        require(talent.DATA_TAG not in html and talent.MOUNT not in html, '局部批次不得拼接五家画像')
    return manifest


def build(drop, day, profile=None):
    active = release.read_active(ROOT)
    command = [sys.executable, '-B', '-X', 'utf8', str(ROOT / 'run_pipeline.py'), 'build', '--candidate-only']
    proc = subprocess.run(command, cwd=ROOT, capture_output=True, encoding='utf-8')
    match = re.search(r'\bbuild_id=([0-9TZ]+-[a-f0-9]+)', proc.stdout)
    require(release.read_active(ROOT) == active, '活动入口在构建时发生了变化')
    require(proc.returncode in (0, 1) and match and 'activation=staged_only' in proc.stdout,
            '入库后候选构建阻断，请查看 ._pipeline/runs 对应记录。修复后原命令可重跑')
    folder = ROOT / '._pipeline/staging' / match[1]
    manifest = verify_candidate(folder, drop, day, profile)
    require(manifest['build_id'] == match[1], '候选编号与清单不符')
    return {'build_id': match[1], 'gate': manifest['gate_level'], 'counts': manifest['counts'],
            'hr': str(folder / 'hr.html'), 'offline': str(folder / '数据看板-单文件版.html'),
            'manifest_sha256': digest(folder / 'manifest.json'), 'active_unchanged': True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--date', default=dt.datetime.now(CLOCK).date().isoformat())
    src = parser.add_mutually_exclusive_group()
    src.add_argument('--from-csv', type=Path)
    src.add_argument('--checkpoint', type=Path)
    src.add_argument('--collect', action='store_true', help='使用已授权的 cua-driver 单标签页重新读取招聘列表')
    parser.add_argument('--counts', type=Path, help='同日主体核验数量 JSON')
    parser.add_argument('--company', choices=sorted(TARGETS), action='append')
    parser.add_argument('--excel', action='store_true')
    parser.add_argument('--apply', action='store_true', help='预检后受控入库并构建候选，不切换入口')
    parser.add_argument('--session', help='已与招聘标签页绑定的 cua-driver 会话')
    parser.add_argument('--pid', type=int, help='已获授权的 Edge 进程号')
    parser.add_argument('--window-id', type=int, help='已获授权的 Edge 窗口编号')
    parser.add_argument('--driver-socket', help='当前获授权的本地 Cua Driver 管道')
    args = parser.parse_args()
    today = dt.datetime.now(CLOCK).date()
    require(dt.date.fromisoformat(args.date).isoformat() == args.date and args.date <= today.isoformat(),
            '请使用真实采集日，不能指定未来日期')
    args.config = CONFIG
    args.check_only = False
    if args.counts:
        checked(args.counts, HR)
    if args.collect:
        require(args.date == today.isoformat(), '在线采集只能使用今天的日期')
        from recruitment_capture import collect
        args.checkpoint, args.counts = collect(args, HR, CONFIG)
    drop, totals, evidence = prepare(args)
    profile = prepare_talent(args.date, drop, evidence, args.apply)
    outcome = publish_rows(ROOT, drop, args.date, evidence, args.apply)
    result = {'date': args.date, 'totals': totals, 'source_sha256': digest(drop), 'import': outcome,
              'hr_talent': profile}
    if args.apply:
        result['candidate'] = build(drop, args.date, profile)
        run = ROOT / '._pipeline/runs' / result['candidate']['build_id']
        with (run / 'recruitment_receipt.json').open('x', encoding='utf-8') as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    try:
        main()
    except (ValueError, RuntimeError, OSError, KeyError, TypeError, ArithmeticError, zipfile.BadZipFile, subprocess.SubprocessError) as e:
        sys.exit('招聘更新停止：' + rt.redact(str(e)))
