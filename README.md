<div align="center">

![AI DJ Studio Banner](assets/banner.jpg)

# AI DJ Studio

**100% Local AI DJ Remix & Mashup Studio — Runs Anywhere in Browser or Locally on Windows**

[![Launch Live Web Studio](https://img.shields.io/badge/Launch%20Web%20Studio-dor2500.github.io%2Fai--dj--studio-00f0ff?style=for-the-badge&logo=githubpages&logoColor=0d0f14)](https://dor2500.github.io/ai-dj-studio/)
[![Python 3.10+](https://img.shields.io/badge/Python-3.10%2B-a855f7?style=for-the-badge&logo=python&logoColor=white)](backend/requirements.txt)
[![100% Offline](https://img.shields.io/badge/100%25%20Local-Zero%20Cloud%20APIs-10b981?style=for-the-badge)](#features)

### [Open Live Web App: https://dor2500.github.io/ai-dj-studio/](https://dor2500.github.io/ai-dj-studio/)

</div>

---

## Interface Preview

| Desktop Studio (`1440x900`) | Mobile Remote (`390x844`) |
| :---: | :---: |
| ![Desktop Preview](assets/preview-desktop.png) | ![Mobile Preview](assets/preview-mobile.png) |

---

## Features

- **Works Anywhere (Browser DSP Mode):** Open [https://dor2500.github.io/ai-dj-studio/](https://dor2500.github.io/ai-dj-studio/) from any computer or phone. Uses 100% client-side **Web Audio API DSP** (`frontend/web_dsp.js`) to analyze BPM/energy, apply DJ presets, preview waveforms, and export mastered **WAV** files with zero backend required.
- **Full Desktop Studio Mode (Python + Demucs + YouTube):** Run locally on Windows for neural **Demucs (`htdemucs`)** 4-stem separation (*Vocals, Drums, Bass, Other*), **Camelot Wheel** harmonic key-matching, **YouTube URL import** (`yt-dlp` + `ffmpeg`), **320kbps MP3** export, and **Mobile LAN QR** remote control.
- **Multi-Track Crate (1–10 Tracks):** Upload MP3, WAV, FLAC, or OGG files simultaneously.
- **6 Curated DJ Style Presets:**
  - **Club / House Remix** (`127 BPM`, 4/4 kick reinforcement, filter sweeps & drop risers)
  - **Drum & Bass / Jungle Flip** (`172 BPM`, pitch-preserved stretch, breakbeat overlay & sub-bass boost)
  - **Lo-Fi / Chillhop Remix** (`80 BPM`, slowdown, vinyl crackle, warm low-pass EQ & stereo reverb)
  - **Festival Mashup (Auto-DJ)** (`128 BPM`, Camelot key-matched pitch shifting, beat-synced stem swapping & crossfades)
  - **Hard Techno / Rave Edit** (`142 BPM`, saturation, compression & 16th-note snare rolls)
  - **Slap House / Deep Remix** (`124 BPM`, bouncy offbeat bassline synthesis & sidechain pumping)
- **Master Deck & A/B Compare:** Interactive `wavesurfer.js` waveform player with instant A/B toggle (**Original** vs. **AI Remix**).
- **GitHub Auto-Updater:** In-app **Check for Updates** button queries GitHub Releases and launches the silent Windows installer automatically.

---

## Quick Start (Local Desktop & YouTube Mode)

```powershell
cd backend
pip install -r requirements.txt
cd ..
python desktop/launcher.py
```

Or run the web server directly:

```powershell
uvicorn backend.main:app --host 0.0.0.0 --port 8765
```

Then open `http://127.0.0.1:8765` in your browser, or click **Mobile QR** to scan and control from your phone over local Wi-Fi.

---

## Building the Windows Installer (`Setup.exe`)

Run the one-click build script on Windows:

```bat
build_all.bat
```

This bundles the FastAPI backend, frontend UI, `pywebview` desktop shell, and `ffmpeg.exe` via PyInstaller (`desktop/build.spec`) and compiles `AI-DJ-Studio-Setup.exe` via Inno Setup (`desktop/installer.iss`).
