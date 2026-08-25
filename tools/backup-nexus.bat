@echo off
setlocal EnableExtensions

rem Nexus Dashboard source backup
rem
rem Creates an immutable, source-focused snapshot outside the repository:
rem the Git-tracked project itself (source, docs, config) plus a couple of
rem authored-but-gitignored working folders. No watched project this app
rem monitors is touched - only this repository's own tree.
rem Set NEXUS_BACKUP_ROOT before running to override the default destination.
rem Set CI=1 to skip the inbox prompt and the final pause when calling this from another script.

set "SOURCE_ROOT=%~dp0.."
for %%I in ("%SOURCE_ROOT%") do set "SOURCE_ROOT=%%~fI"

if defined NEXUS_BACKUP_ROOT (
    set "BACKUP_ROOT=%NEXUS_BACKUP_ROOT%"
) else (
    rem Default: sibling directory beside the repository, not inside it.
    set "BACKUP_ROOT=%~dp0..\..\nexus-dashboard-backups"
)
for %%I in ("%BACKUP_ROOT%") do set "BACKUP_ROOT=%%~fI"

set "NEXUS_SOURCE_ROOT=%SOURCE_ROOT%"
set "NEXUS_BACKUP_ROOT_CHECK=%BACKUP_ROOT%"
powershell -NoProfile -Command "$src=[IO.Path]::GetFullPath($env:NEXUS_SOURCE_ROOT).TrimEnd('\')+'\'; $dst=[IO.Path]::GetFullPath($env:NEXUS_BACKUP_ROOT_CHECK).TrimEnd('\')+'\'; if($dst.StartsWith($src,[StringComparison]::OrdinalIgnoreCase)){exit 1}" >nul 2>&1
if errorlevel 1 (
    echo Backup destination must be outside the project:
    echo   Source:      "%SOURCE_ROOT%"
    echo   Destination: "%BACKUP_ROOT%"
    set "EXIT_CODE=1"
    goto :finish_main
)

set "BACKUP_INBOX=N"
if /I "%CI%"=="1" (
    echo CI=1: skipping optional /inbox folder.
) else (
    call :ask_inbox
)

set "STAMP="
for /f "usebackq delims=" %%T in (`powershell -NoProfile -Command "Get-Date -Format 'yyyyMMdd-HHmmss'"`) do set "STAMP=%%T"
if not defined STAMP set "STAMP=manual"

set "COMMIT="
for /f "usebackq delims=" %%H in (`git -C "%SOURCE_ROOT%" rev-parse --short HEAD 2^>nul`) do set "COMMIT=%%H"
if not defined COMMIT set "COMMIT=no-git"

set "BRANCH="
for /f "usebackq delims=" %%B in (`git -C "%SOURCE_ROOT%" branch --show-current 2^>nul`) do set "BRANCH=%%B"
if not defined BRANCH set "BRANCH=detached-or-no-git"

set "GIT_STATE=clean"
for /f "usebackq delims=" %%S in (`git -C "%SOURCE_ROOT%" status --porcelain 2^>nul`) do set "GIT_STATE=dirty"

set "SNAPSHOT_NAME=nexus-source-%STAMP%-%COMMIT%-%GIT_STATE%"
set "FINAL_DIR=%BACKUP_ROOT%\%SNAPSHOT_NAME%"
set "TEMP_DIR=%BACKUP_ROOT%\.%SNAPSHOT_NAME%.tmp"
set "LOG_FILE=%TEMP_DIR%\robocopy.log"

if exist "%FINAL_DIR%\" (
    echo Refusing to overwrite existing snapshot:
    echo   "%FINAL_DIR%"
    set "EXIT_CODE=1"
    goto :finish_main
)
if exist "%TEMP_DIR%\" (
    echo Refusing to reuse an existing temporary snapshot:
    echo   "%TEMP_DIR%"
    set "EXIT_CODE=1"
    goto :finish_main
)

if not exist "%BACKUP_ROOT%\" mkdir "%BACKUP_ROOT%"
if errorlevel 1 (
    echo Could not create backup root: "%BACKUP_ROOT%"
    set "EXIT_CODE=1"
    goto :finish_main
)
mkdir "%TEMP_DIR%"
if errorlevel 1 (
    echo Could not create temporary snapshot: "%TEMP_DIR%"
    set "EXIT_CODE=1"
    goto :finish_main
)

set "COPY_FAILED=0"

rem Root project files required to understand, run, test, and build Nexus Dashboard.
robocopy "%SOURCE_ROOT%" "%TEMP_DIR%" ^
    AGENTS.md implementation_plan.md package.json package-lock.json ^
    electron.vite.config.ts eslint.config.mjs playwright.config.ts vitest.config.ts ^
    tsconfig.json tsconfig.node.json tsconfig.web.json index.html ^
    .editorconfig .gitignore .prettierignore .prettierrc.json ^
    /COPY:DAT /DCOPY:DAT /R:2 /W:1 /XJ ^
    /XF .env .env.* *.pem *.key *.pfx *.p12 ^
    /LOG+:"%LOG_FILE%"
if errorlevel 8 set "COPY_FAILED=1"

rem Main process source, renderer/shared source, docs, tests, tooling scripts,
rem sandbox spikes, and CI/editor config.
call :copy_dir "electron"
call :copy_dir "src"
call :copy_dir "docs"
call :copy_dir "tests"
call :copy_dir "scripts"
call :copy_dir "spike"
call :copy_dir ".github"
call :copy_dir ".claude"
if /I "%BACKUP_INBOX%"=="Y" call :copy_dir "inbox"

if "%COPY_FAILED%"=="1" (
    echo Backup failed. The temporary snapshot was left in place for inspection:
    echo   "%TEMP_DIR%"
    set "EXIT_CODE=1"
    goto :finish_main
)

(
    echo Nexus Dashboard source backup
    echo.
    echo Source:       %SOURCE_ROOT%
    echo Created:      %DATE% %TIME%
    echo Git branch:   %BRANCH%
    echo Git commit:   %COMMIT%
    echo Git state:    %GIT_STATE%
    echo.
    if /I "%BACKUP_INBOX%"=="Y" (
        echo Included: authored project source, docs, tests, tooling scripts, sandbox
        echo           spikes, CI/editor config, and the /inbox working folder.
    ) else (
        echo Included: authored project source, docs, tests, tooling scripts, sandbox
        echo           spikes, and CI/editor config. /inbox was not included.
    )
    echo Excluded: Git metadata, dependencies, generated/build output, native
    echo           __pycache__/.pyc, runtime SQLite files, logs, existing
    echo           backups, and secrets.
    echo Copy log: robocopy.log is included for backup auditability.
    echo.
    echo Note: this backs up only Nexus Dashboard's own repository. It does not
    echo       read, copy, or otherwise touch any project Nexus has been
    echo       configured to watch and monitor.
    echo.
    echo Git status at backup time:
    git -C "%SOURCE_ROOT%" status --short
) > "%TEMP_DIR%\backup-info.txt"

move /Y "%TEMP_DIR%" "%FINAL_DIR%" >nul
if errorlevel 1 (
    echo Could not finalize snapshot. The temporary snapshot was left in place:
    echo   "%TEMP_DIR%"
    set "EXIT_CODE=1"
    goto :finish_main
)

echo Nexus Dashboard backup complete:
echo   "%FINAL_DIR%"
set "EXIT_CODE=0"
goto :finish_main

:ask_inbox
choice /C YN /N /M "Back up the /inbox folder (agent conversation extracts, imported content)? [Y/N] "
if errorlevel 2 (
    set "BACKUP_INBOX=N"
    echo Skipping /inbox.
    exit /b 0
)
if errorlevel 1 (
    set "BACKUP_INBOX=Y"
    echo Including /inbox.
    exit /b 0
)
goto :ask_inbox

:copy_dir
set "RELATIVE_DIR=%~1"
if not exist "%SOURCE_ROOT%\%RELATIVE_DIR%\" exit /b 0
robocopy "%SOURCE_ROOT%\%RELATIVE_DIR%" "%TEMP_DIR%\%RELATIVE_DIR%" ^
    /E /COPY:DAT /DCOPY:DAT /R:2 /W:1 /XJ ^
    /XD .git __pycache__ node_modules build dist ^
    /XF .env .env.* *.pem *.key *.pfx *.p12 *.pyc *.db *.db-journal *.db-wal *.db-shm ^
    /LOG+:"%LOG_FILE%"
if errorlevel 8 set "COPY_FAILED=1"
exit /b 0

:finish_main
if /I not "%CI%"=="1" pause
exit /b %EXIT_CODE%
