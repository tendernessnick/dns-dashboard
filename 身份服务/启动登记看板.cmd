@echo off
setlocal
chcp 65001 >nul
pushd "%~dp0"
if defined DNS_PYTHON (
  "%DNS_PYTHON%" -B -X utf8 "服务.py" --open
) else (
  where python.exe >nul 2>nul
  if errorlevel 1 (
    py -3 -B -X utf8 "服务.py" --open
  ) else (
    python.exe -B -X utf8 "服务.py" --open
  )
)
if errorlevel 1 pause
popd
endlocal
