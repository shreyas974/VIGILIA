@echo off
rem Says what is ready on this computer and what is missing. It changes nothing.
title VIGILIA check
cd /d "%~dp0web"
node scripts\check.mjs
pause
