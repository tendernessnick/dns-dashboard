@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
set "P0_ROOT=%~dp0.."
set "P0_PY="
:scan
if "%~1"=="" goto selected
if /I "%~1"=="--python" (
  set "P0_PY=%~2"
  goto selected
)
set "P0_ARG=%~1"
if /I "%P0_ARG:~0,9%"=="--python=" (
  set "P0_PY=%P0_ARG:~9%"
  goto selected
)
shift
goto scan
:selected
if not defined P0_PY if defined DNS_PYTHON set "P0_PY=%DNS_PYTHON%"
if not defined P0_PY if exist "%P0_ROOT%\.venv\Scripts\python.exe" set "P0_PY=%P0_ROOT%\.venv\Scripts\python.exe"
if not defined P0_PY set "P0_PY=python"
"%P0_PY%" -B -X utf8 "%P0_ROOT%\run_pipeline.py" run --mode due %*
set "P0_CODE=%ERRORLEVEL%"
echo 流水线退出码：%P0_CODE% （0通过 / 1降级 / 2阻断）。最新正式入口见运行报告。
exit /b %P0_CODE%
