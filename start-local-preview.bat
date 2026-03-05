@echo off
REM Локальный запуск: backend (dev) + frontend (build + production-like server)

start "Backend" cmd /k "cd backend && npm run start:dev"

start "Frontend" cmd /k "cd frontend && npm run build && node .output/server/index.mjs"

echo Backend и Frontend запущены в отдельных окнах.
pause
