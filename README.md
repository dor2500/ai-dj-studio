# AI DJ Studio

100% local, offline **AI DJ Remix & Mashup Studio** powered by Python (`FastAPI`, `librosa`, `pydub`, `soundfile`, `scipy`, `numpy`, and optional local `demucs`), wrapped in a sleek permanent dark-mode Web & Windows Desktop (`pywebview`) interface.

## Features
- **100% Offline Audio Engine:** Zero cloud APIs. All analysis, stem separation, beatmatching, and mastering run locally on your machine.
- **Multi-Track Crate (1–10 Tracks):** Upload MP3, WAV, FLAC, or OGG files simultaneously.
- **Intelligent DJ Analysis:** Automatic BPM detection, Musical Key & **Camelot Wheel** notation, beatgrid/downbeats, and 24-bin Energy Profile.
- **Local Stem Separation:** Isolates **Vocals, Drums, Bass, and Other** using local `demucs` (`htdemucs`) with an automatic deterministic DSP HPSS/spectral fallback.
- **6 Curated DJ Style Presets:**
  - **Club / House Remix** (127 BPM, 4/4 kick reinforcement, filter sweeps & drop risers)
  - **Drum & Bass / Jungle Flip** (172 BPM pitch-preserved stretch, breakbeat overlay & sub-bass boost)
  - **Lo-Fi / Chillhop Remix** (80 BPM slowdown, vinyl crackle, warm low-pass EQ & stereo reverb)
  - **Festival Mashup (Auto-DJ)** (Camelot key-matched pitch shifting, beat-synced vocal/instrumental stem swapping & crossfades)
  - **Hard Techno / Rave Edit** (142 BPM, heavy saturation, 16th-note snare rolls)
  - **Slap House / Deep Remix** (124 BPM, bouncy bassline synthesis & sidechain pumping)
- **Mobile LAN Remote:** Built-in QR code & local Wi-Fi URL (`http://<LAN-IP>:8765`) for instant mobile browser access.
- **Master Deck & A/B Compare:** Interactive `wavesurfer.js` waveform player with instant A/B toggle (Original vs. Remix) and WAV / 320kbps MP3 export.
- **GitHub Auto-Updater:** In-app **Check for Updates** button queries GitHub Releases and launches the silent installer automatically.

## Quick Start (Development)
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
Then open `http://127.0.0.1:8765` in your browser (or scan the **Mobile QR** code from your phone on the same Wi-Fi).

## Building the Windows Installer (`Setup.exe`)
Run the one-click build script on Windows:
```bat
build_all.bat
```
Or publish a GitHub Release tag (e.g., `v1.0.0`) to trigger `.github/workflows/build-release.yml`, which automatically builds the PyInstaller bundle with `ffmpeg.exe` and compiles `AI-DJ-Studio-Setup.exe` via Inno Setup.
