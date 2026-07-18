@echo off
setlocal EnableExtensions

REM Запуск из корня проекта, даже если батник вызван не из этой папки
set "ROOT=%~dp0"
cd /d "%ROOT%"

echo [local-dev] Project root: %ROOT%

REM Запуск бэкенда
start "Backend" cmd /k ""cd /d "%ROOT%backend" && npm run start:dev""

REM Запуск фронтенда
start "Frontend" cmd /k ""cd /d "%ROOT%frontend" && npm run dev""

echo [local-dev] Backend + Frontend started in separate windows.
pause
