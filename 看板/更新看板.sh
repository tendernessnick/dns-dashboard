#!/bin/bash
# 一键更新看板数据：全量采集 + 评测图文同步(P91) + 重写 data.js（页面壳不动）
# macOS 版，与 更新看板.bat 等价（Windows 继续用 .bat）
# 改卡片配置(模块/*.json)/布局.csv/渲染器后才需要另跑 生成看板.py 重建页面壳
# v18.9：逐步检查退出码——采集失败不再打印"完成"误导（最终以run_all汇总与data.js行为准）
set -u
cd "$(dirname "$0")" || exit 1

# Python 选择：DNS_PYTHON 环境变量 > miniforge myenv1（项目已验证组合 3.12.14）> 项目根 .venv > PATH 里的 python3
ROOT="$(cd .. && pwd)"
MYENV="$HOME/miniforge3/envs/myenv1/bin/python"
if [ -n "${DNS_PYTHON:-}" ] && [ -x "${DNS_PYTHON:-}" ]; then
  PY="$DNS_PYTHON"
elif [ -x "$MYENV" ]; then
  PY="$MYENV"
elif [ -x "$ROOT/.venv/bin/python" ]; then
  PY="$ROOT/.venv/bin/python"
else
  PY="$(command -v python3 || true)"
fi
if [ -z "$PY" ]; then
  echo "[错误] 未找到 python3（可设 DNS_PYTHON、建 miniforge myenv1，或在项目根 python3 -m venv .venv）"
  exit 1
fi

echo "==== 1/3 采集数据（约5-8分钟） ===="
( cd "../看板数据固化/采集脚本" && "$PY" run_all.py ) \
  || echo "[警告] run_all 退出码非0，请查看上方汇总中的失败词条"

echo "==== 2/3 同步评测图文（P91，源：标准化任务每日评测） ===="
( cd "../看板数据固化/图文数据/我爱音频网评测" && "$PY" 同步构建.py ) \
  || echo "[警告] 同步构建失败（备用通道，主脚本采集不受影响）"

echo "==== 3/3 重写 data.js ===="
if "$PY" 生成数据.py; then
  echo "==== 完成：刷新浏览器即可看到最新数据 ===="
else
  echo "[错误] data.js 生成失败，看板数据未更新！"
  exit 1
fi
