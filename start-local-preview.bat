@echo off
setlocal EnableExtensions
REM Локальный запуск: backend (dev) + frontend (build + production-like server)

set "ROOT=%~dp0"

start "Backend" cmd /k ""cd /d "%ROOT%backend" && npm run start:dev""

start "Frontend" cmd /k ""cd /d "%ROOT%frontend" && npm run build && node .output/server/index.mjs""

echo Backend и Frontend запущены в отдельных окнах.
pause
