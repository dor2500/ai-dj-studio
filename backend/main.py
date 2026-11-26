"""
FastAPI backend for AI DJ Studio.
Serves the responsive Dark Mode UI, handles 1-10 track uploads & analysis,
runs local remix/mashup jobs with WebSocket progress streaming,
generates LAN QR code for mobile access, and exposes GitHub Releases auto-updater endpoints.
"""

from __future__ import annotations

import asyncio
import base64
import io
import os
import socket
import sys
import tempfile
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional

import qrcode
from fastapi import FastAPI, File, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

# Ensure backend directory is importable regardless of cwd
BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from dj_engine import (  # noqa: E402
    STYLE_PRESETS,
    TrackAnalysis,
    analyze_track,
    configure_ffmpeg,
    generate_remix,
)
from updater import check_for_updates, download_and_apply_update, load_version_info  # noqa: E402

ALLOWED_EXTENSIONS = {".mp3", ".wav", ".flac", ".ogg"}
MAX_TRACKS = 10
SERVER_PORT = int(os.environ.get("AI_DJ_PORT", "8765"))


def resolve_frontend_dir() -> Path:
    """Locate frontend directory in dev or PyInstaller frozen bundle."""
    if hasattr(sys, "_MEIPASS"):
        bundled = Path(sys._MEIPASS) / "frontend"  # type: ignore[attr-defined]
        if bundled.exists():
            return bundled
    return BACKEND_DIR.parent / "frontend"


FRONTEND_DIR = resolve_frontend_dir()
WORKSPACE_DIR = Path(tempfile.gettempdir()) / "ai_dj_studio_workspace"
UPLOAD_DIR = WORKSPACE_DIR / "uploads"
OUTPUT_DIR = WORKSPACE_DIR / "outputs"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="AI DJ Studio", version=load_version_info().get("version", "1.0.0"))

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

# In-memory session stores
TRACK_STORE: Dict[str, TrackAnalysis] = {}
JOB_STORE: Dict[str, Dict[str, Any]] = {}
JOB_SUBSCRIBERS: Dict[str, List[asyncio.Queue]] = {}


def get_lan_ip() -> str:
    """Detect the machine's local Wi-Fi/LAN IPv4 address."""
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 1))
            ip = s.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except Exception:
        pass
    try:
        hostname_ip = socket.gethostbyname(socket.gethostname())
        if hostname_ip:
            return hostname_ip
    except Exception:
        pass
    return "127.0.0.1"


def build_qr_data_uri(url: str) -> str:
    """Generate a crisp PNG data-URI QR code for mobile LAN access."""
    qr = qrcode.QRCode(version=1, box_size=6, border=2)
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#00f0ff", back_color="#0d0f14")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{encoded}"


class RemixRequest(BaseModel):
    track_ids: List[str]
    style_id: str = "club_house"
    use_demucs: bool = True


class YouTubeImportRequest(BaseModel):
    url: str


class UpdateApplyRequest(BaseModel):
    download_url: str
    asset_name: str = "AI-DJ-Studio-Setup.exe"


@app.get("/")
async def serve_index() -> FileResponse:
    index_path = FRONTEND_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Frontend UI not found")
    return FileResponse(str(index_path))


@app.get("/{asset_name}.css")
@app.get("/{asset_name}.js")
async def serve_root_asset(asset_name: str, request_path: str = "") -> FileResponse:
    for ext in (".css", ".js"):
        cand = FRONTEND_DIR / f"{asset_name}{ext}"
        if cand.exists():
            media = "text/css" if ext == ".css" else "application/javascript"
            return FileResponse(str(cand), media_type=media)
    raise HTTPException(status_code=404, detail="Asset not found")


@app.get("/api/health")
async def health_check() -> Dict[str, Any]:
    return {"status": "ok", "version": load_version_info().get("version", "1.0.0")}


@app.get("/api/info")
async def get_studio_info() -> Dict[str, Any]:
    version_info = load_version_info()
    lan_ip = get_lan_ip()
    lan_url = f"http://{lan_ip}:{SERVER_PORT}"
    ffmpeg_path = configure_ffmpeg()

    demucs_available = False
    try:
        import demucs  # noqa: F401
        demucs_available = True
    except ImportError:
        demucs_available = False

    return {
        "app_name": version_info.get("app_name", "AI DJ Studio"),
        "version": version_info.get("version", "1.0.0"),
        "github_repo": version_info.get("github_repo", "dor2500/ai-dj-studio"),
        "lan_url": lan_url,
        "qr_data_uri": build_qr_data_uri(lan_url),
        "ffmpeg_ready": bool(ffmpeg_path),
        "demucs_available": demucs_available,
        "presets": list(STYLE_PRESETS.values()),
    }


@app.post("/api/upload")
async def upload_tracks(files: List[UploadFile] = File(...)) -> Dict[str, Any]:
    if not files:
        raise HTTPException(status_code=400, detail="No audio files provided.")
    if len(files) > MAX_TRACKS:
        raise HTTPException(status_code=400, detail=f"Maximum {MAX_TRACKS} tracks allowed per upload.")

    analyzed: List[Dict[str, Any]] = []
    for upload in files:
        orig_name = Path(upload.filename or "track.wav").name
        ext = Path(orig_name).suffix.lower()
        if ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported format '{ext}' for {orig_name}. Allowed: MP3, WAV, FLAC, OGG.",
            )

        track_id = uuid.uuid4().hex[:10]
        dest_path = UPLOAD_DIR / f"{track_id}_{orig_name}"
        content = await upload.read()
        dest_path.write_bytes(content)

        # Run CPU-bound librosa analysis in threadpool
        analysis = await asyncio.to_thread(analyze_track, str(dest_path), track_id)
        TRACK_STORE[track_id] = analysis
        data = analysis.to_dict()
        data["audio_url"] = f"/api/tracks/{track_id}/audio"
        analyzed.append(data)

    return {"tracks": analyzed, "count": len(analyzed)}


def _download_youtube_audio(url: str, track_id: str) -> Path:
    """Download audio from a YouTube URL locally using yt-dlp + ffmpeg."""
    import yt_dlp

    ffmpeg_bin = configure_ffmpeg()
    ydl_opts: Dict[str, Any] = {
        "format": "bestaudio/best",
        "outtmpl": str(UPLOAD_DIR / f"{track_id}_%(title).60s.%(ext)s"),
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "postprocessors": [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "wav",
            }
        ],
    }
    if ffmpeg_bin:
        ydl_opts["ffmpeg_location"] = str(Path(ffmpeg_bin).parent)

    with yt_dlp.YoutubeDL(ydl_opts) as ydl:
        ydl.download([url])

    matches = list(UPLOAD_DIR.glob(f"{track_id}_*.wav"))
    if not matches:
        matches = list(UPLOAD_DIR.glob(f"{track_id}_*"))
    if not matches:
        raise RuntimeError("yt-dlp did not produce an audio file.")
    return matches[0]


@app.post("/api/import-youtube")
async def import_youtube_track(req: YouTubeImportRequest) -> Dict[str, Any]:
    url = req.url.strip()
    if not (url.startswith("http://") or url.startswith("https://")):
        raise HTTPException(status_code=400, detail="Please enter a valid YouTube URL.")
    if len(TRACK_STORE) >= MAX_TRACKS:
        raise HTTPException(status_code=400, detail=f"Maximum {MAX_TRACKS} tracks allowed in the crate.")

    track_id = uuid.uuid4().hex[:10]
    try:
        dest_path = await asyncio.to_thread(_download_youtube_audio, url, track_id)
        analysis = await asyncio.to_thread(analyze_track, str(dest_path), track_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"YouTube import failed: {exc}")

    TRACK_STORE[track_id] = analysis
    data = analysis.to_dict()
    data["audio_url"] = f"/api/tracks/{track_id}/audio"
    return {"tracks": [data], "count": 1}


@app.get("/api/tracks")
async def list_tracks() -> Dict[str, Any]:
    items = []
    for tid, t in TRACK_STORE.items():
        d = t.to_dict()
        d["audio_url"] = f"/api/tracks/{tid}/audio"
        items.append(d)
    return {"tracks": items}


@app.get("/api/tracks/{track_id}/audio")
async def get_original_track_audio(track_id: str) -> FileResponse:
    track = TRACK_STORE.get(track_id)
    if not track or not Path(track.filepath).exists():
        raise HTTPException(status_code=404, detail="Track not found.")
    return FileResponse(track.filepath, filename=track.filename)


@app.delete("/api/tracks/{track_id}")
async def delete_track(track_id: str) -> Dict[str, str]:
    track = TRACK_STORE.pop(track_id, None)
    if track:
        try:
            Path(track.filepath).unlink(missing_ok=True)
        except OSError:
            pass
    return {"status": "deleted", "track_id": track_id}


async def _publish_job_event(job_id: str, payload: Dict[str, Any]) -> None:
    current = JOB_STORE.get(job_id, {})
    if current.get("status") in {"completed", "failed"} and payload.get("status") == "running":
        return
    JOB_STORE[job_id] = payload
    for q in JOB_SUBSCRIBERS.get(job_id, []):
        await q.put(payload)


@app.post("/api/remix")
async def start_remix_job(req: RemixRequest) -> Dict[str, Any]:
    if not req.track_ids:
        raise HTTPException(status_code=400, detail="Select at least 1 track to remix.")
    selected: List[TrackAnalysis] = []
    for tid in req.track_ids:
        t = TRACK_STORE.get(tid)
        if not t:
            raise HTTPException(status_code=404, detail=f"Track '{tid}' not found.")
        selected.append(t)

    if req.style_id not in STYLE_PRESETS:
        raise HTTPException(status_code=400, detail=f"Unknown style preset '{req.style_id}'.")

    job_id = uuid.uuid4().hex[:10]
    loop = asyncio.get_running_loop()
    initial_state = {
        "job_id": job_id,
        "status": "running",
        "stage": "queued",
        "percent": 2,
        "message": "Queued remix job...",
        "result": None,
        "error": None,
    }
    JOB_STORE[job_id] = initial_state

    def progress_cb(stage: str, percent: int, message: str) -> None:
        state = {
            "job_id": job_id,
            "status": "running",
            "stage": stage,
            "percent": percent,
            "message": message,
            "result": None,
            "error": None,
        }
        asyncio.run_coroutine_threadsafe(_publish_job_event(job_id, state), loop)

    async def run_job() -> None:
        try:
            res = await asyncio.to_thread(
                generate_remix,
                selected,
                req.style_id,
                OUTPUT_DIR,
                job_id,
                req.use_demucs,
                progress_cb,
            )
            res["wav_url"] = f"/api/download/{res['wav_file']}"
            res["mp3_url"] = f"/api/download/{res['mp3_file']}"
            await _publish_job_event(
                job_id,
                {
                    "job_id": job_id,
                    "status": "completed",
                    "stage": "complete",
                    "percent": 100,
                    "message": "Remix complete and mastered!",
                    "result": res,
                    "error": None,
                },
            )
        except Exception as exc:
            await _publish_job_event(
                job_id,
                {
                    "job_id": job_id,
                    "status": "failed",
                    "stage": "error",
                    "percent": 100,
                    "message": f"Processing error: {exc}",
                    "result": None,
                    "error": str(exc),
                },
            )

    asyncio.create_task(run_job())
    return {"job_id": job_id, "status": "running"}


@app.get("/api/jobs/{job_id}")
async def get_job_status(job_id: str) -> Dict[str, Any]:
    job = JOB_STORE.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job not found.")
    return job


@app.websocket("/ws/progress/{job_id}")
async def ws_job_progress(websocket: WebSocket, job_id: str) -> None:
    await websocket.accept()
    queue: asyncio.Queue = asyncio.Queue()
    JOB_SUBSCRIBERS.setdefault(job_id, []).append(queue)
    try:
        if job_id in JOB_STORE:
            await websocket.send_json(JOB_STORE[job_id])
            if JOB_STORE[job_id].get("status") in {"completed", "failed"}:
                return
        while True:
            payload = await queue.get()
            await websocket.send_json(payload)
            if payload.get("status") in {"completed", "failed"}:
                break
    except WebSocketDisconnect:
        pass
    finally:
        subs = JOB_SUBSCRIBERS.get(job_id, [])
        if queue in subs:
            subs.remove(queue)


@app.get("/api/download/{filename}")
async def download_output(filename: str) -> FileResponse:
    safe_name = Path(filename).name
    target = OUTPUT_DIR / safe_name
    if not target.exists():
        raise HTTPException(status_code=404, detail="Output file not found.")
    media = "audio/mpeg" if target.suffix.lower() == ".mp3" else "audio/wav"
    return FileResponse(str(target), media_type=media, filename=safe_name)


@app.get("/api/updates/check")
async def api_check_updates() -> JSONResponse:
    result = await asyncio.to_thread(check_for_updates)
    return JSONResponse(result)


@app.post("/api/updates/apply")
async def api_apply_update(req: UpdateApplyRequest) -> JSONResponse:
    result = await asyncio.to_thread(download_and_apply_update, req.download_url, req.asset_name)
    return JSONResponse(result)
