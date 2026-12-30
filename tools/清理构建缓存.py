# -*- coding: utf-8 -*-
"""安全清理 ._pipeline/ 历史临时构建缓存。默认 --dry-run，显式传 --apply 才删除。"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import stat
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PIPELINE = ROOT / '._pipeline'
PROTECTED_TOP = frozenset({
    'model_runtime',
    'runs',
    'imports',
    'object_locks',
    'pipeline.lock',
    'ai_chat_20261227',
})
EXPIRABLE_TOP = frozenset({
    'overnight_20261227',
    'competitor_review',
    'mirrors',
    'refresh_20261228_1003',
})


def dir_size_bytes(path: Path) -> int:
    if not path.exists():
        return 0
    if path.is_file():
        return path.stat().st_size
    total = 0
    for root, _, files in os.walk(path):
        for fn in files:
            fp = os.path.join(root, fn)
            try:
                total += os.path.getsize(fp)
            except OSError:
                pass
    return total


def _handle_readonly(func, path, _exc):
    try:
        os.chmod(path, stat.S_IWRITE)
        func(path)
    except OSError:
        pass


def active_build_id(root: Path = ROOT) -> str | None:
    ptr = root / '发布产物' / 'index.html'
    if not ptr.is_file():
        return None
    import re
    text = ptr.read_text(encoding='utf-8', errors='ignore')
    m = re.search(r'releases/([0-9]{8}T[0-9]{6}Z-[0-9a-f]{12})/', text)
    return m.group(1) if m else None


def plan_cleanup(root: Path = ROOT, *, keep_baselines: int = 2, keep_staging: int = 2, keep_qa: int = 3):
    pipe = root / '._pipeline'
    if not pipe.is_dir():
        return {'delete': [], 'keep': [], 'active_build_id': None}
    active = active_build_id(root)
    to_delete: list[Path] = []
    to_keep: list[str] = []

    for child in sorted(pipe.iterdir(), key=lambda p: p.name):
        name = child.name
        if name in PROTECTED_TOP or (active and name == f'deploy_{active}'):
            to_keep.append(name)
            continue
        if name in EXPIRABLE_TOP:
            to_delete.append(child)
            continue
        if name == 'work' and child.is_dir():
            for sub in sorted(child.iterdir(), key=lambda p: p.name):
                to_delete.append(sub)
            continue
        if name == 'baselines' and child.is_dir():
            items = sorted((p for p in child.iterdir() if p.is_dir()), key=lambda p: p.name, reverse=True)
            kept = set(p.name for p in items[:max(1, keep_baselines)])
            if active:
                kept.add(active)
            for p in items:
                if p.name in kept:
                    to_keep.append(f'baselines/{p.name}')
                else:
                    to_delete.append(p)
            continue
        if name == 'staging' and child.is_dir():
            items = sorted((p for p in child.iterdir() if p.is_dir()), key=lambda p: p.name, reverse=True)
            kept = set(p.name for p in items[:max(0, keep_staging)])
            if active:
                kept.add(active)
            for p in items:
                if p.name in kept:
                    to_keep.append(f'staging/{p.name}')
                else:
                    to_delete.append(p)
            continue
        if name == 'qa' and child.is_dir():
            items = sorted((p for p in child.iterdir() if p.is_dir()), key=lambda p: p.name, reverse=True)
            kept = set(p.name for p in items[:max(0, keep_qa)])
            if active:
                kept.add(active)
            for p in items:
                if p.name in kept:
                    to_keep.append(f'qa/{p.name}')
                else:
                    to_delete.append(p)
            continue
        to_keep.append(name)

    return {'delete': to_delete, 'keep': to_keep, 'active_build_id': active}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--apply', action='store_true', help='执行删除；省略时仅演练预览')
    ap.add_argument('--dry-run', action='store_true', help='仅演练预览（默认行为）')
    ap.add_argument('--keep-baselines', type=int, default=2)
    ap.add_argument('--keep-staging', type=int, default=2)
    ap.add_argument('--keep-qa', type=int, default=3)
    args = ap.parse_args(argv)

    plan = plan_cleanup(ROOT, keep_baselines=args.keep_baselines, keep_staging=args.keep_staging, keep_qa=args.keep_qa)
    delete_entries = []
    total_bytes = 0
    for p in plan['delete']:
        sz = dir_size_bytes(p)
        total_bytes += sz
        delete_entries.append({'path': p.relative_to(ROOT).as_posix(), 'mb': round(sz / (1024 * 1024), 2)})

    freed_mb = 0.0
    errors = []
    if args.apply:
        for p in plan['delete']:
            try:
                sz = dir_size_bytes(p)
                if p.is_dir():
                    shutil.rmtree(p, onerror=_handle_readonly)
                else:
                    p.unlink(missing_ok=True)
                freed_mb += sz / (1024 * 1024)
            except OSError as exc:
                errors.append({'path': p.relative_to(ROOT).as_posix(), 'error': str(exc)})

    print(json.dumps({
        'mode': 'apply' if args.apply else 'dry_run',
        'active_build_id': plan['active_build_id'],
        'delete_count': len(delete_entries),
        'estimated_mb': round(total_bytes / (1024 * 1024), 2),
        'freed_mb': round(freed_mb, 2) if args.apply else 0.0,
        'kept_sample': plan['keep'],
        'delete_items': delete_entries[:40],
        'errors': errors,
    }, ensure_ascii=False, indent=2))
    return 1 if errors else 0


if __name__ == '__main__':
    raise SystemExit(main())
