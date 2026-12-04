@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
chcp 65001 >nul
title Lockdown Survival - local server
set "OPEN_BROWSER=1"
if /i "%~1"=="--no-open" set "OPEN_BROWSER=0"

echo ============================================
echo   Lockdown Survival - local dev server
echo ============================================
echo.

rem --- 1. check node ---
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js not found. Please install Node.js 20.19+ from https://nodejs.org
    pause
    exit /b 1
)
node -e "const [major,minor]=process.versions.node.split('.').map(Number);if(major<20||major===20&&minor<19||major===21||major===22&&minor<12)process.exit(1)"
if errorlevel 1 (
    echo [ERROR] Node.js 20.19+ or 22.12+ is required.
    node --version
    pause
    exit /b 1
)

rem --- 2. install dependencies if missing or incomplete ---
if not exist "node_modules\.bin\vite.cmd" (
    echo [INFO] First run: installing dependencies ^(npm ci^)...
    call npm ci --no-audit --no-fund
    if errorlevel 1 (
        echo [ERROR] npm ci failed.
        pause
        exit /b 1
    )
)

rem --- 3. find a free port, starting from 5173 ---
set "BASE_PORT=5173"
set "MAX_TRY=20"
set "PORT="
for /l %%i in (0,1,%MAX_TRY%) do (
    set /a "CANDIDATE=%BASE_PORT%+%%i"
    netstat -ano | findstr /r /c:":!CANDIDATE! .*LISTENING" >nul
    if errorlevel 1 (
        if not defined PORT set "PORT=!CANDIDATE!"
    )
)

if not defined PORT (
    echo [ERROR] Ports %BASE_PORT%~%BASE_PORT%+%MAX_TRY% are all in use.
    pause
    exit /b 1
)

if not "%PORT%"=="%BASE_PORT%" (
    echo [INFO] Port %BASE_PORT% is in use, switched to port %PORT%.
) else (
    echo [INFO] Using default port %PORT%.
)

rem --- 4. start dev server ---
echo [INFO] Starting Vite dev server at http://127.0.0.1:%PORT%/
echo [INFO] Press Ctrl+C in this window to stop the server.
echo.
if "%OPEN_BROWSER%"=="1" (
    start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$url='http://127.0.0.1:%PORT%/'; for($i=0; $i -lt 60; $i++){ try { Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 1 ^| Out-Null; Start-Process $url; exit 0 } catch { Start-Sleep -Milliseconds 500 } }; exit 1"
)
call npm run dev -- --port %PORT% --strictPort

if errorlevel 1 echo [ERROR] The local server stopped unexpectedly.
pause
