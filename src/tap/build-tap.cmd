@echo off
rem ---------------------------------------------------------------------------
rem Build the Win11 taskbar TAP (native DLL).
rem
rem Why MSVC instead of zig: measured 2026-11-29, a hand-written WinRT delegate
rem built with zig/mingw is not ABI-compatible with the XAML dispatcher --
rem TryEnqueue returns S_OK, then the XAML thread crashes 0xc0000005 and takes
rem explorer.exe with it. C++/WinRT's official projection must be built by MSVC.
rem
rem Dependencies (installed 2026-11-29):
rem   MSVC  E:\BuildTools\VC\Tools\MSVC\14.44.35207
rem   SDK   C:\Program Files (x86)\Windows Kits\10\Include\10.0.26100.0
rem         (provides um\xamlOM.h and cppwinrt\winrt\*.h)
rem
rem Keep this file ASCII-only: cmd.exe reads .cmd in the OEM code page (936
rem here), so UTF-8 Chinese comments corrupt the script.
rem ---------------------------------------------------------------------------
setlocal

set "ROOT=%~dp0..\..\"
set OPTIONAL=0
if "%~1"=="--optional" set OPTIONAL=1

set "SRC=%~dp0PenguinTaskbarTap.cpp"
set "DEF=%~dp0PenguinTaskbarTap.def"
set "OUT=%ROOT%lib\PenguinTaskbarTap.dll"
set "VCVARS=E:\BuildTools\VC\Auxiliary\Build\vcvars64.bat"
set "SDKINC=C:\Program Files (x86)\Windows Kits\10\Include\10.0.26100.0"

if not exist "%SRC%" goto nosrc
if not exist "%VCVARS%" goto novc
if not exist "%SDKINC%\um\xamlOM.h" goto nosdk
rem SAFETY GATE: only build once the source has been migrated to C++/WinRT.
rem The pre-2026-11-29 hand-written-ABI version builds fine but crashes
rem explorer.exe at runtime (XAML dispatcher ABI mismatch). Refuse to produce it.
findstr /c:"winrt/base.h" "%SRC%" >nul 2>nul
if errorlevel 1 goto notmigrated

if not exist "%ROOT%lib" mkdir "%ROOT%lib"

echo Compiling TAP with MSVC ...
pushd "%ROOT%"
call "%VCVARS%" >nul
if errorlevel 1 (
  popd
  echo TAP FAILED: vcvars64.bat
  exit /b 1
)
cl /nologo /std:c++17 /EHsc /O2 /LD /MT /utf-8 /I"%SDKINC%\cppwinrt" /I"%SDKINC%\um" "%SRC%" /Fe:"%OUT%" /link WindowsApp.lib ole32.lib oleaut32.lib uuid.lib /DEF:"%DEF%"
set "CLERR=%errorlevel%"
popd

del /q "%ROOT%lib\PenguinTaskbarTap.lib" 2>nul
del /q "%ROOT%lib\PenguinTaskbarTap.exp" 2>nul

if not "%CLERR%"=="0" (
  echo TAP FAILED ^(cl exit %CLERR%^)
  exit /b 1
)

if not exist "%OUT%" (
  echo TAP FAILED ^(no output^)
  exit /b 1
)

echo TAP OK ^(msvc^) -^> %OUT%
exit /b 0

:nosrc
echo NOTE: %SRC% not found.
if "%OPTIONAL%"=="1" exit /b 0
exit /b 1

:novc
echo NOTE: MSVC not found at %VCVARS%
echo Install: winget install Microsoft.VisualStudio.2022.BuildTools
echo   then add workload "Desktop development with C++"
if "%OPTIONAL%"=="1" exit /b 0
exit /b 1

:nosdk
echo NOTE: xamlOM.h not found under %SDKINC%
if "%OPTIONAL%"=="1" exit /b 0
exit /b 1

:notmigrated
echo NOTE: PenguinTaskbarTap.cpp is still the hand-written-ABI version.
echo       It builds, but crashes explorer.exe at runtime (see HANDOFF / jiaojiedan).
echo       Migrate it to C++/WinRT (must include ^<winrt/base.h^>) before building.
if "%OPTIONAL%"=="1" exit /b 0
exit /b 1
