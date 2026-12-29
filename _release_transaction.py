"""Immutable static releases and a single atomic local entry selector.

Importing this module performs no I/O. Callers own the full-pipeline lease.
Raw inputs, source code, recovery journals and credentials never enter releases.
"""
import base64
import hashlib
import html
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import tempfile
from datetime import datetime, timezone
from urllib.parse import unquote


PAGE_FILES = ('index.html', 'marketing.html', 'design.html', 'product.html', 'hr.html')
BUNDLE_NAME = '数据看板-单文件版.html'
POINTER_ID = 'dns-release-pointer'
COUNTS = ('registered_item_count', 'onboard_item_count', 'csv_dataset_count',
          'loaded_csv_series_count')
MEDIA_REF = re.compile(r'''(["'])(?:\./)?(媒体/[^\r\n<>]*?)\1''')
CSS_MEDIA_REF = re.compile(r'''url\(\s*["']?((?:\./)?媒体/[^\)"'\r\n]+)''', re.I)


class ReleaseError(RuntimeError):
    def __init__(self, code, message=None):
        self.code = str(code)
        super().__init__(message or self.code)


def _reject_constant(value):
    raise ReleaseError('nonfinite_json_constant')


def _atomic_bytes(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(prefix='.' + path.name + '.', suffix='.tmp',
                                         dir=path.parent, delete=False) as stream:
            tmp = Path(stream.name)
            stream.write(value)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(tmp, path)
        if os.name != 'nt':
            fd = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
    finally:
        if tmp is not None and tmp.exists():
            tmp.unlink()


def _write_json(path, value):
    _atomic_bytes(path, (json.dumps(value, ensure_ascii=False, sort_keys=True, indent=2)
                         + '\n').encode('utf-8'))


def _hash(path):
    result = hashlib.sha256()
    with Path(path).open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            result.update(chunk)
    return result.hexdigest()


def _build_id(value):
    if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]{0,99}', value):
        raise ReleaseError('invalid_build_id')
    return value


def _inside(base, relative):
    if (not isinstance(relative, str) or not relative or '\\' in relative
            or ':' in relative or relative.startswith('/')
            or any(x in ('', '.', '..') for x in relative.split('/'))):
        raise ReleaseError('unsafe_release_path')
    path = Path(base) / Path(*PurePosixPath(relative).parts)
    if not path.resolve().is_relative_to(Path(base).resolve()):
        raise ReleaseError('unsafe_release_path')
    current = Path(base)
    for part in PurePosixPath(relative).parts:
        current = current / part
        if current.is_symlink() or (hasattr(current, 'is_junction') and current.is_junction()):
            raise ReleaseError('release_link_forbidden')
    return path


def _regular_tree(base):
    base = Path(base)
    if base.is_symlink() or (hasattr(base, 'is_junction') and base.is_junction()):
        raise ReleaseError('release_link_forbidden')
    found, folded = {}, set()
    for path in sorted(base.rglob('*')):
        rel = path.relative_to(base).as_posix()
        _inside(base, rel)
        if path.is_file():
            if rel.casefold() in folded:
                raise ReleaseError('release_case_collision')
            folded.add(rel.casefold())
            found[rel] = path
    return found


def _excluded(name):
    lower = name.casefold()
    return (lower.startswith(('_keys.', '.env', '.pipeline', '.媒体_stage_'))
            or lower in {'__pycache__', '.git', '.venv', 'node_modules', '媒体',
                         '._pipeline', '发布产物', '_迁移打包'}
            or lower.endswith(('.pyc', '.tmp', '.lock', '.part', '.pem', '.p12', '.pfx')))


def _copy_tree(source, target, predicate=None):
    source, target = Path(source), Path(target)
    for path in sorted(source.rglob('*')):
        relative = path.relative_to(source)
        if any(_excluded(part) for part in relative.parts):
            continue
        if path.is_symlink() or (hasattr(path, 'is_junction') and path.is_junction()):
            raise ReleaseError('input_link_forbidden')
        if not path.is_file() or (predicate is not None and not predicate(relative)):
            continue
        destination = target / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(path, destination)


def prepare_workspace(root, build_id):
    """Copy required local source/input only; never imports or executes source."""
    root = Path(root).resolve()
    work = root / '._pipeline' / 'work' / _build_id(build_id)
    work.mkdir(parents=True, exist_ok=False)
    board = root / '看板'
    # 分析治理.py、衍生分析.py 与生成器一起复制。仅复制四份分析配置与专题数据，不带研究稿。
    analytics_files = {'指标.json', '规则.json', '事件与主题.json', '部门导读.json', '专题模块.json'}

    # 工作区只接收经批准的静态渲染资源和已脱敏资料。隔离原件、客户端、模型和质检脚本。
    # 文件路径由同一份有序清单提供。只解析 JSON，不加载目标目录中的 Python 代码。
    research_files = {k: set() for k in ('经营分析', '经营核查', '产品验证', '运营工具', '报告研读', '预测复盘', '选型线索')}
    if (board / '经营工作台.py').is_file():
        manifest = board / '工作台资源.json'
        if not manifest.is_file() or manifest.is_symlink() or manifest.resolve() != manifest.absolute():
            raise ValueError('缺少受控的工作台资源清单')
        spec = json.loads(manifest.read_text(encoding='utf-8-sig'))
        if spec.get('版本') != 1 or not spec.get('分组'):
            raise ValueError('工作台资源清单版本或分组错误')
        for part in spec['分组']:
            for kind, suffix in [('脚本', '.js'), ('样式', '.css')]:
                for path in part[kind]:
                    group, sep, name = path.partition('/')
                    if (not sep or group not in research_files or not re.fullmatch(r'[\w-]+\.' + suffix[1:], name)
                            or name in research_files[group] or not (board / path).is_file()):
                        raise ValueError('工作台资源缺失、重复或路径不允许：' + path)
                    research_files[group].add(name)
    research_data = {'海外渠道.json', '同业报告.json', '海运天气.json', '智联招聘.json', '智联关联.json',
                     '自有品牌.json', '选型证据.json', '竞品销售.json', 'BOSS历史岗位.json', '五类市场.json', '美站聚焦决策.json', '物流气象.json'}

    def board_source(rel):
        if rel.parts[0] in research_files:
            if rel.parts[:2] == ('经营分析', '资料'):
                return len(rel.parts) == 3 and rel.name in research_data
            return len(rel.parts) == 2 and rel.name in research_files[rel.parts[0]]
        if rel.parts[0] == '分析配置':
            return len(rel.parts) == 2 and rel.name in analytics_files
        if len(rel.parts) > 1 and rel.parts[0] not in {'品牌', '模块', '渲染器'}:
            return False
        return (rel.as_posix() == '看板骨架.html' or
                rel.suffix.lower() in {'.py', '.js', '.css', '.json', '.csv', '.png', '.jpg', '.svg', '.webp'}
                and rel.name.casefold() != 'data.js')
    _copy_tree(board, work / '看板', board_source)
    # 空目录也代表已启用，不能因缺配置而悄然切回旧版。
    if (board / '分析配置').is_dir():
        (work / '看板' / '分析配置').mkdir(parents=True, exist_ok=True)
    data = root / '看板数据固化'
    allowed_dirs = {'CSV数据', '资讯数据', '图文数据', '源文件', '采集脚本'}
    def data_source(rel):
        return ((len(rel.parts) == 1 and rel.suffix.lower() in {'.csv', '.json'})
                or (len(rel.parts) > 1 and rel.parts[0] in allowed_dirs))
    _copy_tree(data, work / '看板数据固化', data_source)
    return work


def _page_files(pages=None):
    values = PAGE_FILES if pages is None else [p['文件'] if isinstance(p, dict) else p for p in pages]
    values = tuple(values)
    if not values or 'index.html' not in values:
        raise ReleaseError('invalid_page_list')
    for value in values:
        if not isinstance(value, str) or not re.fullmatch(r'[A-Za-z][A-Za-z0-9_-]*\.html', value):
            raise ReleaseError('invalid_page_list')
    if len({x.casefold() for x in values}) != len(values):
        raise ReleaseError('invalid_page_list')
    return values


def stage_release(work_board, staging_dir, pages=None):
    """Materialize only deliverable files. Destination must not already exist."""
    work_board, staging_dir = Path(work_board), Path(staging_dir)
    files = _page_files(pages)
    staging_dir.mkdir(parents=True, exist_ok=False)
    for name in ('data.js', *files, BUNDLE_NAME):
        source = _inside(work_board, name)
        if not source.is_file():
            raise ReleaseError('artifact_missing', name)
        shutil.copy2(source, staging_dir / name)
    media = work_board / '媒体'
    if media.exists():
        for rel, source in _regular_tree(media).items():
            target = staging_dir / '媒体' / rel
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
    return staging_dir


def parse_data_snapshot(board_dir):
    source = (Path(board_dir) / 'data.js').read_text(encoding='utf-8')
    match = re.search(r'const\s+DDATA\s*=\s*(\{.*?\});\s*DDATA\._news\s*=', source, re.S)
    if not match:
        raise ReleaseError('data_js_invalid')
    try:
        data = json.loads(match.group(1), parse_constant=_reject_constant)
    except (ValueError, TypeError):
        raise ReleaseError('data_js_invalid') from None
    return data.get('_snapshot'), data


def create_manifest(board_dir, snapshot, degraded_reasons=(), gate_level=None):
    board_dir = Path(board_dir)
    if not isinstance(snapshot, dict):
        raise ReleaseError('snapshot_missing')
    result = {key: snapshot.get(key) for key in ('schema_version', 'build_id', 'generated_at',
                                                'as_of', 'data_as_of', 'counts')}
    result['gate_level'] = gate_level or snapshot.get('gate_level') or 'pass'
    result['degraded_reasons'] = list(degraded_reasons)
    result['files_sha256'] = {name: _hash(path) for name, path in _regular_tree(board_dir).items()
                              if name != 'manifest.json'}
    _validate_manifest(result)
    _write_json(board_dir / 'manifest.json', result)
    return result


def _validate_manifest(manifest):
    required = {'schema_version', 'build_id', 'generated_at', 'as_of', 'data_as_of',
                'counts', 'files_sha256', 'gate_level', 'degraded_reasons'}
    if not isinstance(manifest, dict) or required != manifest.keys():
        raise ReleaseError('manifest_schema_invalid')
    if type(manifest['schema_version']) is not int or manifest['schema_version'] != 1:
        raise ReleaseError('manifest_schema_invalid')
    _build_id(manifest['build_id'])
    try:
        generated = datetime.fromisoformat(manifest['generated_at'].replace('Z', '+00:00'))
        if generated.utcoffset() is None:
            raise ValueError()
        from datetime import timedelta
        as_of = generated.astimezone(timezone(timedelta(hours=8))).date().isoformat()
        if as_of != manifest['as_of']:
            raise ValueError()
        if manifest['data_as_of'] is not None:
            from datetime import date
            if date.fromisoformat(manifest['data_as_of']).isoformat() > as_of:
                raise ValueError()
    except (ValueError, TypeError, AttributeError):
        raise ReleaseError('manifest_clock_invalid') from None
    counts = manifest['counts']
    if not isinstance(counts, dict) or set(counts) != set(COUNTS):
        raise ReleaseError('manifest_counts_invalid')
    if any(type(counts[key]) is not int or counts[key] < 0 for key in COUNTS):
        raise ReleaseError('manifest_counts_invalid')
    if (counts['onboard_item_count'] > counts['registered_item_count']
            or counts['loaded_csv_series_count'] > counts['csv_dataset_count']
            or counts['csv_dataset_count'] > counts['registered_item_count']):
        raise ReleaseError('manifest_counts_invalid')
    if manifest['gate_level'] not in {'pass', 'degraded', 'blocked'}:
        raise ReleaseError('manifest_gate_invalid')
    if not isinstance(manifest['degraded_reasons'], list):
        raise ReleaseError('manifest_reasons_invalid')
    for reason in manifest['degraded_reasons']:
        if (not isinstance(reason, dict) or
                not {'code', 'message', 'pids', 'scopes', 'retained_from_build_id'} <= reason.keys() or
                not isinstance(reason['code'], str) or not isinstance(reason['message'], str) or
                not isinstance(reason['pids'], list) or not isinstance(reason['scopes'], list) or
                not all(isinstance(x, str) for x in reason['pids'] + reason['scopes']) or
                reason['retained_from_build_id'] is not None and not isinstance(reason['retained_from_build_id'], str)):
            raise ReleaseError('manifest_reasons_invalid')
    hashes = manifest['files_sha256']
    if (not isinstance(hashes, dict) or not hashes or 'manifest.json' in hashes or
            any(not isinstance(value, str) or not re.fullmatch(r'[0-9a-f]{64}', value) for value in hashes.values())):
        raise ReleaseError('manifest_hashes_invalid')
    if len({x.casefold() for x in hashes}) != len(hashes):
        raise ReleaseError('release_case_collision')


def _inline_expected(source, board_dir):
    def uri(relative):
        relative = relative.removeprefix('./')
        path = _inside(board_dir, relative)
        if not path.is_file():
            path = _inside(board_dir, unquote(relative))
        if not path.is_file():
            raise ReleaseError('media_missing')
        import mimetypes
        mime = mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
        return 'data:' + mime + ';base64,' + base64.b64encode(path.read_bytes()).decode('ascii')
    quoted = re.compile(r'''(["'])((?:\./)?媒体/[^\r\n<>]*?)\1''')
    source = quoted.sub(lambda m: m[1] + uri(m[2]) + m[1], source)
    css = re.compile(r'''(url\(\s*)((?:\./)?媒体/[^\)'"\r\n]+)(\s*\))''', re.I)
    return css.sub(lambda m: m[1] + uri(m[2].rstrip()) + m[3], source)


def validate_release(board_dir, expected_pages=None):
    """Read-only exact hash, closure, snapshot and offline payload validation."""
    board_dir = Path(board_dir).resolve()
    actual = _regular_tree(board_dir)
    try:
        manifest = json.loads((board_dir / 'manifest.json').read_text(encoding='utf-8'), parse_constant=_reject_constant)
    except (OSError, ValueError):
        raise ReleaseError('manifest_missing_or_invalid') from None
    _validate_manifest(manifest)
    hashes = manifest['files_sha256']
    if set(actual) - {'manifest.json'} != set(hashes):
        raise ReleaseError('manifest_file_set_mismatch')
    pages = _page_files(expected_pages)
    required = {'data.js', BUNDLE_NAME, *pages}
    if not required <= hashes.keys():
        raise ReleaseError('artifact_missing')
    for name, digest in hashes.items():
        path = _inside(board_dir, name)
        if name not in required and not name.startswith('媒体/'):
            raise ReleaseError('artifact_not_allowlisted')
        if _hash(path) != digest:
            raise ReleaseError('artifact_hash_mismatch', name)
    snapshot, data = parse_data_snapshot(board_dir)
    if not isinstance(snapshot, dict):
        raise ReleaseError('snapshot_missing')
    if len([key for key in data if re.fullmatch(r'P\d+', key)]) != manifest['counts']['loaded_csv_series_count']:
        raise ReleaseError('loaded_series_count_mismatch')
    for key in ('schema_version', 'build_id', 'generated_at', 'as_of', 'data_as_of', 'counts', 'gate_level'):
        if snapshot.get(key) != manifest.get(key):
            raise ReleaseError('manifest_snapshot_mismatch', key)
    data_source = (board_dir / 'data.js').read_text(encoding='utf-8')
    page_sources = {}
    for name in pages:
        source = (board_dir / name).read_text(encoding='utf-8')
        if len(source.encode('utf-8')) < 4096 or '<!doctype html>' not in source[:200].lower():
            raise ReleaseError('page_invalid', name)
        if len(re.findall(r'<script\b[^>]*\bsrc=["\'](?:\./)?data\.js["\']', source, re.I)) != 1:
            raise ReleaseError('page_data_script_invalid', name)
        page_sources[name] = source
    for source in [data_source, *page_sources.values()]:
        for relative in set([item[1] for item in MEDIA_REF.findall(source)] + CSS_MEDIA_REF.findall(source)):
            path = _inside(board_dir, relative.removeprefix('./'))
            if not path.is_file():
                path = _inside(board_dir, unquote(relative.removeprefix('./')))
            if not path.is_file():
                raise ReleaseError('media_missing')
    for name, path in actual.items():
        if name.startswith('媒体/'):
            try:
                from PIL import Image
                with Image.open(path) as image:
                    image.verify()
            except Exception as exc:
                raise ReleaseError('media_decode_failed', type(exc).__name__) from None
    bundle = (board_dir / BUNDLE_NAME).read_text(encoding='utf-8')
    if (len(bundle.encode('utf-8')) < 100 * 1024 or '<!doctype html>' not in bundle[:200].lower()
            or 'postMessage' in bundle):
        raise ReleaseError('bundle_invalid')
    match = re.search(r'<script type="application/json" id="dashboard-bundle">(.*?)</script>', bundle, re.S)
    try:
        payload = json.loads(match.group(1)) if match else None
        embedded_data = base64.b64decode(payload['data'], validate=True).decode('utf-8')
        expected_data = _inline_expected(data_source, board_dir)
        expected_data = re.sub(r'</script', lambda m: '<\\/' + m[0][2:], expected_data, flags=re.I)
        if embedded_data != expected_data:
            raise ValueError()
        embedded = payload['pages']
        if len(embedded) != len(pages):
            raise ValueError()
        ids = set()
        decoded_pages = []
        for page in embedded:
            if page['id'] in ids:
                raise ValueError()
            ids.add(page['id'])
            decoded_pages.append(base64.b64decode(page['html'], validate=True).decode('utf-8'))
        if payload['default'] not in ids or sorted(decoded_pages) != sorted(_inline_expected(s, board_dir) for s in page_sources.values()):
            raise ValueError()
    except (ValueError, TypeError, KeyError, UnicodeError, AttributeError):
        raise ReleaseError('bundle_payload_mismatch') from None
    return manifest


def _pointer_html(pointer):
    encoded = json.dumps(pointer, ensure_ascii=False, sort_keys=True).replace('<', '\\u003c')
    return ('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
            '<title>DNS 数据看板</title></head><body>'
            '<script type="application/json" id="' + POINTER_ID + '">' + encoded + '</script>'
            '<script>(function(){var p=JSON.parse(document.getElementById("' + POINTER_ID + '").textContent);'
            'var q=new URLSearchParams(location.search),n=q.get("department")||"strategy";'
            'var m={strategy:"index.html",marketing:"marketing.html",design:"design.html",product:"product.html",hr:"hr.html"};'
            'q.delete("department");var qs=q.toString();'
            'location.replace(p.relative_release+"/"+(m[n]||m.strategy)+(qs?"?"+qs:"")+location.hash)})();</script>'
            '<noscript><a href="' + html.escape(pointer['relative_release'] + '/index.html', quote=True)
            + '">打开数据看板</a></noscript></body></html>\n')


def read_active(root):
    root = Path(root).resolve()
    entry = root / '发布产物' / 'index.html'
    if not entry.exists():
        return None
    if entry.is_symlink():
        raise ReleaseError('release_link_forbidden')
    match = re.search(r'<script type="application/json" id="' + POINTER_ID + r'">(.*?)</script>',
                      entry.read_text(encoding='utf-8'), re.S)
    try:
        pointer = json.loads(match.group(1)) if match else None
        build_id = _build_id(pointer['build_id'])
        if pointer['relative_release'] != 'releases/' + build_id:
            raise ValueError()
        release = _inside(root / '发布产物', pointer['relative_release'])
        if not re.fullmatch(r'[0-9a-f]{64}', pointer['manifest_sha256']):
            raise ValueError()
        if _hash(release / 'manifest.json') != pointer['manifest_sha256']:
            raise ValueError()
    except (ValueError, TypeError, KeyError, OSError):
        raise ReleaseError('active_pointer_invalid') from None
    return dict(pointer, release_dir=str(release))


def _journal(root, build_id):
    return Path(root) / '._pipeline' / 'runs' / ('release-' + _build_id(build_id) + '.json')


def _switch(root, release, build_id, event_id=None):
    root, release = Path(root).resolve(), Path(release).resolve()
    manifest = validate_release(release)
    if manifest['build_id'] != build_id or manifest['gate_level'] == 'blocked':
        raise ReleaseError('release_not_activatable')
    entry = root / '发布产物' / 'index.html'
    previous = entry.read_bytes() if entry.exists() else None
    previous_pointer = read_active(root)
    pointer = {'build_id': build_id, 'relative_release': 'releases/' + build_id,
               'manifest_sha256': _hash(release / 'manifest.json')}
    path = _journal(root, event_id or build_id)
    journal = {'schema_version': 1, 'state': 'PREPARED', 'build_id': build_id,
               'previous_entry_b64': base64.b64encode(previous).decode('ascii') if previous is not None else None,
               'previous_build_id': previous_pointer['build_id'] if previous_pointer else None,
               'pointer': pointer}
    _write_json(path, journal)
    try:
        journal['state'] = 'ACTIVATING'
        _write_json(path, journal)
        _atomic_bytes(entry, _pointer_html(pointer).encode('utf-8'))
        if read_active(root)['build_id'] != build_id:
            raise ReleaseError('activation_readback_failed')
        journal['state'] = 'COMMITTED'
        _write_json(path, journal)
    except Exception as exc:
        try:
            if previous is None:
                # Only remove an entry proven to be this uncommitted attempt.
                if entry.exists() and read_active(root)['build_id'] == build_id:
                    entry.unlink()
            else:
                _atomic_bytes(entry, previous)
                if entry.read_bytes() != previous:
                    raise ReleaseError('rollback_readback_failed')
            journal['state'] = 'ROLLED_BACK'
            _write_json(path, journal)
        except Exception:
            journal['state'] = 'RECOVERY_REQUIRED'
            try:
                _write_json(path, journal)
            except Exception:
                pass
            raise ReleaseError('release_recovery_required') from exc
        raise ReleaseError('activation_failed') from exc
    return {'build_id': build_id, 'active_build_id': build_id, 'activation': 'activated',
            'previous_build_id': journal['previous_build_id'], 'release_dir': str(release),
            'journal': str(path), 'gate_level': manifest['gate_level']}


def activate_release(root, staging_dir, build_id):
    root = Path(root).resolve()
    build_id = _build_id(build_id)
    staging = Path(staging_dir).resolve()
    private_stage = (root / '._pipeline' / 'staging').resolve()
    if not staging.is_relative_to(private_stage) or staging == private_stage:
        raise ReleaseError('staging_outside_runtime')
    manifest = validate_release(staging)
    if manifest['build_id'] != build_id or manifest['gate_level'] == 'blocked':
        raise ReleaseError('release_not_activatable')
    release = root / '发布产物' / 'releases' / build_id
    release.parent.mkdir(parents=True, exist_ok=True)
    if release.exists():
        raise ReleaseError('release_already_exists')
    os.rename(staging, release)  # Same volume, destination does not exist.
    return _switch(root, release, build_id)


def rollback_to(root, build_id):
    root = Path(root).resolve()
    build_id = _build_id(build_id)
    release = _inside(root / '发布产物', 'releases/' + build_id)
    result = _switch(root, release, build_id,
                     event_id='rollback-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    result['activation'] = 'restored_previous'
    return result


def restore_activation(root, journal_path):
    """Restore a just-activated entry if required pipeline finalization failed."""
    root = Path(root).resolve()
    path = Path(journal_path).resolve()
    expected_parent = (root / '._pipeline' / 'runs').resolve()
    if path.parent != expected_parent or path.is_symlink():
        raise ReleaseError('unsafe_recovery_journal')
    journal = json.loads(path.read_text(encoding='utf-8'))
    active = read_active(root)
    if active and active['build_id'] not in {journal['build_id'], journal.get('previous_build_id')}:
        raise ReleaseError('recovery_target_drift')
    entry = root / '发布产物' / 'index.html'
    previous = journal.get('previous_entry_b64')
    try:
        if previous is None:
            if entry.exists():
                entry.unlink()
            restored = None
        else:
            raw = base64.b64decode(previous, validate=True)
            _atomic_bytes(entry, raw)
            restored = read_active(root)
            if (restored or {}).get('build_id') != journal.get('previous_build_id'):
                raise ReleaseError('rollback_readback_failed')
        journal['state'] = 'ROLLED_BACK'
        _write_json(path, journal)
    except Exception as exc:
        journal['state'] = 'RECOVERY_REQUIRED'
        try:
            _write_json(path, journal)
        except Exception:
            pass
        raise ReleaseError('release_recovery_required') from exc
    return {'activation': 'restored_previous' if restored else 'kept_previous',
            'active_build_id': restored['build_id'] if restored else None}


def recover_release(root):
    root = Path(root).resolve()
    recovered = []
    runs = root / '._pipeline' / 'runs'
    if not runs.exists():
        return {'recovered': []}
    for path in sorted(runs.glob('release-*.json')):
        try:
            journal = json.loads(path.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            raise ReleaseError('recovery_journal_invalid') from None
        if journal.get('state') in {'PREPARED', 'ACTIVATING', 'RECOVERY_REQUIRED'}:
            result = restore_activation(root, path)
            recovered.append({'journal': path.name, **result})
    return {'recovered': recovered}
