# -*- mode: python ; coding: utf-8 -*-
import os
from pathlib import Path

project_root = Path(SPECPATH).parent

datas = [
    (str(project_root / "frontend"), "frontend"),
    (str(project_root / "backend"), "backend"),
    (str(project_root / "version.json"), "."),
]

binaries = []
ffmpeg_candidates = [
    project_root / "desktop" / "ffmpeg.exe",
    project_root / "ffmpeg.exe",
]
for ff in ffmpeg_candidates:
    if ff.exists():
        binaries.append((str(ff), "."))
        break

hiddenimports = [
    "uvicorn.logging",
    "uvicorn.loops",
    "uvicorn.loops.auto",
    "uvicorn.protocols",
    "uvicorn.protocols.http",
    "uvicorn.protocols.http.auto",
    "uvicorn.protocols.websockets",
    "uvicorn.protocols.websockets.auto",
    "uvicorn.lifespan",
    "uvicorn.lifespan.on",
    "librosa",
    "soundfile",
    "pydub",
    "scipy.signal",
    "sklearn.utils._typedefs",
    "qrcode",
    "PIL",
    "yt_dlp",
]

a = Analysis(
    [str(project_root / "desktop" / "launcher.py")],
    pathex=[str(project_root), str(project_root / "backend")],
    binaries=binaries,
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
)

pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="AI-DJ-Studio",
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name="AI-DJ-Studio",
)
