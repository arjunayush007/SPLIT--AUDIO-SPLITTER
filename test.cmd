@echo off
setlocal
cd /d "%~dp0"
if not exist SPLIT.exe exit /b 1
if not exist .deps mkdir .deps
start "" /wait ".\SPLIT.exe" --test .deps\checks.txt
if errorlevel 1 (
  type .deps\checks.txt
  exit /b 1
)
type .deps\checks.txt
exit /b 0
