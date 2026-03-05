@echo off
setlocal EnableExtensions EnableDelayedExpansion

REM Запуск из корня проекта, даже если батник вызван не из этой папки
set "ROOT=%~dp0"
cd /d "%ROOT%"

echo [local-dev] Project root: %ROOT%

REM Освобождаем порты backend/frontend, если заняты старыми процессами
for %%P in (4000 3000) do (
	for /f "tokens=5" %%A in ('netstat -ano ^| findstr /R /C:":%%P .*LISTENING"') do (
		echo [local-dev] Killing PID %%A on port %%P
		taskkill /PID %%A /F >nul 2>&1
	)
)

REM Запуск бэкенда
start "Backend" cmd /k ""cd /d "%ROOT%backend" && npm run start:dev""

REM Запуск фронтенда
start "Frontend" cmd /k ""cd /d "%ROOT%frontend" && npm run dev""

echo [local-dev] Backend + Frontend started in separate windows.
pause
