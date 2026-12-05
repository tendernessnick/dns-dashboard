#!/usr/bin/env bash
# Thin wrapper only; all writing stages and gate decisions belong to run_pipeline.
set -u
P0_ROOT="$(cd -- "$(dirname -- "$0")/.." && pwd)" || exit 2
P0_PY=""
P0_NEXT=0
for P0_ARG in "$@"; do
  if [ "$P0_NEXT" -eq 1 ]; then P0_PY="$P0_ARG"; break; fi
  case "$P0_ARG" in
    --python) P0_NEXT=1 ;;
    --python=*) P0_PY="${P0_ARG#--python=}"; break ;;
  esac
done
if [ -z "$P0_PY" ]; then P0_PY="${DNS_PYTHON:-}"; fi
if [ -z "$P0_PY" ] && [ -x "$P0_ROOT/.venv/bin/python" ]; then P0_PY="$P0_ROOT/.venv/bin/python"; fi
if [ -z "$P0_PY" ]; then P0_PY="$(command -v python3 || true)"; fi
if [ -z "$P0_PY" ]; then echo '未找到Python；退出码2。' >&2; exit 2; fi
exec "$P0_PY" -B -X utf8 "$P0_ROOT/run_pipeline.py" run --mode due "$@"
