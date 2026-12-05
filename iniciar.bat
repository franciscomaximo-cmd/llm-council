@echo off
chcp 65001 >nul
rem Conselho de LLMs - arranque com duplo clique (Windows)
cd /d "%~dp0"

where uv >nul 2>nul || (echo [ERRO] O uv nao esta instalado. Ve o README, passo 1. & pause & exit /b 1)
where npm >nul 2>nul || (echo [ERRO] O Node.js nao esta instalado. Ve o README, passo 2. & pause & exit /b 1)
if not exist ".env" (echo [ERRO] Falta o ficheiro .env com a chave do OpenRouter. Ve o README, passo 4. & pause & exit /b 1)

if not exist "frontend\node_modules" (
    echo A instalar as dependencias do frontend pela primeira vez...
    pushd frontend
    call npm install || (popd & pause & exit /b 1)
    popd
)

echo A arrancar o backend (porta 8001) e o frontend (porta 5173)...
rem "uv run" instala o Python e as dependencias do backend na primeira vez
rem O backend grava o log tambem em logs\backend.log (acrescenta, nao apaga o anterior)
set BACKEND_LOG_FILE=logs\backend.log
start "Conselho - backend" cmd /k "uv run python -m backend.main"
start "Conselho - frontend" cmd /k "cd frontend && npm run dev"

rem Espera uns segundos para os servidores arrancarem e abre o browser
timeout /t 6 /nobreak >nul
start "" http://localhost:5173

echo.
echo O Conselho esta a correr em http://localhost:5173
echo Para parar, fecha as duas janelas "Conselho - backend" e "Conselho - frontend".
pause
