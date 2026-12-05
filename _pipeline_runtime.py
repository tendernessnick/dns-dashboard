"""Local pipeline runtime primitives. Importing this module never writes files.

Locks are host-local OS locks, not a distributed coordination mechanism. A lease
is a cooperation boundary for the project's entry points, not authentication.
"""
from __future__ import annotations

import contextlib
import datetime as dt
import errno
import hashlib
import json
import os
from pathlib import Path
import re
import secrets as _secrets
import signal
import stat
import subprocess
import tempfile
import threading
import time


LEASE_ENV = 'DNS_PIPELINE_LEASE'
_ACTIVE = {}
_ACTIVE_GUARD = threading.RLock()


class PipelineRuntimeError(RuntimeError):
    def __init__(self, code, detail=None):
        self.code = str(code)
        self.detail = str(detail or code)
        super().__init__(self.detail)


class PipelineBusy(PipelineRuntimeError):
    def __init__(self, detail='Another pipeline owns this project lock'):
        super().__init__('pipeline_busy', detail)


def _root_key(root):
    return os.path.normcase(str(Path(root).resolve()))


def _try_lock(stream):
    stream.seek(0)
    if os.name == 'nt':
        import msvcrt
        msvcrt.locking(stream.fileno(), msvcrt.LK_NBLCK, 1)
    else:
        import fcntl
        fcntl.flock(stream.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)


def _unlock(stream):
    stream.seek(0)
    if os.name == 'nt':
        import msvcrt
        msvcrt.locking(stream.fileno(), msvcrt.LK_UNLCK, 1)
    else:
        import fcntl
        fcntl.flock(stream.fileno(), fcntl.LOCK_UN)


def _contention(exc):
    return isinstance(exc, BlockingIOError) or exc.errno in (errno.EACCES, errno.EAGAIN, errno.EDEADLK)


def _read_owner(path):
    try:
        with Path(path).open('rb') as source:
            source.seek(1)  # Byte zero is the Windows lock range.
            raw = source.read(16385)
        if len(raw) > 16384:
            return None
        value = json.loads(raw.decode('utf-8'))
        return value if isinstance(value, dict) else None
    except (OSError, ValueError, UnicodeError):
        return None


def _pid_alive(pid):
    if isinstance(pid, bool) or not isinstance(pid, int) or pid <= 0:
        return False
    if os.name == 'nt':
        import ctypes
        from ctypes import wintypes
        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
        kernel.OpenProcess.restype = wintypes.HANDLE
        kernel.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
        kernel.GetExitCodeProcess.restype = wintypes.BOOL
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel.CloseHandle.restype = wintypes.BOOL
        handle = kernel.OpenProcess(0x1000, False, pid)  # QUERY_LIMITED_INFORMATION
        if not handle:
            return False
        try:
            exit_code = wintypes.DWORD()
            return bool(kernel.GetExitCodeProcess(handle, ctypes.byref(exit_code))) and exit_code.value == 259
        finally:
            kernel.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except PermissionError:
        return True
    except (OSError, ValueError):
        return False


def _lock_is_held(path):
    """Probe the OS lock; a leftover metadata file is never proof of ownership."""
    try:
        with Path(path).open('r+b', buffering=0) as probe:
            try:
                _try_lock(probe)
            except OSError as exc:
                return _contention(exc)
            else:
                _unlock(probe)
                return False
    except OSError:
        return False


class PipelineLock:
    """Exclusive project lease, released by closing the file, never by unlinking.

    ``timeout=0`` is non-blocking. The byte-range lock is acquired before owner
    metadata is replaced. A crashed process's metadata is harmless; the next
    owner must acquire the actual OS lock before replacing it.
    """
    def __init__(self, root, timeout=0):
        self.root = Path(root).resolve()
        self.path = self.root / '._pipeline' / 'pipeline.lock'
        self.timeout = max(0.0, float(timeout))
        self.pid = os.getpid()
        self.token = _secrets.token_hex(32)
        self.joined = False
        self._stream = None

    def __enter__(self):
        key = _root_key(self.root)
        with _ACTIVE_GUARD:
            if key in _ACTIVE:
                raise PipelineBusy()
        runtime = self.path.parent
        if runtime.is_symlink() or self.path.is_symlink():
            raise PipelineRuntimeError('unsafe_lock_path')
        runtime.mkdir(parents=True, exist_ok=True)
        if runtime.resolve().parent != self.root:
            raise PipelineRuntimeError('unsafe_lock_path')
        flags = os.O_RDWR | os.O_CREAT | getattr(os, 'O_NOFOLLOW', 0)
        descriptor = os.open(self.path, flags, 0o600)
        os.set_inheritable(descriptor, False)
        self._stream = os.fdopen(descriptor, 'r+b', buffering=0)
        if not stat.S_ISREG(os.fstat(descriptor).st_mode):
            self._stream.close()
            self._stream = None
            raise PipelineRuntimeError('unsafe_lock_path')
        deadline = time.monotonic() + self.timeout
        try:
            while True:
                try:
                    _try_lock(self._stream)
                    break
                except OSError as exc:
                    if not _contention(exc):
                        raise
                    if time.monotonic() >= deadline:
                        raise PipelineBusy() from None
                    time.sleep(min(0.05, max(0.0, deadline - time.monotonic())))
            owner = {'schema_version': 1, 'pid': self.pid, 'token': self.token,
                     'root': str(self.root),
                     'started_at': dt.datetime.now(dt.timezone.utc).isoformat()}
            # Preserve the stable lock byte and the same file object/inode.
            self._stream.seek(0)
            self._stream.write(b'\0')
            self._stream.seek(1)
            self._stream.write(json.dumps(owner, ensure_ascii=False).encode('utf-8'))
            self._stream.truncate()
            os.fsync(self._stream.fileno())
            with _ACTIVE_GUARD:
                _ACTIVE[key] = self
            return self
        except BaseException:
            self._stream.close()
            self._stream = None
            raise

    @property
    def env(self):
        return lease_environment(self)

    def assert_valid(self):
        if self._stream is None or self._stream.closed or self.pid != os.getpid():
            raise PipelineRuntimeError('pipeline_lease_lost')
        return self

    def __exit__(self, exc_type, exc, tb):
        with _ACTIVE_GUARD:
            if _ACTIVE.get(_root_key(self.root)) is self:
                _ACTIVE.pop(_root_key(self.root), None)
        stream, self._stream = self._stream, None
        if stream is not None:
            try:
                _unlock(stream)
            finally:
                stream.close()
        return False


class _JoinedLease:
    def __init__(self, root, owner, local=None):
        self.root = Path(root).resolve()
        self.path = self.root / '._pipeline' / 'pipeline.lock'
        self.pid = int(owner['pid'])
        self.token = owner['token']
        self.joined = True
        self._local = local

    @property
    def env(self):
        return lease_environment(self)

    def assert_valid(self):
        if self._local is not None:
            self._local.assert_valid()
            return self
        owner = _read_owner(self.path)
        if (not owner or owner.get('pid') != self.pid or owner.get('token') != self.token
                or _root_key(owner.get('root', '')) != _root_key(self.root)
                or not _pid_alive(self.pid) or not _lock_is_held(self.path)):
            raise PipelineRuntimeError('pipeline_lease_lost')
        return self


@contextlib.contextmanager
def lease_context(root, allow_join=True):
    """Join a live cooperating owner, or acquire the same project lock.

    Inherited metadata must match an alive owner and an actually-held OS lock.
    A forged/stale environment value never skips lock acquisition silently.
    Child callers should revalidate before writing, via ``assert_valid``.
    """
    root = Path(root).resolve()
    if allow_join:
        with _ACTIVE_GUARD:
            local = _ACTIVE.get(_root_key(root))
        if local is not None:
            local.assert_valid()
            yield _JoinedLease(root, {'pid': local.pid, 'token': local.token}, local)
            return
        inherited = os.environ.get(LEASE_ENV)
        if inherited:
            try:
                owner = json.loads(inherited)
                if (not isinstance(owner, dict) or _root_key(owner.get('root', '')) != _root_key(root)
                        or not isinstance(owner.get('token'), str) or len(owner['token']) != 64
                        or isinstance(owner.get('pid'), bool) or not isinstance(owner.get('pid'), int)):
                    raise ValueError()
                lease = _JoinedLease(root, owner)
                lease.assert_valid()
            except (ValueError, TypeError, KeyError, PipelineRuntimeError):
                raise PipelineRuntimeError('invalid_pipeline_lease') from None
            yield lease
            return
    with PipelineLock(root) as lease:
        yield lease


def lease_environment(lease):
    lease.assert_valid()
    return {LEASE_ENV: json.dumps({'root': str(lease.root), 'pid': lease.pid,
                                  'token': lease.token}, ensure_ascii=False)}


def validate_lease(root):
    """Read-only lease check for cooperating write helpers; never creates a lock."""
    root = Path(root).resolve()
    with _ACTIVE_GUARD:
        local = _ACTIVE.get(_root_key(root))
    if local is not None:
        return local.assert_valid()
    inherited = os.environ.get(LEASE_ENV)
    if not inherited:
        raise PipelineRuntimeError('pipeline_lease_required')
    try:
        owner = json.loads(inherited)
        if not isinstance(owner, dict) or _root_key(owner.get('root', '')) != _root_key(root):
            raise ValueError()
        return _JoinedLease(root, owner).assert_valid()
    except (ValueError, TypeError, KeyError, PipelineRuntimeError):
        raise PipelineRuntimeError('invalid_pipeline_lease') from None


def redact(text, secrets=()):
    """Redact explicit values and common credential-bearing assignments/URLs."""
    value = str(text or '')
    for secret in sorted({str(s) for s in secrets if s is not None and str(s)}, key=len, reverse=True):
        value = value.replace(secret, '[redacted]')
    value = re.sub(r'(?i)(https?://)[^\s/@:]+:[^\s/@]+@', r'\1[redacted]@', value)
    value = re.sub(r'(?i)\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+', r'\1 [redacted]', value)
    keys = r'(?:api[_-]?key|access[_-]?key|client[_-]?secret|key|token|password|passwd|secret|authorization|credential)'
    value = re.sub(r'(?i)([?&]' + keys + r'=)[^\s&#]+', r'\1[redacted]', value)
    value = re.sub(r'(?i)([\"\x27]?' + keys + r'[\"\x27]?\s*[:=]\s*)'
                   r'(?:\"[^\"]*\"|\x27[^\x27]*\x27|[^\s,;}]+)', r'\1[redacted]', value)
    return value


def sha256_file(path):
    digest = hashlib.sha256()
    with Path(path).open('rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def atomic_write_text(path, text):
    """Write/flush then replace one file. An unsuccessful replace keeps old bytes."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', newline='',
                                         prefix='.' + path.name + '.', suffix='.tmp',
                                         dir=path.parent, delete=False) as output:
            temporary = Path(output.name)
            output.write(text)
            output.flush()
            os.fsync(output.fileno())
        os.replace(temporary, path)
        temporary = None
        if os.name != 'nt':
            descriptor = os.open(path.parent, os.O_RDONLY | getattr(os, 'O_DIRECTORY', 0))
            try:
                os.fsync(descriptor)
            finally:
                os.close(descriptor)
    finally:
        if temporary is not None:
            try:
                temporary.unlink(missing_ok=True)
            except OSError:
                pass


def atomic_write_json(path, obj):
    atomic_write_text(path, json.dumps(obj, ensure_ascii=False, indent=2,
                                      sort_keys=True, allow_nan=False) + '\n')


class _WindowsJob:
    """A child is assigned while suspended, so it cannot escape before assignment."""
    def __init__(self):
        import ctypes
        from ctypes import wintypes
        self.ctypes = ctypes
        self.kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        size_t = ctypes.c_size_t

        class BasicLimits(ctypes.Structure):
            _fields_ = [('PerProcessUserTimeLimit', ctypes.c_longlong),
                        ('PerJobUserTimeLimit', ctypes.c_longlong), ('LimitFlags', wintypes.DWORD),
                        ('MinimumWorkingSetSize', size_t), ('MaximumWorkingSetSize', size_t),
                        ('ActiveProcessLimit', wintypes.DWORD), ('Affinity', size_t),
                        ('PriorityClass', wintypes.DWORD), ('SchedulingClass', wintypes.DWORD)]

        class IoCounters(ctypes.Structure):
            _fields_ = [(name, ctypes.c_ulonglong) for name in
                        ('ReadOperationCount', 'WriteOperationCount', 'OtherOperationCount',
                         'ReadTransferCount', 'WriteTransferCount', 'OtherTransferCount')]

        class ExtendedLimits(ctypes.Structure):
            _fields_ = [('BasicLimitInformation', BasicLimits), ('IoInfo', IoCounters),
                        ('ProcessMemoryLimit', size_t), ('JobMemoryLimit', size_t),
                        ('PeakProcessMemoryUsed', size_t), ('PeakJobMemoryUsed', size_t)]

        class Accounting(ctypes.Structure):
            _fields_ = [('TotalUserTime', ctypes.c_longlong), ('TotalKernelTime', ctypes.c_longlong),
                        ('ThisPeriodTotalUserTime', ctypes.c_longlong),
                        ('ThisPeriodTotalKernelTime', ctypes.c_longlong),
                        ('TotalPageFaultCount', wintypes.DWORD), ('TotalProcesses', wintypes.DWORD),
                        ('ActiveProcesses', wintypes.DWORD), ('TotalTerminatedProcesses', wintypes.DWORD)]

        self.Accounting = Accounting
        self.kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
        self.kernel.CreateJobObjectW.restype = wintypes.HANDLE
        self.kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        self.kernel.SetInformationJobObject.restype = wintypes.BOOL
        self.kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        self.kernel.AssignProcessToJobObject.restype = wintypes.BOOL
        self.kernel.QueryInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p,
                                                        wintypes.DWORD, ctypes.c_void_p]
        self.kernel.QueryInformationJobObject.restype = wintypes.BOOL
        self.kernel.TerminateJobObject.argtypes = [wintypes.HANDLE, wintypes.UINT]
        self.kernel.TerminateJobObject.restype = wintypes.BOOL
        self.kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        self.kernel.CloseHandle.restype = wintypes.BOOL
        self.handle = self.kernel.CreateJobObjectW(None, None)
        if not self.handle:
            raise PipelineRuntimeError('process_supervision_unavailable')
        limits = ExtendedLimits()
        limits.BasicLimitInformation.LimitFlags = 0x2000  # KILL_ON_JOB_CLOSE
        if not self.kernel.SetInformationJobObject(self.handle, 9, ctypes.byref(limits), ctypes.sizeof(limits)):
            self.close()
            raise PipelineRuntimeError('process_supervision_unavailable')

    def assign_and_resume(self, process):
        from ctypes import wintypes
        handle = wintypes.HANDLE(int(process._handle))
        if not self.kernel.AssignProcessToJobObject(self.handle, handle):
            raise PipelineRuntimeError('process_supervision_unavailable')
        ntdll = self.ctypes.WinDLL('ntdll')
        resume = ntdll.NtResumeProcess
        resume.argtypes = [wintypes.HANDLE]
        resume.restype = wintypes.LONG
        if resume(handle) < 0:
            raise PipelineRuntimeError('process_resume_failed')

    def active_count(self):
        accounting = self.Accounting()
        if not self.kernel.QueryInformationJobObject(self.handle, 1, self.ctypes.byref(accounting),
                                                    self.ctypes.sizeof(accounting), None):
            raise PipelineRuntimeError('process_supervision_query_failed')
        return accounting.ActiveProcesses

    def stop(self):
        if self.active_count() == 0:
            return True
        if not self.kernel.TerminateJobObject(self.handle, 2):
            return False
        deadline = time.monotonic() + 3.0
        while time.monotonic() < deadline:
            if self.active_count() == 0:
                return True
            time.sleep(0.02)
        return False

    def close(self):
        if self.handle:
            self.kernel.CloseHandle(self.handle)
            self.handle = None


def _stop_group(process):
    if os.name == 'nt':
        raise PipelineRuntimeError('process_supervision_unavailable')
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        return True
    deadline = time.monotonic() + 0.4
    while time.monotonic() < deadline:
        process.poll()
        try:
            os.killpg(process.pid, 0)
        except ProcessLookupError:
            return True
        time.sleep(0.02)
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except ProcessLookupError:
        return True
    deadline = time.monotonic() + 2.0
    while time.monotonic() < deadline:
        process.poll()
        try:
            os.killpg(process.pid, 0)
        except ProcessLookupError:
            return True
        time.sleep(0.02)
    return False


def run_step(name, cmd, *, cwd=None, timeout=1800, env=None, secrets=()):
    """Run a supervised tree and always return a sanitized stage result.

    No command or environment is echoed. A Windows process starts suspended;
    failure to attach the job terminates it before any user code is resumed.
    KeyboardInterrupt is structured as ``interrupted`` after child cleanup.
    """
    started = time.monotonic()
    result = {'name': str(name), 'ok': False, 'status': 'failed', 'returncode': None,
              'elapsed': 0.0, 'timed_out': False, 'children_stopped': True,
              'error_code': None, 'tail': []}
    process = job = None
    output = ''
    child_env = {**os.environ, **(env or {}), 'PYTHONIOENCODING': 'utf-8',
                 'PYTHONDONTWRITEBYTECODE': '1'}
    hidden_values = list(secrets)
    hidden_values.extend(value for key, value in child_env.items()
                         if re.search(r'(?i)(?:API_KEY|TOKEN|PASSWORD|SECRET|CREDENTIAL)', key)
                         and isinstance(value, str) and len(value) >= 6)
    try:
        kwargs = {'cwd': str(cwd) if cwd is not None else None, 'env': child_env,
                  'stdout': subprocess.PIPE, 'stderr': subprocess.STDOUT,
                  'stdin': subprocess.DEVNULL, 'text': True, 'encoding': 'utf-8',
                  'errors': 'replace', 'close_fds': True}
        if os.name == 'nt':
            job = _WindowsJob()
            kwargs['creationflags'] = 0x00000004 | 0x00000200 | 0x08000000
        else:
            kwargs['start_new_session'] = True
        process = subprocess.Popen([str(part) for part in cmd], **kwargs)
        if job is not None:
            job.assign_and_resume(process)
        try:
            output, _ = process.communicate(timeout=timeout)
            result['returncode'] = process.returncode
            result['ok'] = process.returncode == 0
            result['status'] = 'success' if result['ok'] else 'failed'
            if not result['ok']:
                result['error_code'] = 'process_exit_nonzero'
        except subprocess.TimeoutExpired:
            result.update(timed_out=True, error_code='step_timeout', status='timeout')
        except KeyboardInterrupt:
            result.update(error_code='step_interrupted', status='interrupted')
    except KeyboardInterrupt:
        result.update(error_code='step_interrupted', status='interrupted')
    except PipelineRuntimeError as exc:
        result['error_code'] = exc.code
    except Exception as exc:
        result['error_code'] = 'process_start_failed' if process is None else 'step_exception'
        # Exception type is useful without exposing command arguments or env.
        result['tail'] = [type(exc).__name__]
    finally:
        if process is not None:
            try:
                result['children_stopped'] = job.stop() if job is not None else _stop_group(process)
            except Exception:
                result['children_stopped'] = False
            if process.poll() is None:
                try:
                    process.kill()  # Also terminates an unassigned suspended child.
                except OSError:
                    pass
            try:
                captured, _ = process.communicate(timeout=3)
                if captured:
                    output = captured
            except (subprocess.TimeoutExpired, OSError):
                result['children_stopped'] = False
            result['returncode'] = process.poll()
        if job is not None:
            job.close()  # KILL_ON_JOB_CLOSE is an additional owner-death guard.
        if not result['children_stopped']:
            result.update(ok=False, status='failed', error_code='child_cleanup_failed')
        if result['error_code'] is not None:
            result['ok'] = False
        lines = redact(output, hidden_values).strip().splitlines()
        if lines:
            result['tail'] = [line[:1000] for line in lines[-25:]]
        result['elapsed'] = round(time.monotonic() - started, 3)
    return result
