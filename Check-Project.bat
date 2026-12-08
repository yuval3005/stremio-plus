@echo off
title Stremio Plus - project check
cd /d "%~dp0"
echo Running checks, this takes a few minutes. Results go to check-log.txt
echo ===== LINT ===== > check-log.txt
call pnpm lint >> check-log.txt 2>&1
echo. >> check-log.txt
echo ===== BUILD ===== >> check-log.txt
call pnpm build >> check-log.txt 2>&1
echo.
echo Done. Please send me the file check-log.txt (in this folder).
pause
