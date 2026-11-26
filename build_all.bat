@echo off
setlocal enabledelayedexpansion

echo ============================================
echo   AI DJ Studio - Local Windows Build Script
echo ============================================

cd /d "%~dp0"

if not exist "desktop\ffmpeg.exe" (
    where ffmpeg >nul 2>&1
    if %errorlevel%==0 (
        for /f "delims=" %%F in ('where ffmpeg') do (
            echo Copying local ffmpeg.exe from %%F
            copy /Y "%%F" "desktop\ffmpeg.exe" >nul
            goto :ffmpeg_done
        )
    ) else (
        echo [WARN] ffmpeg.exe not found in desktop\ or PATH. Bundled MP3 export requires ffmpeg.exe.
    )
)
:ffmpeg_done

echo [1/2] Building standalone PyInstaller bundle...
python -m PyInstaller --noconfirm --clean desktop\build.spec
if %errorlevel% neq 0 (
    echo [ERROR] PyInstaller build failed.
    exit /b 1
)

set "ISCC_PATH=C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
if exist "%ISCC_PATH%" (
    echo [2/2] Compiling Inno Setup installer...
    "%ISCC_PATH%" desktop\installer.iss
    if %errorlevel% neq 0 (
        echo [ERROR] Inno Setup compilation failed.
        exit /b 1
    )
    echo [SUCCESS] Installer created at dist\installer\AI-DJ-Studio-Setup.exe
) else (
    echo [INFO] Inno Setup 6 not found at "%ISCC_PATH%".
    echo [INFO] PyInstaller bundle ready at dist\AI-DJ-Studio\AI-DJ-Studio.exe
)

endlocal
