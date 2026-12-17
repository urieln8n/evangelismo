@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "%~dp0wrangler.toml" (echo Este archivo tiene que estar dentro de la carpeta evangelismo, junto a wrangler.toml. Abre C:\Users\faand\Estudio\evangelismo & pause & exit /b)
set "PATH=%PATH%;C:\Program Files\nodejs;%APPDATA%\npm"
where npm >nul 2>nul || (echo Falta Node.js. Instalalo desde https://nodejs.org ^(boton LTS^) y vuelve a abrir este archivo. & start https://nodejs.org & pause & exit /b)
title Escuela de Evangelismo - instalacion
if exist ".instalado" (
  echo Ya esta instalada. Para subir cambios usa actualizar.bat
  echo ^(Volver a instalar cambiaria la clave secreta y los PIN dejarian de funcionar.^)
  pause
  exit /b
)
echo === 1/5 Instalando herramientas ===
call npm install || goto :error
echo === 2/5 Entrando en Cloudflare (se abre el navegador) ===
call npx wrangler login || goto :error
echo === 3/5 Creando el almacen de videos y audios (R2) ===
call npx wrangler r2 bucket create evangelismo-videos
echo === 4/5 Publicando en evangelismo.andresrendon.com ===
call npx wrangler deploy --config wrangler.toml || goto :error
echo === 5/5 Claves ===
for /f %%i in ('powershell -NoProfile -Command "[guid]::NewGuid().ToString('N')+[guid]::NewGuid().ToString('N')"') do set SK=%%i
echo %SK%| npx wrangler secret put SECRET_KEY --config wrangler.toml || goto :error
echo.
echo Ahora escribe la CONTRASENA DEL LIDER para entrar al panel /admin:
call npx wrangler secret put ADMIN_PASSWORD --config wrangler.toml || goto :error
echo ok> .instalado
echo.
echo LISTO:  https://evangelismo.andresrendon.com   y   https://evangelismo.andresrendon.com/admin
echo (el subdominio puede tardar unos minutos en funcionar la primera vez)
pause
exit /b
:error
echo.
echo Algo ha fallado. Copia el mensaje de arriba y pasaselo a Claude.
pause
