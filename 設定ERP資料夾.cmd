@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
set "PYTHON_CMD=python"
where python >nul 2>&1
if errorlevel 1 set "PYTHON_CMD=py -3"
if "%~1"=="" (
  %PYTHON_CMD% -X utf8 -B scripts\erp_source.py --choose
) else (
  %PYTHON_CMD% -X utf8 -B scripts\erp_source.py --save "%~1"
)
set "RESULT=%ERRORLEVEL%"
if "%RESULT%"=="0" (
  echo.
  echo 目前的 ERP 匯出資料夾
  %PYTHON_CMD% -X utf8 -B scripts\erp_source.py
  echo 設定只會套用在這份專案。要上傳請執行「更新封膜庫存」。
)
pause
exit /b %RESULT%
