@echo off
rem Retired. This script used to copy Ostler's own source tree
rem (the repository) to a folder beside it. Source history lives in Git.
rem
rem Your Ostler data (database, settings, Library, AI drafts) is backed up by
rem Ostler itself: Settings > Database > Backups. Automatic backups run every
rem 24 hours by default, and "Back up now" makes one on demand. Backups are
rem stored in the "backups" folder inside the Ostler data folder.
echo This script is retired. Use Settings ^> Database ^> Backups in Ostler.
if /I not "%CI%"=="1" pause
exit /b 0
