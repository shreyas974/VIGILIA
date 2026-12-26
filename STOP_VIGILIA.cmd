@echo off
rem Stops the VIGILIA that START_VIGILIA.cmd started, and nothing else.
title VIGILIA stop
cd /d "%~dp0web"
node scripts\stop.mjs
pause
