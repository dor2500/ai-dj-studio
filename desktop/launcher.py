"""
Desktop launcher for AI DJ Studio.
Starts the FastAPI + Uvicorn server on 0.0.0.0:8765 (accessible from mobile on LAN)
and opens a native pywebview desktop window.
"""

from __future__ import annotations

import os
import sys
import threading
import time
from pathlib import Path

import requests
import uvicorn
import webview

# Ensure backend package is on sys.path
if hasattr(sys, "_MEIPASS"):
    BASE_DIR = Path(sys._MEIPASS)  # type: ignore[attr-defined]
else:
    BASE_DIR = Path(__file__).resolve().parent.parent

BACKEND_DIR = BASE_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from main import SERVER_PORT, app  # noqa: E402


def run_server() -> None:
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")
    uvicorn.run(app, host="0.0.0.0", port=SERVER_PORT, log_level="warning", log_config=None)


def wait_for_server(url: str, timeout: float = 15.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            r = requests.get(f"{url}/api/health", timeout=1.0)
            if r.status_code == 200:
                return True
        except Exception:
            pass
        time.sleep(0.25)
    return False


def main() -> None:
    os.environ.setdefault("AI_DJ_PORT", str(SERVER_PORT))
    server_thread = threading.Thread(target=run_server, daemon=True)
    server_thread.start()

    local_url = f"http://127.0.0.1:{SERVER_PORT}"
    wait_for_server(local_url)

    webview.create_window(
        title="AI DJ Studio",
        url=local_url,
        width=1360,
        height=880,
        min_size=(960, 640),
        background_color="#0d0f14",
    )
    webview.start()


if __name__ == "__main__":
    main()
