@echo off
set "DAJ=%LOCALAPPDATA%\Programs\DAJ\DAJ.exe"
if exist "%DAJ%" (
  start "" "%DAJ%"
  exit /b 0
)
echo DAJ is now a normal app, but it isn't set up on this computer yet.
echo See "Build the app" in docs\guide.md.
pause
