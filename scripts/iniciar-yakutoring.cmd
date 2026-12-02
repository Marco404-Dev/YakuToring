@echo off
title YakuToring - Agente Heltec
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0iniciar-yakutoring.ps1" %*
if errorlevel 1 pause
