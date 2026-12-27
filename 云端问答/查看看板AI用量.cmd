@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
python -B -X utf8 "查看用量.py"
pause
endlocal
