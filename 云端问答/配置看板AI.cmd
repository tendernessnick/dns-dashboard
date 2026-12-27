@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
python -B -X utf8 "配置智谱.py"
if errorlevel 1 pause
endlocal
