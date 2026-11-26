(() => {
  const state = {
    mode: "browser", // "backend" | "browser"
    tracks: [],
    selectedTrackIds: new Set(),
    presets: [],
    selectedStyle: "club_house",
    remixResult: null,
    abMode: "remix", // "remix" | "original"
    wavesurfer: null,
    wsSocket: null,
  };

  // DOM References
  const el = {
    versionBadge: document.getElementById("version-badge"),
    engineStatusText: document.getElementById("engine-status-text"),
    trackCounter: document.getElementById("track-counter"),
    dropzone: document.getElementById("dropzone"),
    fileInput: document.getElementById("file-input"),
    ytUrlInput: document.getElementById("yt-url-input"),
    btnYtImport: document.getElementById("btn-yt-import"),
    uploadLoader: document.getElementById("upload-loader"),
    uploadLoaderText: document.getElementById("upload-loader-text"),
    trackList: document.getElementById("track-list"),
    presetGrid: document.getElementById("preset-grid"),
    toggleDemucs: document.getElementById("toggle-demucs"),
    btnGenerate: document.getElementById("btn-generate"),
    progressPct: document.getElementById("progress-pct"),
    progressFill: document.getElementById("progress-fill"),
    consoleLog: document.getElementById("console-log"),
    playerPanel: document.getElementById("player-panel"),
    playerMeta: document.getElementById("player-meta"),
    btnAbRemix: document.getElementById("btn-ab-remix"),
    btnAbOrig: document.getElementById("btn-ab-orig"),
    btnPlay: document.getElementById("btn-play"),
    btnStop: document.getElementById("btn-stop"),
    iconPlay: document.getElementById("icon-play"),
    iconPause: document.getElementById("icon-pause"),
    timeDisplay: document.getElementById("time-display"),
    dlWav: document.getElementById("dl-wav"),
    dlMp3: document.getElementById("dl-mp3"),
    btnLanQr: document.getElementById("btn-lan-qr"),
    modalQr: document.getElementById("modal-qr"),
    qrImg: document.getElementById("qr-img"),
    lanUrlInput: document.getElementById("lan-url-input"),
    btnCopyLan: document.getElementById("btn-copy-lan"),
    btnCheckUpdate: document.getElementById("btn-check-update"),
    modalUpdate: document.getElementById("modal-update"),
    updateBody: document.getElementById("update-body"),
  };

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "00:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function appendLog(msg, cls = "") {
    const line = document.createElement("div");
    line.className = `log-line ${cls}`.trim();
    const ts = new Date().toLocaleTimeString([], { hour12: false });
    line.textContent = `[${ts}] ${msg}`;
    el.consoleLog.appendChild(line);
    el.consoleLog.scrollTop = el.consoleLog.scrollHeight;
  }

  function initWaveSurfer() {
    if (state.wavesurfer || typeof WaveSurfer === "undefined") return;
    state.wavesurfer = WaveSurfer.create({
      container: "#waveform",
      waveColor: "rgba(148, 163, 184, 0.45)",
      progressColor: "#00f0ff",
      cursorColor: "#a855f7",
      barWidth: 2,
      barGap: 2,
      barRadius: 2,
      height: 76,
      normalize: true,
    });

    state.wavesurfer.on("ready", () => {
      const dur = state.wavesurfer.getDuration();
      el.timeDisplay.textContent = `00:00 / ${formatTime(dur)}`;
    });

    state.wavesurfer.on("audioprocess", () => {
      const cur = state.wavesurfer.getCurrentTime();
      const dur = state.wavesurfer.getDuration();
      el.timeDisplay.textContent = `${formatTime(cur)} / ${formatTime(dur)}`;
    });

    state.wavesurfer.on("play", () => {
      el.iconPlay.classList.add("hidden");
      el.iconPause.classList.remove("hidden");
    });

    state.wavesurfer.on("pause", () => {
      el.iconPlay.classList.remove("hidden");
      el.iconPause.classList.add("hidden");
    });

    state.wavesurfer.on("finish", () => {
      el.iconPlay.classList.remove("hidden");
      el.iconPause.classList.add("hidden");
    });
  }

  async function loadStudioInfo() {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2500);
      const res = await fetch("/api/info", { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error("No backend");
      const data = await res.json();
      state.mode = "backend";
      el.versionBadge.textContent = `v${data.version}`;
      el.qrImg.src = data.qr_data_uri;
      el.lanUrlInput.value = data.lan_url;

      const engineLabel = data.demucs_available ? "Demucs AI + DSP Ready" : "Offline DSP Engine Ready";
      el.engineStatusText.textContent = data.ffmpeg_ready ? engineLabel : `${engineLabel} (WAV)`;
      el.toggleDemucs.checked = Boolean(data.demucs_available);

      state.presets = data.presets || [];
      renderPresets();
    } catch {
      // Standalone GitHub Pages / Browser DSP Mode (works anywhere with zero backend)
      state.mode = "browser";
      el.versionBadge.textContent = "Web DSP";
      el.engineStatusText.textContent = "Browser DSP Ready (Works Anywhere)";
      el.toggleDemucs.checked = false;
      el.toggleDemucs.disabled = true;
      el.ytUrlInput.placeholder = "YouTube import requires local desktop app (drag & drop audio files above)";
      el.ytUrlInput.disabled = true;
      el.btnYtImport.disabled = true;
      el.btnLanQr.classList.add("hidden");

      state.presets = window.WebDJEngine ? window.WebDJEngine.PRESETS : [];
      renderPresets();
      appendLog("Running in 100% client-side Browser DSP mode (ready anywhere).", "success");
    }
  }

  function renderPresets() {
    el.presetGrid.innerHTML = "";
    state.presets.forEach((p) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `preset-card ${state.selectedStyle === p.id ? "active" : ""}`;
      btn.innerHTML = `
        <div class="preset-top">
          <span class="preset-title">${p.name}</span>
          <span class="preset-bpm">${Math.round(p.target_bpm)} BPM</span>
        </div>
        <div class="preset-desc">${p.description}</div>
      `;
      btn.addEventListener("click", () => {
        state.selectedStyle = p.id;
        renderPresets();
      });
      el.presetGrid.appendChild(btn);
    });
  }

  function renderTracks() {
    el.trackCounter.textContent = `${state.tracks.length} / 10 Tracks`;
    el.btnGenerate.disabled = state.selectedTrackIds.size === 0;

    if (state.tracks.length === 0) {
      el.trackList.innerHTML = `<div class="empty-state">No tracks loaded yet. Drop 1 track for a solo remix or 2+ tracks for a Camelot-matched mashup.</div>`;
      return;
    }

    el.trackList.innerHTML = "";
    state.tracks.forEach((t) => {
      const isSelected = state.selectedTrackIds.has(t.track_id);
      const card = document.createElement("div");
      card.className = `track-card ${isSelected ? "selected" : ""}`;

      const barsHtml = (t.energy_profile || [])
        .map((v) => `<div class="energy-bar" style="height: ${Math.max(12, Math.round(v * 100))}%"></div>`)
        .join("");

      card.innerHTML = `
        <div class="track-top">
          <label class="track-select-label">
            <input type="checkbox" ${isSelected ? "checked" : ""} />
            <span class="track-name" title="${t.filename}">${t.filename}</span>
          </label>
          <button class="track-remove" title="Remove track">&times;</button>
        </div>
        <div class="track-metrics">
          <span class="metric-chip bpm">${t.bpm} BPM</span>
          <span class="metric-chip camelot">${t.camelot} (${t.key_name})</span>
          <span class="metric-chip">${formatTime(t.duration_sec)}</span>
          <span class="metric-chip">${t.beat_count} beats</span>
        </div>
        <div class="energy-bars" title="Energy Profile">${barsHtml}</div>
      `;

      const checkbox = card.querySelector('input[type="checkbox"]');
      checkbox.addEventListener("change", () => {
        if (checkbox.checked) state.selectedTrackIds.add(t.track_id);
        else state.selectedTrackIds.delete(t.track_id);
        renderTracks();
      });

      const removeBtn = card.querySelector(".track-remove");
      removeBtn.addEventListener("click", async () => {
        if (state.mode === "backend") {
          await fetch(`/api/tracks/${t.track_id}`, { method: "DELETE" });
        }
        state.tracks = state.tracks.filter((x) => x.track_id !== t.track_id);
        state.selectedTrackIds.delete(t.track_id);
        renderTracks();
      });

      el.trackList.appendChild(card);
    });
  }

  async function handleFilesUpload(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    if (state.tracks.length + files.length > 10) {
      appendLog("Maximum 10 tracks allowed in the crate.", "error");
      return;
    }

    el.uploadLoader.classList.remove("hidden");
    el.uploadLoaderText.textContent = `Analyzing ${files.length} track(s) (BPM, Camelot Key & Beatgrid)...`;

    try {
      let analyzedTracks = [];
      if (state.mode === "browser") {
        for (const f of files) {
          analyzedTracks.push(await window.WebDJEngine.analyzeFile(f));
        }
      } else {
        const formData = new FormData();
        files.forEach((f) => formData.append("files", f));
        const res = await fetch("/api/upload", { method: "POST", body: formData });
        const data = await res.json();
        if (!res.ok) throw new Error(data.detail || "Upload failed");
        analyzedTracks = data.tracks;
      }

      analyzedTracks.forEach((t) => {
        state.tracks.push(t);
        state.selectedTrackIds.add(t.track_id);
        appendLog(`Analyzed ${t.filename}: ${t.bpm} BPM | Key ${t.camelot} (${t.key_name})`);
      });

      if (state.tracks.length >= 2 && state.selectedStyle === "club_house") {
        state.selectedStyle = "festival_mashup";
        renderPresets();
      }
      renderTracks();
    } catch (err) {
      appendLog(`Upload error: ${err.message}`, "error");
    } finally {
      el.uploadLoader.classList.add("hidden");
      el.fileInput.value = "";
    }
  }

  async function importYouTube() {
    const url = (el.ytUrlInput.value || "").trim();
    if (!url) return;
    if (state.tracks.length >= 10) {
      appendLog("Maximum 10 tracks allowed in the crate.", "error");
      return;
    }

    el.btnYtImport.disabled = true;
    el.uploadLoader.classList.remove("hidden");
    el.uploadLoaderText.textContent = "Downloading YouTube audio & analyzing BPM/Key...";

    try {
      const res = await fetch("/api/import-youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "YouTube import failed");

      data.tracks.forEach((t) => {
        state.tracks.push(t);
        state.selectedTrackIds.add(t.track_id);
        appendLog(`Imported from YouTube: ${t.filename} (${t.bpm} BPM | ${t.camelot})`);
      });
      if (state.tracks.length >= 2 && state.selectedStyle === "club_house") {
        state.selectedStyle = "festival_mashup";
        renderPresets();
      }
      el.ytUrlInput.value = "";
      renderTracks();
    } catch (err) {
      appendLog(`YouTube import error: ${err.message}`, "error");
    } finally {
      el.btnYtImport.disabled = false;
      el.uploadLoader.classList.add("hidden");
    }
  }

  async function startRemix() {
    const trackIds = Array.from(state.selectedTrackIds);
    if (!trackIds.length) return;

    el.btnGenerate.disabled = true;
    el.progressFill.style.width = "3%";
    el.progressPct.textContent = "3%";
    el.consoleLog.innerHTML = "";
    appendLog(`Starting ${state.selectedStyle} job with ${trackIds.length} track(s)...`);

    if (state.mode === "browser") {
      try {
        const selectedTracks = state.tracks.filter((t) => state.selectedTrackIds.has(t.track_id));
        const res = await window.WebDJEngine.renderRemix(selectedTracks, state.selectedStyle, (stage, pct, msg) => {
          el.progressFill.style.width = `${pct}%`;
          el.progressPct.textContent = `${pct}%`;
          appendLog(msg, stage === "complete" ? "success" : "");
        });
        onRemixCompleted(res);
      } catch (err) {
        appendLog(`Browser DSP error: ${err.message}`, "error");
      } finally {
        el.btnGenerate.disabled = false;
      }
      return;
    }

    try {
      const res = await fetch("/api/remix", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          track_ids: trackIds,
          style_id: state.selectedStyle,
          use_demucs: el.toggleDemucs.checked,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Remix start failed");

      subscribeJobProgress(data.job_id);
    } catch (err) {
      appendLog(`Failed to start job: ${err.message}`, "error");
      el.btnGenerate.disabled = false;
    }
  }

  function subscribeJobProgress(jobId) {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${proto}//${location.host}/ws/progress/${jobId}`;
    let lastMsg = "";

    const handlePayload = (payload) => {
      const pct = payload.percent ?? 0;
      el.progressFill.style.width = `${pct}%`;
      el.progressPct.textContent = `${pct}%`;

      if (payload.message && payload.message !== lastMsg) {
        lastMsg = payload.message;
        const cls = payload.status === "completed" ? "success" : payload.status === "failed" ? "error" : "";
        appendLog(payload.message, cls);
      }

      if (payload.status === "completed" && payload.result) {
        onRemixCompleted(payload.result);
        el.btnGenerate.disabled = false;
      } else if (payload.status === "failed") {
        el.btnGenerate.disabled = false;
      }
    };

    try {
      const ws = new WebSocket(wsUrl);
      state.wsSocket = ws;
      ws.onmessage = (ev) => handlePayload(JSON.parse(ev.data));
      ws.onerror = () => pollJobFallback(jobId, handlePayload);
    } catch {
      pollJobFallback(jobId, handlePayload);
    }
  }

  function pollJobFallback(jobId, onUpdate) {
    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/api/jobs/${jobId}`);
        const data = await res.json();
        onUpdate(data);
        if (data.status === "completed" || data.status === "failed") {
          clearInterval(timer);
        }
      } catch {
        clearInterval(timer);
      }
    }, 1000);
  }

  function onRemixCompleted(result) {
    state.remixResult = result;
    state.abMode = "remix";
    initWaveSurfer();

    el.playerPanel.classList.remove("player-disabled");
    el.btnPlay.disabled = false;
    el.btnStop.disabled = false;
    el.btnAbRemix.disabled = false;
    el.btnAbOrig.disabled = false;
    el.btnAbRemix.classList.add("active");
    el.btnAbOrig.classList.remove("active");

    el.dlWav.href = result.wav_url;
    el.dlWav.download = result.wav_file || "ai_dj_remix.wav";
    el.dlWav.classList.remove("disabled");
    if (result.mp3_url) {
      el.dlMp3.href = result.mp3_url;
      el.dlMp3.classList.remove("disabled");
    } else {
      el.dlMp3.removeAttribute("href");
      el.dlMp3.classList.add("disabled");
    }

    el.playerMeta.textContent = `${result.style.name} • ${Math.round(result.target_bpm)} BPM • ${formatTime(result.duration_sec)} • Engine: ${result.separation_engine}`;

    if (state.wavesurfer) {
      state.wavesurfer.load(result.wav_url);
    }
  }

  function switchAB(mode) {
    if (!state.remixResult || !state.wavesurfer || state.abMode === mode) return;
    const wasPlaying = state.wavesurfer.isPlaying();
    const currentTime = state.wavesurfer.getCurrentTime();
    state.abMode = mode;

    el.btnAbRemix.classList.toggle("active", mode === "remix");
    el.btnAbOrig.classList.toggle("active", mode === "original");

    let url = state.remixResult.wav_url;
    if (mode === "original") {
      const firstId = Array.from(state.selectedTrackIds)[0];
      const orig = state.tracks.find((t) => t.track_id === firstId);
      if (orig) url = orig.audio_url;
    }

    state.wavesurfer.once("ready", () => {
      const dur = state.wavesurfer.getDuration();
      if (dur > 0 && currentTime < dur) {
        state.wavesurfer.setTime(currentTime);
      }
      if (wasPlaying) state.wavesurfer.play();
    });
    state.wavesurfer.load(url);
  }

  async function openUpdateModal() {
    el.modalUpdate.classList.remove("hidden");
    el.updateBody.innerHTML = `<p class="panel-desc">Checking GitHub Releases API...</p>`;
    try {
      const res = await fetch("/api/updates/check");
      const data = await res.json();

      if (data.error) {
        el.updateBody.innerHTML = `<p class="panel-desc" style="color:#fb7185">${data.error}</p>`;
        return;
      }

      if (!data.update_available) {
        el.updateBody.innerHTML = `
          <p class="panel-desc">You are running the latest version (<strong>v${data.current_version}</strong>).</p>
          <p class="panel-desc" style="margin-top:8px">Repository: <code>${data.repo}</code></p>
        `;
        return;
      }

      const notes = (data.release_notes || "New release available.").slice(0, 320);
      el.updateBody.innerHTML = `
        <p class="panel-desc">New version available: <strong style="color:#00f0ff">v${data.latest_version}</strong> (Current: v${data.current_version})</p>
        <div class="console-log" style="margin:12px 0;height:auto;max-height:140px">${notes}</div>
        <button id="btn-apply-update" class="btn btn-primary-neon">Download &amp; Install Update</button>
      `;

      const applyBtn = document.getElementById("btn-apply-update");
      applyBtn.addEventListener("click", async () => {
        if (!data.asset || !data.asset.download_url) {
          window.open(data.html_url, "_blank");
          return;
        }
        applyBtn.disabled = true;
        applyBtn.textContent = "Downloading Installer...";
        const applyRes = await fetch("/api/updates/apply", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            download_url: data.asset.download_url,
            asset_name: data.asset.name,
          }),
        });
        const applyData = await applyRes.json();
        el.updateBody.innerHTML = `<p class="panel-desc" style="color:#34d399">${applyData.message}</p>`;
      });
    } catch (err) {
      el.updateBody.innerHTML = `<p class="panel-desc" style="color:#fb7185">Update check failed: ${err.message}</p>`;
    }
  }

  // Event Wiring
  el.dropzone.addEventListener("click", () => el.fileInput.click());
  el.fileInput.addEventListener("change", (e) => handleFilesUpload(e.target.files));
  el.dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    el.dropzone.classList.add("drag-over");
  });
  el.dropzone.addEventListener("dragleave", () => el.dropzone.classList.remove("drag-over"));
  el.dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    el.dropzone.classList.remove("drag-over");
    handleFilesUpload(e.dataTransfer.files);
  });

  el.btnGenerate.addEventListener("click", startRemix);
  el.btnYtImport.addEventListener("click", importYouTube);
  el.ytUrlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") importYouTube();
  });
  el.btnPlay.addEventListener("click", () => state.wavesurfer && state.wavesurfer.playPause());
  el.btnStop.addEventListener("click", () => state.wavesurfer && state.wavesurfer.stop());
  el.btnAbRemix.addEventListener("click", () => switchAB("remix"));
  el.btnAbOrig.addEventListener("click", () => switchAB("original"));

  el.btnLanQr.addEventListener("click", () => el.modalQr.classList.remove("hidden"));
  el.btnCheckUpdate.addEventListener("click", openUpdateModal);
  el.btnCopyLan.addEventListener("click", async () => {
    await navigator.clipboard.writeText(el.lanUrlInput.value);
    el.btnCopyLan.textContent = "Copied!";
    setTimeout(() => (el.btnCopyLan.textContent = "Copy"), 1500);
  });

  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.getElementById(btn.getAttribute("data-close")).classList.add("hidden");
    });
  });

  loadStudioInfo();
})();
