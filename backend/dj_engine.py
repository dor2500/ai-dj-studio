"""
100% Local AI DJ DSP & ML Audio Engine.
Handles track analysis (BPM, Camelot Key, Beatgrid, Energy Profile),
local stem separation (Demucs htdemucs with deterministic HPSS/spectral fallback),
6 curated DJ remix & mashup presets, and WAV/MP3 mastering.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import librosa
import numpy as np
import soundfile as sf
from pydub import AudioSegment
from scipy import signal

SAMPLE_RATE = 44100

# Krumhansl-Schmuckler key profiles
MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])

NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]

# Camelot wheel mapping: (pitch_class, is_minor) -> Camelot code
CAMELOT_MAJOR = {
    0: "8B", 1: "3B", 2: "10B", 3: "5B", 4: "12B", 5: "7B",
    6: "2B", 7: "9B", 8: "4B", 9: "11B", 10: "6B", 11: "1B",
}
CAMELOT_MINOR = {
    0: "5A", 1: "12A", 2: "7A", 3: "2A", 4: "9A", 5: "4A",
    6: "11A", 7: "6A", 8: "1A", 9: "8A", 10: "3A", 11: "10A",
}

STYLE_PRESETS: Dict[str, Dict[str, Any]] = {
    "club_house": {
        "id": "club_house",
        "name": "Club / House Remix",
        "target_bpm": 127.0,
        "description": "4/4 punchy kick reinforcement, 126-128 BPM stretch, resonant filter sweeps & drop risers.",
        "accent": "#00f0ff",
    },
    "dnb_jungle": {
        "id": "dnb_jungle",
        "name": "Drum & Bass / Jungle Flip",
        "target_bpm": 172.0,
        "description": "170-174 BPM pitch-preserved stretch, breakbeat drum overlay & sub-bass boost.",
        "accent": "#a855f7",
    },
    "lofi_chillhop": {
        "id": "lofi_chillhop",
        "name": "Lo-Fi / Chillhop Remix",
        "target_bpm": 80.0,
        "description": "75-85 BPM slowdown, vinyl crackle texture, warm low-pass EQ & stereo reverb.",
        "accent": "#38bdf8",
    },
    "festival_mashup": {
        "id": "festival_mashup",
        "name": "Festival Mashup (Auto-DJ)",
        "target_bpm": 128.0,
        "description": "Camelot key-matched pitch shifting, beat-synced vocal/instrumental stem swapping & crossfades.",
        "accent": "#f43f5e",
    },
    "hard_techno": {
        "id": "hard_techno",
        "name": "Hard Techno / Rave Edit",
        "target_bpm": 142.0,
        "description": "140+ BPM drive, heavy saturation & compression, 16th-note snare rolls before drops.",
        "accent": "#f97316",
    },
    "slap_house": {
        "id": "slap_house",
        "name": "Slap House / Deep Remix",
        "target_bpm": 124.0,
        "description": "122-125 BPM groove, deep bouncy bassline synthesis & sidechain pumping simulation.",
        "accent": "#10b981",
    },
}


ProgressCallback = Callable[[str, int, str], None]


def configure_ffmpeg() -> Optional[str]:
    """Locate bundled or system ffmpeg.exe and configure pydub + PATH."""
    candidates: List[Path] = []
    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        candidates.extend([exe_dir / "ffmpeg.exe", exe_dir / "bin" / "ffmpeg.exe"])
        if hasattr(sys, "_MEIPASS"):
            meipass = Path(sys._MEIPASS)  # type: ignore[attr-defined]
            candidates.extend([meipass / "ffmpeg.exe", meipass / "bin" / "ffmpeg.exe"])

    project_root = Path(__file__).resolve().parent.parent
    candidates.extend([
        project_root / "ffmpeg.exe",
        project_root / "desktop" / "ffmpeg.exe",
        project_root / "bin" / "ffmpeg.exe",
    ])

    for cand in candidates:
        if cand.exists():
            os.environ["PATH"] = f"{cand.parent}{os.pathsep}{os.environ.get('PATH', '')}"
            AudioSegment.converter = str(cand)
            return str(cand)

    system_ffmpeg = shutil.which("ffmpeg")
    if system_ffmpeg:
        AudioSegment.converter = system_ffmpeg
    return system_ffmpeg


configure_ffmpeg()


@dataclass
class TrackAnalysis:
    track_id: str
    filename: str
    filepath: str
    duration_sec: float
    bpm: float
    key_name: str
    camelot: str
    pitch_class: int
    is_minor: bool
    beat_times: List[float]
    downbeat_times: List[float]
    energy_mean: float
    energy_peak: float
    energy_profile: List[float]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "track_id": self.track_id,
            "filename": self.filename,
            "duration_sec": round(self.duration_sec, 2),
            "bpm": round(self.bpm, 1),
            "key_name": self.key_name,
            "camelot": self.camelot,
            "pitch_class": self.pitch_class,
            "is_minor": self.is_minor,
            "beat_count": len(self.beat_times),
            "downbeats": [round(t, 3) for t in self.downbeat_times[:32]],
            "energy_mean": round(self.energy_mean, 3),
            "energy_peak": round(self.energy_peak, 3),
            "energy_profile": [round(v, 3) for v in self.energy_profile],
        }


def load_stereo_audio(filepath: str, sr: int = SAMPLE_RATE) -> Tuple[np.ndarray, int]:
    """Load any supported audio format (WAV, MP3, FLAC, OGG) into float32 stereo (2, N)."""
    ext = Path(filepath).suffix.lower()
    if ext in {".wav", ".flac", ".ogg"}:
        try:
            data, orig_sr = sf.read(filepath, dtype="float32", always_2d=True)
            audio = data.T  # (channels, samples)
            if audio.shape[0] == 1:
                audio = np.vstack([audio, audio])
            elif audio.shape[0] > 2:
                audio = audio[:2]
            if orig_sr != sr:
                audio = np.vstack([
                    librosa.resample(audio[0], orig_sr=orig_sr, target_sr=sr),
                    librosa.resample(audio[1], orig_sr=orig_sr, target_sr=sr),
                ])
            return audio.astype(np.float32), sr
        except Exception:
            pass

    # Fallback / MP3 via pydub + ffmpeg
    seg = AudioSegment.from_file(filepath)
    seg = seg.set_frame_rate(sr).set_channels(2)
    samples = np.array(seg.get_array_of_samples(), dtype=np.float32)
    max_val = float(1 << (8 * seg.sample_width - 1))
    samples = samples / max_val
    stereo = samples.reshape((-1, 2)).T
    return stereo.astype(np.float32), sr


def detect_camelot_key(mono: np.ndarray, sr: int) -> Tuple[str, str, int, bool]:
    """Estimate musical key and Camelot Wheel notation via chroma CQT correlation."""
    chroma = librosa.feature.chroma_cqt(y=mono, sr=sr)
    chroma_mean = np.mean(chroma, axis=1)
    if np.linalg.norm(chroma_mean) > 0:
        chroma_mean = chroma_mean / np.linalg.norm(chroma_mean)

    best_score = -np.inf
    best_pc = 0
    best_minor = False

    maj_norm = MAJOR_PROFILE / np.linalg.norm(MAJOR_PROFILE)
    min_norm = MINOR_PROFILE / np.linalg.norm(MINOR_PROFILE)

    for pc in range(12):
        maj_rot = np.roll(maj_norm, pc)
        min_rot = np.roll(min_norm, pc)
        maj_corr = float(np.dot(chroma_mean, maj_rot))
        min_corr = float(np.dot(chroma_mean, min_rot))
        if maj_corr > best_score:
            best_score = maj_corr
            best_pc = pc
            best_minor = False
        if min_corr > best_score:
            best_score = min_corr
            best_pc = pc
            best_minor = True

    note = NOTE_NAMES[best_pc]
    key_name = f"{note}{'m' if best_minor else ''}"
    camelot = CAMELOT_MINOR[best_pc] if best_minor else CAMELOT_MAJOR[best_pc]
    return key_name, camelot, best_pc, best_minor


def analyze_track(filepath: str, track_id: Optional[str] = None) -> TrackAnalysis:
    """Run full BPM, key, beatgrid, and energy profile analysis on an audio file."""
    tid = track_id or uuid.uuid4().hex[:10]
    stereo, sr = load_stereo_audio(filepath, SAMPLE_RATE)
    mono = np.mean(stereo, axis=0)
    duration_sec = float(mono.shape[0]) / sr

    tempo, beat_frames = librosa.beat.beat_track(y=mono, sr=sr, units="frames")
    bpm_val = float(np.atleast_1d(tempo)[0])
    if bpm_val <= 0 or np.isnan(bpm_val):
        bpm_val = 120.0
    # Normalize extreme half/double-time detections into DJ range
    while bpm_val < 70.0:
        bpm_val *= 2.0
    while bpm_val > 185.0:
        bpm_val /= 2.0

    beat_times = librosa.frames_to_time(beat_frames, sr=sr).tolist()
    if not beat_times:
        beat_times = np.arange(0.0, duration_sec, 60.0 / bpm_val).tolist()
    downbeat_times = beat_times[::4]

    key_name, camelot, pitch_class, is_minor = detect_camelot_key(mono, sr)

    rms = librosa.feature.rms(y=mono, frame_length=2048, hop_length=1024)[0]
    energy_mean = float(np.mean(rms))
    energy_peak = float(np.max(rms)) if rms.size else 0.0

    # Downsample RMS into 24-bin energy profile normalized 0..1
    if rms.size >= 24:
        bins = np.array_split(rms, 24)
        profile = np.array([float(np.mean(b)) for b in bins])
    else:
        profile = np.pad(rms, (0, max(0, 24 - rms.size)))[:24]
    max_p = float(np.max(profile))
    if max_p > 1e-6:
        profile = profile / max_p

    return TrackAnalysis(
        track_id=tid,
        filename=Path(filepath).name,
        filepath=filepath,
        duration_sec=duration_sec,
        bpm=bpm_val,
        key_name=key_name,
        camelot=camelot,
        pitch_class=pitch_class,
        is_minor=is_minor,
        beat_times=beat_times,
        downbeat_times=downbeat_times,
        energy_mean=energy_mean,
        energy_peak=energy_peak,
        energy_profile=profile.tolist(),
    )


def separate_stems(
    stereo: np.ndarray,
    sr: int,
    work_dir: Path,
    track_id: str,
    use_demucs: bool = True,
) -> Tuple[Dict[str, np.ndarray], str]:
    """
    Separate stereo audio into 4 stems: vocals, drums, bass, other.
    Uses local Demucs (htdemucs) if available, otherwise falls back to a fast
    deterministic DSP HPSS + mid/side + multiband spectral separator.
    """
    if use_demucs:
        try:
            import torch
            from demucs.apply import apply_model
            from demucs.pretrained import get_model

            model = get_model("htdemucs")
            model.eval()
            device = "cuda" if torch.cuda.is_available() else "cpu"
            model.to(device)

            wav_tensor = torch.from_numpy(stereo).unsqueeze(0).to(device)
            with torch.no_grad():
                sources = apply_model(model, wav_tensor, shifts=0, split=True, overlap=0.25)
            # htdemucs source order: drums, bass, other, vocals
            src_np = sources.squeeze(0).cpu().numpy()
            stems = {name: src_np[idx].astype(np.float32) for idx, name in enumerate(model.sources)}
            return stems, "demucs-htdemucs"
        except Exception:
            pass

    # Deterministic 100% offline DSP stem separation fallback
    left, right = stereo[0], stereo[1]
    mid = 0.5 * (left + right)
    side = 0.5 * (left - right)

    # Harmonic-percussive separation on mid and side
    m_harm, m_perc = librosa.effects.hpss(mid, margin=2.0)
    s_harm, s_perc = librosa.effects.hpss(side, margin=2.0)

    # Bass: low-pass < 150 Hz from harmonic + percussive mid
    sos_low = signal.butter(4, 150.0, btype="lowpass", fs=sr, output="sos")
    bass_mono = signal.sosfiltfilt(sos_low, mid)
    bass = np.vstack([bass_mono, bass_mono])

    # Vocals: band-pass 220 Hz - 4800 Hz from center (mid) harmonic signal
    sos_vox = signal.butter(4, [220.0, 4800.0], btype="bandpass", fs=sr, output="sos")
    vox_center = signal.sosfiltfilt(sos_vox, m_harm) * 1.15
    vocals = np.vstack([vox_center, vox_center])

    # Drums: percussive component above 120 Hz + kick punch
    sos_hp_drum = signal.butter(3, 90.0, btype="highpass", fs=sr, output="sos")
    drums_l = signal.sosfiltfilt(sos_hp_drum, m_perc + s_perc) + bass_mono * 0.35
    drums_r = signal.sosfiltfilt(sos_hp_drum, m_perc - s_perc) + bass_mono * 0.35
    drums = np.vstack([drums_l, drums_r])

    # Other / Instrumental synths & guitars: residual stereo harmonic
    other_l = (m_harm + s_harm) - vox_center * 0.75 - bass_mono * 0.5
    other_r = (m_harm - s_harm) - vox_center * 0.75 - bass_mono * 0.5
    other = np.vstack([other_l, other_r])

    stems = {
        "vocals": vocals.astype(np.float32),
        "drums": drums.astype(np.float32),
        "bass": bass.astype(np.float32),
        "other": other.astype(np.float32),
    }
    return stems, "dsp-hpss-spectral"


def time_stretch_stereo(stereo: np.ndarray, rate: float) -> np.ndarray:
    """Pitch-preserving time stretch for stereo audio (rate > 1.0 speeds up)."""
    rate = float(np.clip(rate, 0.5, 2.0))
    if abs(rate - 1.0) < 0.01:
        return stereo
    left = librosa.effects.time_stretch(stereo[0], rate=rate)
    right = librosa.effects.time_stretch(stereo[1], rate=rate)
    min_len = min(left.shape[0], right.shape[0])
    return np.vstack([left[:min_len], right[:min_len]]).astype(np.float32)


def pitch_shift_stereo(stereo: np.ndarray, sr: int, n_steps: float) -> np.ndarray:
    """Pitch shift stereo audio by semitones without changing tempo."""
    if abs(n_steps) < 0.1:
        return stereo
    left = librosa.effects.pitch_shift(stereo[0], sr=sr, n_steps=n_steps)
    right = librosa.effects.pitch_shift(stereo[1], sr=sr, n_steps=n_steps)
    min_len = min(left.shape[0], right.shape[0])
    return np.vstack([left[:min_len], right[:min_len]]).astype(np.float32)


def compute_camelot_semitone_shift(source_pc: int, target_pc: int) -> float:
    """Find shortest semitone shift (-6..+6) to match harmonic pitch class."""
    diff = (target_pc - source_pc) % 12
    if diff > 6:
        diff -= 12
    return float(diff)


def _synth_kick(sr: int, duration: float = 0.24, punch_hz: float = 140.0, sub_hz: float = 48.0) -> np.ndarray:
    """Synthesize a tight 4/4 club kick drum."""
    n = int(sr * duration)
    t = np.linspace(0.0, duration, n, endpoint=False)
    freq = sub_hz + (punch_hz - sub_hz) * np.exp(-t * 38.0)
    phase = 2.0 * np.pi * np.cumsum(freq) / sr
    env = np.exp(-t * 14.0) * (1.0 - np.exp(-t * 450.0))
    kick = np.sin(phase) * env
    return np.tanh(kick * 1.4).astype(np.float32)


def _synth_snare(sr: int, duration: float = 0.14) -> np.ndarray:
    """Synthesize a crisp electronic snare/clap for build-up rolls."""
    n = int(sr * duration)
    t = np.linspace(0.0, duration, n, endpoint=False)
    rng = np.random.default_rng(42)
    noise = rng.standard_normal(n).astype(np.float32)
    sos = signal.butter(2, [900.0, 8000.0], btype="bandpass", fs=sr, output="sos")
    snare = signal.sosfilt(sos, noise) * np.exp(-t * 24.0)
    tone = np.sin(2.0 * np.pi * 190.0 * t) * np.exp(-t * 30.0) * 0.4
    return (snare * 0.7 + tone).astype(np.float32)


def _synth_breakbeat_bar(sr: int, bpm: float) -> np.ndarray:
    """Synthesize a 1-bar syncopated DnB/Jungle breakbeat loop."""
    beat_sec = 60.0 / bpm
    bar_samples = int(4.0 * beat_sec * sr)
    bar = np.zeros((2, bar_samples), dtype=np.float32)
    kick = _synth_kick(sr, duration=0.18, punch_hz=160.0, sub_hz=55.0)
    snare = _synth_snare(sr, duration=0.12)

    # Classic 2-step / Amen-inspired 16th-note grid
    kick_steps = [0, 6, 10]
    snare_steps = [4, 12]
    step_samples = bar_samples // 16

    for s in kick_steps:
        pos = s * step_samples
        end = min(pos + kick.shape[0], bar_samples)
        bar[:, pos:end] += kick[: end - pos] * 0.65

    for s in snare_steps:
        pos = s * step_samples
        end = min(pos + snare.shape[0], bar_samples)
        bar[:, pos:end] += snare[: end - pos] * 0.75

    # Crisp 8th-note hi-hats
    rng = np.random.default_rng(7)
    hat_len = int(0.045 * sr)
    hat_env = np.exp(-np.linspace(0, 1, hat_len) * 8.0)
    hat_noise = rng.standard_normal(hat_len).astype(np.float32)
    sos_hat = signal.butter(2, 6500.0, btype="highpass", fs=sr, output="sos")
    hat = signal.sosfilt(sos_hat, hat_noise) * hat_env * 0.25

    for step in range(0, 16, 2):
        pos = step * step_samples
        end = min(pos + hat_len, bar_samples)
        bar[0, pos:end] += hat[: end - pos]
        bar[1, pos:end] += hat[: end - pos] * 0.9

    return bar


def _apply_riser_and_filter_sweep(audio: np.ndarray, sr: int, bpm: float) -> np.ndarray:
    """Add an 8-beat white-noise riser and subtle high-pass sweep before the drop."""
    out = audio.copy()
    n = out.shape[1]
    beat_samples = int((60.0 / bpm) * sr)
    drop_pos = min(n // 3, 16 * beat_samples)
    riser_len = min(8 * beat_samples, drop_pos)
    if riser_len <= sr:
        return out

    start = drop_pos - riser_len
    rng = np.random.default_rng(101)
    noise = rng.standard_normal(riser_len).astype(np.float32)
    sos_hp = signal.butter(2, 1200.0, btype="highpass", fs=sr, output="sos")
    riser = signal.sosfilt(sos_hp, noise)
    env = np.linspace(0.0, 1.0, riser_len, dtype=np.float32) ** 2.2
    riser *= env * 0.22

    out[0, start:drop_pos] += riser
    out[1, start:drop_pos] += riser
    return out


def _apply_sidechain_pump(audio: np.ndarray, sr: int, bpm: float, depth: float = 0.58) -> np.ndarray:
    """Simulate 4/4 sidechain compression ducking on every quarter-note beat."""
    n = audio.shape[1]
    beat_samples = max(1, int((60.0 / bpm) * sr))
    t_beat = np.linspace(0.0, 1.0, beat_samples, endpoint=False, dtype=np.float32)
    duck_curve = 1.0 - depth * np.exp(-t_beat * 5.5)
    reps = int(np.ceil(n / beat_samples))
    env = np.tile(duck_curve, reps)[:n]
    return audio * env[np.newaxis, :]


def _apply_lofi_fx(audio: np.ndarray, sr: int) -> np.ndarray:
    """Apply warm low-pass EQ, subtle stereo reverb, and vinyl crackle."""
    sos_lp = signal.butter(3, 3400.0, btype="lowpass", fs=sr, output="sos")
    warm = np.vstack([
        signal.sosfiltfilt(sos_lp, audio[0]),
        signal.sosfiltfilt(sos_lp, audio[1]),
    ]).astype(np.float32)

    # Lightweight stereo Schroeder-style tap delay reverb
    reverb = np.zeros_like(warm)
    for delay_ms, decay in [(29, 0.24), (47, 0.18), (79, 0.12)]:
        d = int(sr * delay_ms / 1000.0)
        if d < warm.shape[1]:
            reverb[0, d:] += warm[1, :-d] * decay
            reverb[1, d:] += warm[0, :-d] * decay
    warm = warm * 0.85 + reverb * 0.35

    # Vinyl crackle + warm noise floor
    rng = np.random.default_rng(99)
    n = warm.shape[1]
    hiss = rng.standard_normal(n).astype(np.float32) * 0.0045
    clicks = np.where(rng.random(n) > 0.9994, rng.uniform(-0.08, 0.08, n), 0.0).astype(np.float32)
    crackle = hiss + clicks
    warm[0] += crackle
    warm[1] += crackle * 0.85
    return warm


def _apply_echo_out(audio: np.ndarray, sr: int, bpm: float, tail_beats: int = 4) -> np.ndarray:
    """Apply a beat-synced echo-out tail at the end of a segment."""
    out = audio.copy()
    delay = int((60.0 / bpm) * 0.5 * sr)  # 8th-note delay
    tail_len = min(out.shape[1], int(tail_beats * (60.0 / bpm) * sr))
    start = out.shape[1] - tail_len
    fade = np.linspace(1.0, 0.0, tail_len, dtype=np.float32)
    out[:, start:] *= fade[np.newaxis, :]
    for tap, gain in [(1, 0.45), (2, 0.25), (3, 0.12)]:
        d = tap * delay
        if start + d < out.shape[1]:
            copy_len = min(tail_len, out.shape[1] - (start + d))
            out[:, start + d : start + d + copy_len] += audio[:, start : start + copy_len] * gain * fade[:copy_len]
    return out


def master_audio(audio: np.ndarray, target_peak: float = 0.94) -> np.ndarray:
    """Apply gentle soft-clip limiting and peak normalization."""
    dc_removed = audio - np.mean(audio, axis=1, keepdims=True)
    # Soft saturation ceiling
    limited = np.tanh(dc_removed * 1.15)
    peak = float(np.max(np.abs(limited)))
    if peak > 1e-6:
        limited = limited * (target_peak / peak)
    return limited.astype(np.float32)


def export_audio_files(
    stereo: np.ndarray,
    sr: int,
    out_dir: Path,
    base_name: str,
) -> Dict[str, str]:
    """Save mastered stereo audio as both WAV and 320kbps MP3."""
    out_dir.mkdir(parents=True, exist_ok=True)
    wav_path = out_dir / f"{base_name}.wav"
    mp3_path = out_dir / f"{base_name}.mp3"

    sf.write(str(wav_path), stereo.T, sr, subtype="PCM_16")

    seg = AudioSegment.from_wav(str(wav_path))
    seg.export(str(mp3_path), format="mp3", bitrate="320k")

    return {"wav": str(wav_path), "mp3": str(mp3_path)}


def generate_remix(
    tracks: List[TrackAnalysis],
    style_id: str,
    out_dir: Path,
    job_id: str,
    use_demucs: bool = True,
    progress_cb: Optional[ProgressCallback] = None,
) -> Dict[str, Any]:
    """
    Execute full AI DJ remix or multi-track mashup pipeline:
    1. Load & stem-separate tracks
    2. Tempo-match & Camelot key-match
    3. Apply style-specific DSP arrangement (4/4 kicks, risers, breakbeats, sidechain, or mashup)
    4. Master & export WAV + MP3
    """
    preset = STYLE_PRESETS.get(style_id, STYLE_PRESETS["club_house"])
    target_bpm = float(preset["target_bpm"])

    def report(stage: str, pct: int, msg: str) -> None:
        if progress_cb:
            progress_cb(stage, pct, msg)

    report("init", 5, f"Initializing {preset['name']} ({target_bpm:.0f} BPM)...")

    prepared_stems: List[Dict[str, np.ndarray]] = []
    separation_engine = "dsp-hpss-spectral"
    ref_pc = tracks[0].pitch_class

    total = len(tracks)
    for idx, track in enumerate(tracks):
        base_pct = 10 + int((idx / max(1, total)) * 45)
        report("stems", base_pct, f"Separating stems for {track.filename} ({idx + 1}/{total})...")
        stereo, sr = load_stereo_audio(track.filepath, SAMPLE_RATE)

        # Limit single-track processing to max 180s for responsive local performance
        max_samples = 180 * sr
        if stereo.shape[1] > max_samples:
            stereo = stereo[:, :max_samples]

        stems, eng = separate_stems(stereo, sr, out_dir, track.track_id, use_demucs=use_demucs)
        separation_engine = eng

        # Tempo sync to target BPM
        rate = target_bpm / max(40.0, track.bpm)
        report("beatmatch", base_pct + 10, f"Beatmatching {track.filename} ({track.bpm:.1f} -> {target_bpm:.0f} BPM)...")
        synced_stems = {k: time_stretch_stereo(v, rate) for k, v in stems.items()}

        # Harmonic Camelot key-matching for multi-track mashups
        if idx > 0 and style_id == "festival_mashup":
            semi_shift = compute_camelot_semitone_shift(track.pitch_class, ref_pc)
            if abs(semi_shift) > 0.1:
                report(
                    "harmonic",
                    base_pct + 14,
                    f"Camelot key-matching {track.filename} ({track.camelot} -> {tracks[0].camelot}, {semi_shift:+.0f} st)...",
                )
                for k in ("vocals", "bass", "other"):
                    synced_stems[k] = pitch_shift_stereo(synced_stems[k], sr, semi_shift)

        prepared_stems.append(synced_stems)

    report("arrange", 65, f"Applying {preset['name']} DSP & arrangement...")

    if style_id == "festival_mashup" and len(prepared_stems) >= 2:
        mix = _build_multi_track_mashup(prepared_stems, SAMPLE_RATE, target_bpm)
    else:
        # Combine or sequence tracks if multiple tracks were uploaded for non-mashup styles
        if len(prepared_stems) == 1:
            s = prepared_stems[0]
            mix = _apply_style_dsp(s, style_id, SAMPLE_RATE, target_bpm)
        else:
            segments = [_apply_style_dsp(s, style_id, SAMPLE_RATE, target_bpm) for s in prepared_stems]
            mix = _crossfade_sequence(segments, SAMPLE_RATE, target_bpm, crossfade_beats=8)

    report("mastering", 88, "Mastering final mix (soft-clip limiter & WAV/MP3 encoding)...")
    mastered = master_audio(mix)

    base_name = f"ai_dj_{style_id}_{job_id}"
    paths = export_audio_files(mastered, SAMPLE_RATE, out_dir, base_name)

    report("exporting", 96, "Finalizing mastered WAV & 320kbps MP3...")
    return {
        "job_id": job_id,
        "style": preset,
        "target_bpm": target_bpm,
        "separation_engine": separation_engine,
        "duration_sec": round(mastered.shape[1] / SAMPLE_RATE, 2),
        "wav_file": Path(paths["wav"]).name,
        "mp3_file": Path(paths["mp3"]).name,
    }


def _crossfade_sequence(
    segments: List[np.ndarray],
    sr: int,
    bpm: float,
    crossfade_beats: int = 8,
) -> np.ndarray:
    """Smoothly equal-power crossfade multiple beat-matched segments."""
    if not segments:
        return np.zeros((2, sr), dtype=np.float32)
    out = segments[0]
    xfade_samples = int(crossfade_beats * (60.0 / bpm) * sr)

    for nxt in segments[1:]:
        overlap = min(xfade_samples, out.shape[1] // 3, nxt.shape[1] // 3)
        if overlap <= 0:
            out = np.hstack([out, nxt])
            continue
        t = np.linspace(0.0, np.pi / 2.0, overlap, dtype=np.float32)
        fade_out = np.cos(t)[np.newaxis, :]
        fade_in = np.sin(t)[np.newaxis, :]
        blended = out[:, -overlap:] * fade_out + nxt[:, :overlap] * fade_in
        out = np.hstack([out[:, :-overlap], blended, nxt[:, overlap:]])
    return out


def _build_multi_track_mashup(
    stems_list: List[Dict[str, np.ndarray]],
    sr: int,
    bpm: float,
) -> np.ndarray:
    """
    Craft an Auto-DJ Festival Mashup:
    - Pair Track A vocals over Track B drums + bass + other
    - For 3+ tracks, rotate vocal/instrumental stem pairings across beat-synced sections
      with echo-out and equal-power crossfades.
    """
    sections: List[np.ndarray] = []
    n_tracks = len(stems_list)
    beat_samples = int((60.0 / bpm) * sr)
    section_target = 32 * beat_samples  # 8-bar sections

    for i in range(n_tracks):
        vox_src = stems_list[i]
        inst_src = stems_list[(i + 1) % n_tracks]

        v = vox_src["vocals"]
        d = inst_src["drums"]
        b = inst_src["bass"]
        o = inst_src["other"]

        length = min(v.shape[1], d.shape[1], b.shape[1], o.shape[1], section_target * 2)
        if length <= sr:
            continue

        # Sidechain instrumental slightly to let vocals sit cleanly in the mix
        inst = d[:, :length] * 1.05 + b[:, :length] * 1.05 + o[:, :length] * 0.88
        vox = v[:, :length] * 1.25
        combined = inst + vox
        combined = _apply_riser_and_filter_sweep(combined, sr, bpm)
        combined = _apply_echo_out(combined, sr, bpm, tail_beats=4)
        sections.append(combined)

    if not sections:
        return stems_list[0]["vocals"] + stems_list[0]["drums"] + stems_list[0]["bass"] + stems_list[0]["other"]

    return _crossfade_sequence(sections, sr, bpm, crossfade_beats=8)


def _apply_style_dsp(
    stems: Dict[str, np.ndarray],
    style_id: str,
    sr: int,
    bpm: float,
) -> np.ndarray:
    """Apply style-specific DSP layers to separated stems."""
    v = stems["vocals"]
    d = stems["drums"]
    b = stems["bass"]
    o = stems["other"]
    n = min(v.shape[1], d.shape[1], b.shape[1], o.shape[1])
    v, d, b, o = v[:, :n], d[:, :n], b[:, :n], o[:, :n]
    beat_samples = max(1, int((60.0 / bpm) * sr))

    if style_id == "club_house":
        # 4/4 kick reinforcement + riser
        kick = _synth_kick(sr, duration=0.22, punch_hz=145.0, sub_hz=48.0)
        kick_track = np.zeros((2, n), dtype=np.float32)
        for pos in range(0, n - kick.shape[0], beat_samples):
            kick_track[0, pos : pos + kick.shape[0]] += kick * 0.65
            kick_track[1, pos : pos + kick.shape[0]] += kick * 0.65
        inst = _apply_sidechain_pump(o + b * 0.9, sr, bpm, depth=0.35)
        mix = v * 1.1 + d * 0.95 + kick_track + inst
        return _apply_riser_and_filter_sweep(mix, sr, bpm)

    if style_id == "dnb_jungle":
        # Breakbeat overlay + sub-bass boost
        bar = _synth_breakbeat_bar(sr, bpm)
        reps = int(np.ceil(n / bar.shape[1]))
        break_track = np.tile(bar, (1, reps))[:, :n]
        sos_sub = signal.butter(3, 100.0, btype="lowpass", fs=sr, output="sos")
        sub_boost = np.vstack([
            signal.sosfiltfilt(sos_sub, b[0]),
            signal.sosfiltfilt(sos_sub, b[1]),
        ]) * 0.55
        return v * 1.05 + d * 0.75 + break_track * 0.75 + b + sub_boost + o * 0.95

    if style_id == "lofi_chillhop":
        raw = v * 0.95 + d * 0.75 + b * 0.9 + o * 1.05
        return _apply_lofi_fx(raw, sr)

    if style_id == "hard_techno":
        # Heavy 4/4 kick + 16th-note snare roll before drop + saturation
        kick = _synth_kick(sr, duration=0.24, punch_hz=175.0, sub_hz=45.0)
        snare = _synth_snare(sr, duration=0.10)
        kick_track = np.zeros((2, n), dtype=np.float32)
        for pos in range(0, n - kick.shape[0], beat_samples):
            kick_track[:, pos : pos + kick.shape[0]] += kick * 0.8

        # Snare roll leading into 16th beat
        drop_pos = min(n // 3, 16 * beat_samples)
        roll_start = max(0, drop_pos - 4 * beat_samples)
        step = max(1, beat_samples // 4)
        for idx, pos in enumerate(range(roll_start, drop_pos - snare.shape[0], step)):
            gain = 0.25 + 0.55 * (idx / max(1, (drop_pos - roll_start) // step))
            kick_track[:, pos : pos + snare.shape[0]] += snare * gain

        raw = v * 1.0 + d * 0.9 + b * 1.15 + o * 0.9 + kick_track
        return np.tanh(raw * 1.65).astype(np.float32)

    if style_id == "slap_house":
        # Deep bouncy slap bass + strong sidechain pumping
        kick = _synth_kick(sr, duration=0.20, punch_hz=135.0, sub_hz=50.0)
        slap_track = np.zeros((2, n), dtype=np.float32)
        t_slap = np.linspace(0.0, 0.28, int(0.28 * sr), endpoint=False, dtype=np.float32)
        slap_bass = np.sin(2.0 * np.pi * 55.0 * t_slap) * np.exp(-t_slap * 11.0) * 0.55
        for pos in range(0, n - max(kick.shape[0], slap_bass.shape[0]), beat_samples):
            slap_track[:, pos : pos + kick.shape[0]] += kick * 0.6
            offbeat = pos + beat_samples // 2
            if offbeat + slap_bass.shape[0] < n:
                slap_track[:, offbeat : offbeat + slap_bass.shape[0]] += slap_bass

        pumped = _apply_sidechain_pump(v * 1.05 + o * 0.95 + b * 0.85, sr, bpm, depth=0.62)
        return pumped + d * 0.85 + slap_track

    # Default mix
    return v + d + b + o
