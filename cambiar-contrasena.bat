@echo off
if not "%~1"=="abierta" (
  cmd /k ""%~f0" abierta"
  exit /b
)
cd /d "%~dp0"
set "PATH=%PATH%;C:\Program Files\nodejs;%APPDATA%\npm"
if not exist "wrangler.toml" goto nocarpeta
echo.
echo Escribe la NUEVA contrasena del panel y pulsa Enter.
echo Mientras escribes no se ve nada, es normal.
echo.
call npx wrangler secret put ADMIN_PASSWORD --config wrangler.toml
echo.
echo Si arriba pone Success, ya esta. Entra en https://evangelismo.andresrendon.com/admin
echo Puedes cerrar esta ventana.
goto fin
:nocarpeta
echo Este archivo no esta en la carpeta correcta.
echo Muevelo a C:\Users\faand\Estudio\evangelismo y vuelve a abrirlo.
:fin
