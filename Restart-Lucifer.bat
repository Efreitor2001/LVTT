@echo off
setlocal
chcp 65001 >nul
where node.exe >nul 2>&1
if errorlevel 1 (
    echo Node.js is missing. Install Node.js 24 first.
    if not defined LVT_NO_PAUSE pause
    exit /b 1
)
node.exe "%~dp0lucifer-virtual-table\scripts\manage-local.mjs" restart %*
set "LVT_EXIT=%ERRORLEVEL%"
if not "%LVT_EXIT%"=="0" if not defined LVT_NO_PAUSE pause
exit /b %LVT_EXIT%
