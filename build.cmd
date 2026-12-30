@echo off
setlocal
cd /d "%~dp0"
call restore.cmd %1
if errorlevel 1 exit /b 1
set "fx=%windir%\Microsoft.NET\Framework64\v4.0.30319"
"%fx%\csc.exe" /nologo /codepage:65001 /target:winexe /win32icon:SPLIT.ico /out:SPLIT.exe /lib:"%fx%\WPF" /r:System.Web.dll,System.Web.Extensions.dll,PresentationCore.dll,PresentationFramework.dll,WindowsBase.dll,System.Xaml.dll,netstandard.dll,NAudio.Wasapi.dll,NAudio.Core.dll /resource:src\Main.xaml,Main.xaml /resource:src\Browser.xaml,Browser.xaml src\*.cs
if errorlevel 1 exit /b 1
if /i not "%~1"=="installer" exit /b 0
if not exist dist mkdir dist
.deps\wix\tools\candle.exe -nologo src\Installer.wxs -out .deps\Installer.wixobj
if errorlevel 1 exit /b 1
rem ICE91 concerns per-machine deployment. SPLIT is intentionally per-user.
.deps\wix\tools\light.exe -nologo -sw1076 -spdb .deps\Installer.wixobj -out dist\SPLIT-Setup-1.0.0.msi
exit /b %errorlevel%
