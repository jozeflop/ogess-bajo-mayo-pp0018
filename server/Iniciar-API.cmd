@echo off
setlocal
cd /d "%~dp0"

set "NODE_EXE="
for %%N in (node.exe) do set "NODE_EXE=%%~$PATH:N"
if not defined NODE_EXE (
  for /d %%D in ("%LOCALAPPDATA%\OpenAI\Codex\runtimes\cua_node\*") do (
    if exist "%%~fD\bin\node.exe" set "NODE_EXE=%%~fD\bin\node.exe"
  )
)

if not defined NODE_EXE (
  echo No se encontro Node.js. Instala Node.js y vuelve a ejecutar este archivo.
  pause
  exit /b 1
)

"%NODE_EXE%" --watch server.js
if errorlevel 1 pause
