@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist "%~dp0wrangler.toml" (echo Este archivo tiene que estar dentro de la carpeta evangelismo, junto a wrangler.toml. Abre C:\Users\faand\Estudio\evangelismo & pause & exit /b)
set "PATH=%PATH%;C:\Program Files\nodejs;%APPDATA%\npm"
where npm >nul 2>nul || (echo Falta Node.js. Instalalo desde https://nodejs.org ^(boton LTS^) y vuelve a abrir este archivo. & start https://nodejs.org & pause & exit /b)
echo Publicando la nueva version...
call npx wrangler deploy --config wrangler.toml && echo. && echo LISTO: https://evangelismo.andresrendon.com
pause
