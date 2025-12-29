@echo off
setlocal

echo ======================================
echo Do you want to update the script?
echo Press Y to update from Git
echo Press N or just Enter to skip
echo ======================================

set /p choice=Your choice [Y/N]: 

if /i "%choice%"=="Y" (
    echo.
    echo Fetching latest changes from Git...
    git pull
    echo Update complete.
) else (
    echo.
    echo Skipping update.
)

echo.
echo Running Amazon scraping tool...
node index.js

echo.
echo Script finished.
pause
