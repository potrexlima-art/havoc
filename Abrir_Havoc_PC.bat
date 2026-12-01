@echo off
title Havoc Topografia — Modo Desktop (PC)
cd /d "%~dp0"
echo ============================================================
echo   HAVOC TOPOGRAFIA — ENGENHARIA E REDES DE DISTRIBUICAO
echo   Desenvolvido por Brayan Lima Silva
echo ============================================================
echo.
echo Iniciando servidor local em http://localhost:5173 ...
echo Aguarde o navegador abrir automaticamente.
echo (Mantenha esta janela aberta enquanto estiver usando o Havoc)
echo.

start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:5173"
call npm.cmd run dev -- --port 5173 --host
pause
