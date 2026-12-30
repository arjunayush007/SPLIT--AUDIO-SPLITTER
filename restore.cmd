@echo off
setlocal
cd /d "%~dp0"
if not exist .deps mkdir .deps
call :fetch naudio.core 2.2.1 794645DBFD30E4880663D52D9D9224D55C301FA54228FF623C95D572C7887347
if errorlevel 1 exit /b 1
call :fetch naudio.wasapi 2.2.1 C8396B8DBAB86A2619EDFD9158BEAF18C21CB86677099B5594950FD8651B9D1A
if errorlevel 1 exit /b 1
if /i "%~1"=="installer" (
  call :fetch wix 3.14.1 15D50463C73DCE31FBEA5440AC33AF47E92D54D4188166D207E9E39577B8FE0F
  if errorlevel 1 exit /b 1
)
exit /b 0

:fetch
set "pkg=.deps\%1.%2.nupkg"
if not exist "%pkg%" (
  curl.exe -fsSL --retry 2 "https://api.nuget.org/v3-flatcontainer/%1/%2/%1.%2.nupkg" -o "%pkg%"
  if errorlevel 1 exit /b 1
)
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $sum=[Security.Cryptography.SHA256]::Create().ComputeHash([IO.File]::ReadAllBytes($env:pkg)); if([BitConverter]::ToString($sum).Replace('-','') -ne '%3'){exit 1}"
if errorlevel 1 (
  echo Package verification failed. Remove %pkg% before retrying.
  exit /b 1
)
if /i "%1"=="wix" (
  if not exist .deps\wix mkdir .deps\wix
  tar.exe -xf "%pkg%" -C .deps\wix
  if errorlevel 1 exit /b 1
) else (
  tar.exe -xf "%pkg%" -C .deps lib/netstandard2.0
  if errorlevel 1 exit /b 1
  copy /y ".deps\lib\netstandard2.0\%1.dll" ".\%1.dll" >nul
  if errorlevel 1 exit /b 1
)
exit /b 0
