@echo off
rem Double-click to run VIGILIA on this computer, with its local voice assistant. It uses practice accounts only: nothing here
rem reaches the real site. The same as "npm start" in the web folder.
title VIGILIA (practice copy on this computer)
cd /d "%~dp0web"
where node >nul 2>nul
if errorlevel 1 (
  echo VIGILIA cannot start yet: Node.js 24 or newer is needed. Get it from https://nodejs.org,
  echo then open this file again.
  pause
  exit /b 1
)
node scripts\start.mjs --voice %*
if errorlevel 1 pause
