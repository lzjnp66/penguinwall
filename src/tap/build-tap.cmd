@echo off
setlocal
set ROOT=%~dp0..\..\
set OPTIONAL=0
if "%~1"=="--optional" set OPTIONAL=1

set SRC=%~dp0PenguinTaskbarTap.cpp
set DEF=%~dp0PenguinTaskbarTap.def
set OUT=%ROOT%lib\PenguinTaskbarTap.dll

if not exist "%ROOT%lib" mkdir "%ROOT%lib"

set ZIG=
where zig >nul 2>nul && set ZIG=zig
if "%ZIG%"=="" if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\zig.exe" set ZIG=%LOCALAPPDATA%\Microsoft\WinGet\Links\zig.exe
if not "%ZIG%"=="" (
  "%ZIG%" c++ -target x86_64-windows-gnu -shared -O2 -s -fno-exceptions -fno-rtti -static-libgcc -static-libstdc++ "%SRC%" "%DEF%" -o "%OUT%" -lole32 -loleaut32 -luuid -luser32 -lkernel32
  if errorlevel 1 exit /b 1
  echo TAP OK ^(zig^) -^> %OUT%
  exit /b 0
)

where g++ >nul 2>nul
if not errorlevel 1 (
  g++ -shared -O2 -s -fno-exceptions -fno-rtti -static-libgcc -static-libstdc++ "%SRC%" "%DEF%" -o "%OUT%" -lole32 -loleaut32 -luuid -luser32 -lkernel32
  if errorlevel 1 exit /b 1
  echo TAP OK ^(g++^) -^> %OUT%
  exit /b 0
)

where clang++ >nul 2>nul
if not errorlevel 1 (
  clang++ --target=x86_64-pc-windows-gnu -shared -O2 -fno-exceptions -fno-rtti "%SRC%" "%DEF%" -o "%OUT%" -lole32 -loleaut32 -luuid -luser32 -lkernel32
  if errorlevel 1 exit /b 1
  echo TAP OK ^(clang++^) -^> %OUT%
  exit /b 0
)

where cl >nul 2>nul
if not errorlevel 1 (
  cl /nologo /O2 /LD /EHsc- /GR- /MT "%SRC%" /Fe:"%OUT%" /link /DEF:"%DEF%" ole32.lib oleaut32.lib user32.lib kernel32.lib
  if errorlevel 1 exit /b 1
  echo TAP OK ^(msvc^) -^> %OUT%
  exit /b 0
)

echo NOTE: No native C++ compiler found (zig / g++ / clang++ / cl) to compile PenguinTaskbarTap.dll.
echo Install zig cleanly with:  winget install zig.zig
echo Then rerun src\tap\build-tap.cmd before running build.cmd.
if "%OPTIONAL%"=="1" exit /b 0
exit /b 1
