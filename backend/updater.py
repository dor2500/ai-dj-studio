"""
Auto-updater module for AI DJ Studio.
Checks GitHub Releases API against local version.json, downloads release assets,
and launches a seamless Windows self-update restart script.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, Optional, Tuple

import requests


def get_app_root() -> Path:
    """Resolve the application root directory in both dev and frozen PyInstaller modes."""
    if getattr(sys, "frozen", False):
        return Path(sys.executable).resolve().parent
    return Path(__file__).resolve().parent.parent


def load_version_info() -> Dict[str, str]:
    """Load local version metadata from version.json."""
    candidates = [
        get_app_root() / "version.json",
        Path(__file__).resolve().parent.parent / "version.json",
    ]
    if hasattr(sys, "_MEIPASS"):
        candidates.insert(0, Path(sys._MEIPASS) / "version.json")  # type: ignore[attr-defined]

    for path in candidates:
        if path.exists():
            with open(path, "r", encoding="utf-8") as f:
                return json.load(f)
    return {"version": "1.0.0", "app_name": "AI DJ Studio", "github_repo": "dor2500/ai-dj-studio"}


def parse_semver(version_str: str) -> Tuple[int, ...]:
    """Parse semantic version strings like 'v1.2.3' into integer tuples."""
    cleaned = version_str.strip().lstrip("vV")
    parts = []
    for token in cleaned.split("."):
        digits = "".join(ch for ch in token if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts[:3])


def check_for_updates(timeout: int = 10) -> Dict[str, Any]:
    """Query GitHub Releases API for the latest release and compare with local version."""
    info = load_version_info()
    current_version = info.get("version", "1.0.0")
    repo = info.get("github_repo", "dor2500/ai-dj-studio")
    api_url = f"https://api.github.com/repos/{repo}/releases/latest"

    try:
        resp = requests.get(
            api_url,
            headers={"Accept": "application/vnd.github+json", "User-Agent": "AI-DJ-Studio-Updater"},
            timeout=timeout,
        )
        if resp.status_code == 404:
            return {
                "update_available": False,
                "current_version": current_version,
                "latest_version": current_version,
                "message": "No published releases found on GitHub yet.",
                "repo": repo,
            }
        resp.raise_for_status()
        release = resp.json()
    except requests.RequestException as exc:
        return {
            "update_available": False,
            "current_version": current_version,
            "latest_version": current_version,
            "error": f"Unable to reach GitHub Releases: {exc}",
            "repo": repo,
        }

    latest_tag = release.get("tag_name", current_version)
    latest_version = latest_tag.lstrip("vV")
    is_newer = parse_semver(latest_version) > parse_semver(current_version)

    assets = release.get("assets", [])
    installer_asset: Optional[Dict[str, Any]] = None
    for asset in assets:
        name = asset.get("name", "").lower()
        if name.endswith(".exe") or "setup" in name or name.endswith(".zip"):
            installer_asset = {
                "name": asset.get("name"),
                "size": asset.get("size", 0),
                "download_url": asset.get("browser_download_url"),
            }
            if name.endswith(".exe"):
                break

    return {
        "update_available": is_newer,
        "current_version": current_version,
        "latest_version": latest_version,
        "release_name": release.get("name") or latest_tag,
        "release_notes": release.get("body", ""),
        "html_url": release.get("html_url", f"https://github.com/{repo}/releases"),
        "asset": installer_asset,
        "repo": repo,
    }


def download_and_apply_update(download_url: str, asset_name: str = "AI-DJ-Studio-Setup.exe") -> Dict[str, Any]:
    """
    Download the release asset to a temp folder and spawn a detached Windows
    updater batch script that runs the installer or swaps files after exit.
    """
    if not download_url:
        return {"status": "error", "message": "Missing download URL for release asset."}

    update_dir = Path(tempfile.gettempdir()) / "ai_dj_studio_update"
    update_dir.mkdir(parents=True, exist_ok=True)
    target_path = update_dir / asset_name

    try:
        with requests.get(download_url, stream=True, timeout=60) as r:
            r.raise_for_status()
            with open(target_path, "wb") as f:
                for chunk in r.iter_content(chunk_size=65536):
                    if chunk:
                        f.write(chunk)
    except requests.RequestException as exc:
        return {"status": "error", "message": f"Download failed: {exc}"}

    if sys.platform == "win32" and target_path.suffix.lower() == ".exe":
        pid = os.getpid()
        bat_path = update_dir / "apply_update.bat"
        bat_content = (
            "@echo off\r\n"
            "timeout /t 2 /nobreak >nul\r\n"
            f'taskkill /PID {pid} /F >nul 2>&1\r\n'
            "timeout /t 1 /nobreak >nul\r\n"
            f'start "" "{target_path}" /SILENT /CLOSEAPPLICATIONS /RESTARTAPPLICATIONS\r\n'
            "del \"%~f0\"\r\n"
        )
        bat_path.write_text(bat_content, encoding="utf-8")
        subprocess.Popen(
            ["cmd.exe", "/c", str(bat_path)],
            creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NO_WINDOW,
            close_fds=True,
        )
        return {
            "status": "updating",
            "message": "Update downloaded. Launching installer and restarting AI DJ Studio...",
            "installer_path": str(target_path),
        }

    return {
        "status": "downloaded",
        "message": f"Update downloaded to {target_path}. Please run it to complete installation.",
        "installer_path": str(target_path),
    }
