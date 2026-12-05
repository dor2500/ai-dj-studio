/* AI DJ Studio – application / UI */
(function () {
  'use strict';
  const APP_VERSION = '2.0.0';
  const REPO = 'dor2500/ai-dj-studio';
  const { Engine, Deck, clamp } = window.DJEngine;
  const { Knob, VSlider, HSlider } = window.Widgets;
  const { t } = window.I18N;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const host = window.host || null;
  const SELFTEST = new URLSearchParams(location.search).has('selftest');
  I18N.apply();

  // ---------------- audio ----------------
  const ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 44100 });
  const eng = new Engine(ctx);
  const decks = { A: new Deck(eng, eng.ch.A), B: new Deck(eng, eng.ch.B) };
  const other = id => id === 'A' ? 'B' : 'A';
  const resume = () => { if (ctx.state !== 'running') ctx.resume(); };
  document.addEventListener('pointerdown', resume, true);
  document.addEventListener('keydown', resume, true);

  // ---------------- helpers ----------------
  const fmt = (s, tenths = true) => {
    s = Math.max(0, s || 0);
    const m = Math.floor(s / 60), r = s - m * 60;
    return String(m).padStart(2, '0') + ':' + (tenths ? r.toFixed(1).padStart(4, '0') : String(Math.floor(r)).padStart(2, '0'));
  };
  let toastT;
  function toast(msg, ms = 2600) {
    const el = $('#toast'); el.textContent = msg; el.classList.add('show');
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), ms);
  }
  function modal(html, closable = true) {
    $('#modal .modal-body').innerHTML = html;
    $('#modal .modal-close').style.display = closable ? '' : 'none';
    $('#modal').classList.remove('hidden');
  }
  const closeModal = () => $('#modal').classList.add('hidden');
  $('#modal .modal-close').onclick = closeModal;
  const esc = s => String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function parseName(name) {
    const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ');
    const i = base.indexOf(' - ');
    return i > 0 ? { artist: base.slice(0, i).trim(), title: base.slice(i + 3).trim() } : { artist: '', title: base.trim() };
  }
  const store = {
    get(k, d) { try { const v = localStorage.getItem('aidj.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem('aidj.' + k, JSON.stringify(v)); } catch {} }
  };
  async function saveBytes(data, name, filters) {
    if (host) return host.saveFile(data, name, filters);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data]));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return name;
  }

  // ---------------- library ----------------
  let cache = store.get('cache', {});
  const saveCache = () => store.set('cache', cache);
  const library = [];
  const byId = new Map();
  let nextId = 1;
  const automix = [];  // ids
  let view = 'library', selected = null, sortKey = null, sortAsc = true;
  const cacheKey = it => it.path ? `${it.path}|${it.size}|${Math.round(it.mtime || 0)}` : `file:${it.name}|${it.size}`;
  const AUDIO_RE = /\.(mp3|wav|flac|ogg|m4a|aac|opus|webm)$/i;

  function addItems(files) {
    const added = [];
    for (const f of files) {
      const key = f.path || ('file:' + f.name + f.size);
      const existing = library.find(x => (x.path || ('file:' + x.name + x.size)) === key);
      if (existing) { added.push(existing); continue; }
      const it = Object.assign({ id: nextId++, size: 0, mtime: 0 }, f, parseName(f.name));
      const c = cache[cacheKey(it)];
      it.info = c && c.bpm ? c : null;
      if (c && c.tags) Object.assign(it, c.tags);
      library.push(it); byId.set(it.id, it); added.push(it);
      if (!(c && c.tags)) tagQueue.push(it);
    }
    pumpTags();
    renderList();
    return added;
  }

  // ---- background ID3 tag reading ----
  const tagQueue = [];
  let tagBusy = false, tagRender = 0;
  async function pumpTags() {
    if (tagBusy) return; tagBusy = true;
    while (tagQueue.length) {
      const it = tagQueue.shift();
      if (!/\.mp3$/i.test(it.name)) continue;
      try {
        let ab;
        if (it.file) {
          const h = await it.file.slice(0, 262144).arrayBuffer(), tl = await it.file.slice(Math.max(0, it.file.size - 128)).arrayBuffer();
          const u = new Uint8Array(h.byteLength + tl.byteLength); u.set(new Uint8Array(h)); u.set(new Uint8Array(tl), h.byteLength); ab = u.buffer;
        } else if (host) ab = await host.readHead(it.path);
        if (ab) applyTags(it, ID3.read(ab));
      } catch (e) { /* unreadable tag – keep file name */ }
      if (performance.now() - tagRender > 400) { tagRender = performance.now(); renderList(); }
    }
    tagBusy = false; renderList();
  }
  function applyTags(it, tags) {
    if (tags.title) it.title = tags.title;
    if (tags.artist) it.artist = tags.artist;
    const k = cacheKey(it);
    cache[k] = Object.assign(cache[k] || {}, { tags: { title: it.title, artist: it.artist } });
    clearTimeout(applyTags.t); applyTags.t = setTimeout(saveCache, 800);
  }

  // decoded buffers (memory heavy → small LRU)
  const bufCache = new Map();
  async function getDecoded(it, onProgress) {
    if (bufCache.has(it.id)) { const v = bufCache.get(it.id); bufCache.delete(it.id); bufCache.set(it.id, v); return v; }
    let ab;
    if (it.file) ab = await it.file.arrayBuffer();
    else ab = await host.readFile(it.path);
    try { applyTags(it, ID3.read(ab)); } catch {}
    const buffer = await ctx.decodeAudioData(ab);
    const chans = [];
    for (let c = 0; c < Math.min(2, buffer.numberOfChannels); c++) chans.push(buffer.getChannelData(c));
    const an = await Analyzer.analyze(chans, buffer.sampleRate, onProgress);
    it.info = { bpm: an.bpm, key: an.key.name, camelot: an.key.camelot, duration: an.duration };
    const k = cacheKey(it);
    cache[k] = Object.assign(cache[k] || {}, it.info); saveCache();
    const v = { buffer, an };
    bufCache.set(it.id, v);
    while (bufCache.size > 5) {
      const old = [...bufCache.keys()].find(k2 => !Object.values(decks).some(d => d.meta && d.meta.id === k2));
      if (old == null) break;
      bufCache.delete(old);
    }
    return v;
  }

  // ---------------- list rendering ----------------
  function keyClass(it) {
    const ref = (decks.A.playing && decks.A.an) ? decks.A.an.key : (decks.B.playing && decks.B.an) ? decks.B.an.key : null;
    if (!ref || !it.info) return '';
    const k = { camNum: parseInt(it.info.camelot), camLetter: it.info.camelot.slice(-1) };
    const c = Analyzer.keyCompat(ref, k);
    return c.score >= 0.85 ? 'k-ok' : c.score >= 0.5 ? 'k-near' : '';
  }
  function renderList() {
    const q = $('#search').value.trim().toLowerCase();
    let items = (view === 'automix' ? automix.map(id => byId.get(id)) : library).map((it, i) => ({ it, i }));
    if (sortKey && sortKey !== 'n') {
      const val = ({ it }) => sortKey === 'title' ? it.title.toLowerCase() : sortKey === 'artist' ? (it.artist || '').toLowerCase()
        : sortKey === 'bpm' ? (it.info ? it.info.bpm : 1e9) : sortKey === 'key' ? (it.info ? parseInt(it.info.camelot) * 2 + (it.info.camelot.endsWith('B') ? 1 : 0) : 1e9)
          : (it.info ? it.info.duration : 1e9);
      items.sort((a, b) => { const x = val(a), y = val(b); return (x < y ? -1 : x > y ? 1 : 0) * (sortAsc ? 1 : -1); });
    } else if (sortKey === 'n' && !sortAsc) items.reverse();
    const rows = [];
    for (const { it, i } of items) {
      if (q && !(it.title + ' ' + it.artist).toLowerCase().includes(q)) continue;
      const cls = [];
      if (it.id === selected) cls.push('sel');
      if (decks.A.meta && decks.A.meta.id === it.id) cls.push('onA');
      if (decks.B.meta && decks.B.meta.id === it.id) cls.push('onB');
      const inf = it.info;
      rows.push(`<tr data-id="${it.id}" class="${cls.join(' ')}" draggable="true"><td>${i + 1}</td><td>${esc(it.title)}</td><td>${esc(it.artist)}</td>` +
        `<td>${inf ? inf.bpm.toFixed(1) : ''}</td><td class="${keyClass(it)}">${inf ? inf.camelot : ''}</td><td>${inf ? fmt(inf.duration, false) : ''}</td></tr>`);
    }
    $('#list tbody').innerHTML = rows.join('');
    $('#libCount').textContent = library.length;
    $('#amCount').textContent = automix.length;
    $('#emptyHint').classList.toggle('hidden', items.length > 0);
    $('#listWrap').classList.toggle('am', view === 'automix');
    $$('#list th').forEach(th => { th.classList.toggle('sorted', th.dataset.sort === sortKey); th.classList.toggle('asc', sortAsc); });
  }
  $$('#list th').forEach(th => th.onclick = () => {
    if (sortKey === th.dataset.sort) sortAsc = !sortAsc; else { sortKey = th.dataset.sort; sortAsc = true; }
    renderList();
  });
  $('#search').addEventListener('input', renderList);
  $('#list tbody').addEventListener('click', e => {
    const tr = e.target.closest('tr'); if (!tr) return;
    selected = +tr.dataset.id; renderList();
  });
  $('#list tbody').addEventListener('dblclick', e => {
    const tr = e.target.closest('tr'); if (!tr) return;
    const it = byId.get(+tr.dataset.id);
    const target = !decks.A.playing ? 'A' : !decks.B.playing ? 'B' : null;
    if (!target) return toast(t('bothPlaying'));
    loadToDeck(target, it);
  });
  $('#list tbody').addEventListener('dragstart', e => {
    const tr = e.target.closest('tr'); if (!tr) return;
    e.dataTransfer.setData('text/aidj-id', tr.dataset.id);
  });
  $$('.src-item').forEach(el => el.onclick = () => {
    $$('.src-item').forEach(x => x.classList.toggle('active', x === el));
    view = el.dataset.view; renderList();
  });
  const sel = () => selected != null ? byId.get(selected) : null;
  $('#btnToA').onclick = () => sel() ? loadToDeck('A', sel()) : toast(t('selectFirst'));
  $('#btnToB').onclick = () => sel() ? loadToDeck('B', sel()) : toast(t('selectFirst'));
  $('#btnToAM').onclick = () => {
    if (!sel()) return toast(t('selectFirst'));
    automix.push(sel().id); renderList(); toast(t('addedAM', { n: automix.length }));
  };
  $('#btnClearAM').onclick = () => { automix.length = 0; amIndex = -1; renderList(); };
  const fromInput = files => Array.from(files).filter(f => AUDIO_RE.test(f.name))
    .map(f => ({ file: f, name: f.name, size: f.size, mtime: f.lastModified }));
  $('#srcFolder').onclick = async () => {
    if (!host) return $('#inFolder').click();
    const r = await host.pickFolder(); if (!r) return;
    addItems(r.files);
    $('#folderName').textContent = r.folder;
    store.set('folder', r.folder);
    toast(t('tracksFound', { n: r.files.length }));
  };
  $('#srcFiles').onclick = async () => {
    if (!host) return $('#inFiles').click();
    addItems(await host.pickFiles());
  };
  $('#inFiles').onchange = e => { addItems(fromInput(e.target.files)); e.target.value = ''; };
  $('#inFolder').onchange = e => { const f = fromInput(e.target.files); addItems(f); toast(t('tracksFound', { n: f.length })); e.target.value = ''; };
  $('#btnAnalyzeAll').onclick = async () => {
    const todo = library.filter(it => !it.info);
    if (!todo.length) return toast(t('allAnalyzed'));
    for (let i = 0; i < todo.length; i++) {
      $('#btnAnalyzeAll').textContent = t('analyzingN', { i: i + 1, n: todo.length });
      try { await getDecoded(todo[i]); } catch (e) { console.warn(e); }
      renderList();
    }
    $('#btnAnalyzeAll').textContent = t('analyzeAll');
  };

  // drag & drop from Explorer
  function filesFromDrop(e) {
    const out = [];
    for (const f of e.dataTransfer.files) {
      if (!AUDIO_RE.test(f.name)) continue;
      const p = host ? host.pathForFile(f) : '';
      out.push(p ? { path: p, name: f.name, size: f.size, mtime: f.lastModified } : { file: f, name: f.name, size: f.size, mtime: f.lastModified });
    }
    return out;
  }
  document.addEventListener('dragover', e => e.preventDefault());
  document.addEventListener('drop', e => e.preventDefault());
  $('#listWrap').addEventListener('drop', e => {
    const items = addItems(filesFromDrop(e));
    if (view === 'automix') { items.forEach(it => automix.push(it.id)); renderList(); }
  });

  // ---------------- decks UI ----------------
  const ui = {};
  for (const id of ['A', 'B']) ui[id] = makeDeckUI(id);

  function deckStateText(an) { return t('deckState', { bars: an.nBars, intro: an.introEndBar, outro: an.outroStartBar + 1 }); }
  async function loadToDeck(id, it) {
    const d = decks[id];
    if (d.isRunning() && ai && (ai.from === id || ai.to === id)) return toast(t('deckInMix', { d: id }));
    if (d.isRunning()) return toast(t('deckPlaying', { d: id }));
    const u = ui[id];
    u.title.textContent = it.title; u.artist.textContent = it.artist || t('loading');
    u.state.textContent = t('loading'); u.loading = true;
    try {
      const { buffer, an } = await getDecoded(it, p => { u.state.textContent = t('analyzing', { p: Math.round(p * 100) }); });
      d.load(buffer, an, it);
      eng.set(id, 'gain', an.gain);
      u.renderOverview();
      u.state.textContent = deckStateText(an);
      u.title.textContent = it.title;
      u.artist.textContent = it.artist || ' ';
      u.key.textContent = an.key.camelot;
      u.key.title = an.key.name;
      u.pitch.set(0, true);
      renderList(); updateCompat();
    } catch (e) {
      console.error(e);
      u.state.textContent = t('cantDecode');
      toast(t('cantOpen', { n: it.name }));
    }
    u.loading = false;
    return d;
  }

  function makeDeckUI(id) {
    const root = $('#deck' + id), d = decks[id];
    const u = {
      root, title: $('.t-title', root), artist: $('.t-artist', root), bpm: $('.bpm-v', root), key: $('.keyb', root),
      ov: $('.overview', root), jog: $('.jog', root), el: $('.t-el', root), rem: $('.t-rem', root),
      pitchVal: $('.pitch-val', root), state: $('.analysis-state', root), play: $('.tp.play', root),
      sync: $('.tp.sync', root), cue: $('.tp.cue', root), range: 8, ovImg: null, jogTouch: false
    };
    u.pitch = new VSlider($('.vslider.pitch', root), {
      min: -1, max: 1, value: 0, def: 0,
      onChange: v => { if (!d.buffer) return; d.setRate(1 + v * u.range / 100); }
    });
    $('.range', root).onclick = e => {
      u.range = u.range === 8 ? 16 : u.range === 16 ? 50 : 8;
      e.target.textContent = '±' + u.range;
    };
    u.play.onclick = () => { if (d.buffer) { if (d.playing && ai && ai.from === id) cancelAI(); d.toggle(); } };
    u.cue.onclick = () => {
      if (!d.buffer) return;
      if (d.playing) { d.pause(); d.seek(d.cue); }
      else {
        let p = d.pos();
        if (d.an) { const nb = d.nearestBeatPos(p); if (Math.abs(nb - p) < 0.08) p = nb; }
        d.cue = p; d.seek(p);
        u.cue.classList.add('flash'); setTimeout(() => u.cue.classList.remove('flash'), 150);
      }
    };
    u.sync.onclick = () => {
      const o = decks[other(id)];
      if (!d.an || !o.an) return toast(t('loadBoth'));
      d.syncTo(o);
      u.sync.classList.add('on'); setTimeout(() => u.sync.classList.remove('on'), 400);
    };
    $$('.hotcues button', root).forEach((b, i) => {
      b.onclick = () => {
        if (!d.buffer) return;
        if (d.hotcues[i] == null) {
          let p = d.pos(); if (d.an) { const nb = d.nearestBeatPos(p); if (Math.abs(nb - p) < 0.08) p = nb; }
          d.hotcues[i] = p;
        } else { d.seek(d.hotcues[i]); if (!d.playing) d.play(); }
      };
      b.oncontextmenu = e => { e.preventDefault(); d.hotcues[i] = null; };
    });
    $$('.loops button', root).forEach(b => b.onclick = () => {
      if (!d.an) return;
      const n = +b.dataset.b;
      if (!n) d.exitLoop(); else d.setLoop(n);
    });
    $$('.jumps button', root).forEach(b => b.onclick = () => {
      if (!d.an) return;
      d.seek(d.pos() + (+b.dataset.j) * d.an.beatLen);
    });
    u.ov.addEventListener('pointerdown', e => {
      if (!d.buffer) return;
      const r = u.ov.getBoundingClientRect();
      d.seek((e.clientX - r.left) / r.width * d.duration);
    });
    // jog wheel
    let lastAng = 0, lastT = 0;
    const angOf = e => { const r = u.jog.getBoundingClientRect(); return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2); };
    u.jog.addEventListener('pointerdown', e => {
      if (!d.buffer) return;
      u.jogTouch = true; lastAng = angOf(e); lastT = performance.now(); u.jog.setPointerCapture(e.pointerId);
      u.jogBase = d.rateAt(ctx.currentTime);
    });
    u.jog.addEventListener('pointermove', e => {
      if (!u.jogTouch) return;
      const a = angOf(e); let da = a - lastAng; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      const now = performance.now(), dt = Math.max(1, now - lastT) / 1000;
      lastAng = a; lastT = now;
      const turns = da / (2 * Math.PI);
      if (d.playing) d.setRate(u.jogBase * (1 + clamp(turns / dt / 0.5556 * 0.12, -0.25, 0.25)));
      else d.seek(d.pos() + turns / 0.5556);
    });
    const jogUp = () => { if (u.jogTouch && d.playing) d.setRate(u.jogBase); u.jogTouch = false; };
    u.jog.addEventListener('pointerup', jogUp); u.jog.addEventListener('pointercancel', jogUp);
    u.jog.addEventListener('wheel', e => { e.preventDefault(); if (d.buffer) d.seek(d.pos() + Math.sign(e.deltaY) * (d.an ? d.an.beatLen / 4 : 0.05)); }, { passive: false });
    root.addEventListener('dragover', e => { e.preventDefault(); root.classList.add('drop'); });
    root.addEventListener('dragleave', () => root.classList.remove('drop'));
    root.addEventListener('drop', e => {
      e.preventDefault(); root.classList.remove('drop');
      const lid = e.dataTransfer.getData('text/aidj-id');
      if (lid) return loadToDeck(id, byId.get(+lid));
      const items = addItems(filesFromDrop(e));
      if (items[0]) loadToDeck(id, items[0]);
    });

    // ---- drawing ----
    const color = id === 'A' ? [43, 196, 255] : [255, 138, 43];
    u.renderOverview = () => {
      const cv = u.ov, dpr = devicePixelRatio || 1;
      const W = Math.max(50, Math.floor(cv.clientWidth * dpr)), H = Math.floor(cv.clientHeight * dpr);
      const off = document.createElement('canvas'); off.width = W; off.height = H;
      const g = off.getContext('2d');
      const an = d.an; if (!an) return;
      const wv = an.wave, n = wv.peak.length;
      const mid = H / 2;
      for (let x = 0; x < W; x++) {
        const i0 = Math.floor(x / W * n), i1 = Math.max(i0 + 1, Math.floor((x + 1) / W * n));
        let pk = 0, mi = 0, hi = 0;
        for (let i = i0; i < i1; i++) { pk = Math.max(pk, wv.peak[i]); mi += wv.mid[i]; hi += wv.high[i]; }
        const c = i1 - i0; mi /= c; hi /= c;
        const h = pk / 255 * mid * 0.95;
        g.fillStyle = `rgb(${color[0] * 0.45 | 0},${color[1] * 0.45 | 0},${color[2] * 0.45 | 0})`;
        g.fillRect(x, mid - h, 1, h * 2);
        const hm = Math.min(h, (mi / 255) * mid * 0.9);
        g.fillStyle = `rgb(${color})`; g.fillRect(x, mid - hm, 1, hm * 2);
        const hh = Math.min(hm, (hi / 255) * mid * 0.6);
        g.fillStyle = '#e8f4ff'; g.fillRect(x, mid - hh, 1, hh * 2);
      }
      const xb = tt => tt / an.duration * W;
      g.fillStyle = '#3ddc84'; g.fillRect(xb(an.downbeat + an.introEndBar * an.barLen), 0, 2 * dpr, H);
      g.fillStyle = '#ff4d5e'; g.fillRect(xb(an.downbeat + an.outroStartBar * an.barLen), 0, 2 * dpr, H);
      u.ovImg = off;
    };
    u.drawOverview = () => {
      const cv = u.ov, dpr = devicePixelRatio || 1;
      const W = Math.floor(cv.clientWidth * dpr), H = Math.floor(cv.clientHeight * dpr);
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; if (d.an) u.renderOverview(); }
      const g = cv.getContext('2d');
      g.clearRect(0, 0, W, H);
      if (!d.buffer || !u.ovImg) return;
      g.drawImage(u.ovImg, 0, 0);
      const x = d.pos() / d.duration * W;
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, 0, x, H);
      const reg = aiRegion(id);
      if (reg) { g.fillStyle = 'rgba(176,123,255,0.35)'; g.fillRect(reg[0] / d.duration * W, 0, Math.max(2, (reg[1] - reg[0]) / d.duration * W), H); }
      if (d.loop) { g.fillStyle = 'rgba(255,204,51,0.4)'; g.fillRect(d.loop.start / d.duration * W, 0, Math.max(2, (d.loop.end - d.loop.start) / d.duration * W), H); }
      g.fillStyle = '#ffcc33'; g.fillRect(d.cue / d.duration * W - 1, 0, 2, 6 * dpr);
      d.hotcues.forEach(h => { if (h != null) { g.fillStyle = '#fff'; g.fillRect(h / d.duration * W - 1, H - 6 * dpr, 2, 6 * dpr); } });
      g.fillStyle = '#fff'; g.fillRect(x - 1, 0, 2, H);
    };
    u.drawJog = () => {
      const cv = u.jog, dpr = devicePixelRatio || 1;
      const W = Math.floor(cv.clientWidth * dpr), H = Math.floor(cv.clientHeight * dpr);
      if (!W || !H) return;
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
      const g = cv.getContext('2d');
      g.clearRect(0, 0, W, H);
      const R = Math.min(W, H) / 2 - 4 * dpr, cx = W / 2, cy = H / 2;
      const pos = d.buffer ? d.pos() : 0;
      g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fillStyle = '#0a0b0d'; g.fill();
      const frac = d.buffer ? pos / d.duration : 0;
      g.lineWidth = 5 * dpr;
      g.beginPath(); g.arc(cx, cy, R - 4 * dpr, -Math.PI / 2, Math.PI * 1.5); g.strokeStyle = '#1d2128'; g.stroke();
      const remain = d.buffer ? d.duration - pos : 99;
      g.beginPath(); g.arc(cx, cy, R - 4 * dpr, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      g.strokeStyle = remain < 30 && d.playing && (Math.floor(performance.now() / 400) % 2) ? '#ff4d5e' : `rgb(${color})`;
      g.stroke();
      const pr = R - 12 * dpr;
      const grd = g.createRadialGradient(cx - pr * 0.3, cy - pr * 0.4, pr * 0.1, cx, cy, pr);
      grd.addColorStop(0, '#3a3f47'); grd.addColorStop(0.6, '#1b1e23'); grd.addColorStop(1, '#0f1114');
      g.beginPath(); g.arc(cx, cy, pr, 0, Math.PI * 2); g.fillStyle = grd; g.fill();
      g.lineWidth = 1;
      for (let r = pr * 0.45; r < pr * 0.97; r += 3 * dpr) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,0.035)'; g.stroke(); }
      const ang = pos * 0.5556 * Math.PI * 2 - Math.PI / 2;
      g.save(); g.translate(cx, cy); g.rotate(ang);
      g.fillStyle = '#fff'; g.fillRect(pr * 0.5, -2 * dpr, pr * 0.46, 4 * dpr);
      g.restore();
      g.beginPath(); g.arc(cx, cy, pr * 0.36, 0, Math.PI * 2);
      g.fillStyle = `rgba(${color},0.9)`; g.fill();
      g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `800 ${Math.round(pr * 0.22)}px Segoe UI`; g.fillText(id, cx, cy - pr * 0.08);
      if (d.an) {
        g.font = `700 ${Math.round(pr * 0.09)}px Consolas`;
        const beat = Math.floor(d.beatIndexAt(pos) - (d.an.downbeat - d.an.firstBeat) / d.an.beatLen);
        const bar = Math.floor(beat / 4) + 1, bt = ((beat % 4) + 4) % 4 + 1;
        g.fillText(`${bar}.${bt}`, cx, cy + pr * 0.15);
        for (let i = 0; i < 4; i++) {
          const a = -Math.PI / 2 + i * Math.PI / 2;
          g.beginPath(); g.arc(cx + Math.cos(a) * pr * 0.42, cy + Math.sin(a) * pr * 0.42, 3 * dpr, 0, Math.PI * 2);
          g.fillStyle = i === bt - 1 && d.playing ? '#fff' : 'rgba(255,255,255,0.15)'; g.fill();
        }
      }
      if (u.jogTouch) { g.beginPath(); g.arc(cx, cy, pr, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,0.4)'; g.lineWidth = 2 * dpr; g.stroke(); }
    };
    u.frame = () => {
      const tm = ctx.currentTime;
      if (d.buffer) {
        const pos = d.pos();
        u.el.textContent = fmt(pos); u.rem.textContent = '-' + fmt(d.duration - pos);
        const rate = d.rateAt(tm);
        u.bpm.textContent = d.an ? (d.an.bpm * rate).toFixed(1) : '---.-';
        const pct = (rate - 1) * 100;
        u.pitchVal.textContent = (pct >= 0 ? '+' : '') + pct.toFixed(pct > -10 && pct < 10 ? 2 : 1) + '%';
        if (!u.pitch.dragging && !u.jogTouch) u.pitch.set(clamp(pct / u.range, -1, 1));
      }
      u.play.classList.toggle('on', d.playing);
      $$('.loops button', root).forEach(b => b.classList.toggle('on', !!(d.loop && d.an && +b.dataset.b && Math.abs((d.loop.end - d.loop.start) - b.dataset.b * d.an.beatLen) < 1e-3)));
      $$('.hotcues button', root).forEach((b, i) => b.classList.toggle('set', d.hotcues[i] != null));
      u.drawOverview(); u.drawJog();
    };
    return u;
  }

  // ---------------- mixer UI ----------------
  const knobs = [];
  $$('.strip').forEach(strip => {
    const ch = strip.dataset.ch;
    $$('.knob', strip).forEach(el => {
      const ctl = el.dataset.ctl;
      knobs.push({ k: new Knob(el, { onChange: v => eng.set(ch, ctl, v) }), ch, ctl, el });
    });
  });
  {
    const el = $('.knob.master');
    knobs.push({ k: new Knob(el, { onChange: v => eng.set('M', 'master', v) }), ch: 'M', ctl: 'master', el });
  }
  const vols = {};
  $$('.vslider.vol').forEach(el => {
    const ch = el.dataset.ch;
    vols[ch] = new VSlider(el, { min: 0, max: 1, value: 0.9, def: 0.9, onChange: v => eng.set(ch, 'volume', v) });
  });
  const xf = new HSlider($('#xfader'), { min: -1, max: 1, value: 0, onChange: v => eng.set('M', 'xfader', v) });

  // ---------------- rhythm window ----------------
  const rc = $('#rhythmCanvas');
  let rhythmPhaseMs = null;
  function aiRegion(id) {
    if (!ai || !ai.plan) return null;
    const p = ai.plan, an = decks[id].an;
    if (!an) return null;
    if (p.from === id) return [an.downbeat + p.sBar * an.barLen, an.downbeat + (p.sBar + p.bars) * an.barLen];
    if (p.to === id) return [p.toOffset, p.toOffset + (p.style === 'echo' || p.style === 'cut' ? 0.3 : p.bars * an.barLen)];
    return null;
  }
  function drawRhythm() {
    const dpr = devicePixelRatio || 1;
    const W = Math.floor(rc.clientWidth * dpr), H = Math.floor(rc.clientHeight * dpr);
    if (rc.width !== W || rc.height !== H) { rc.width = W; rc.height = H; }
    const g = rc.getContext('2d');
    g.fillStyle = '#07080a'; g.fillRect(0, 0, W, H);
    const laneH = H / 2, pxPerSec = W / 7;
    const tm = ctx.currentTime;
    ['A', 'B'].forEach((id, li) => {
      const d = decks[id], y0 = li * laneH, mid = y0 + laneH / 2;
      const col = id === 'A' ? [43, 196, 255] : [255, 138, 43];
      g.fillStyle = li ? '#0b0c0f' : '#090a0c'; g.fillRect(0, y0, W, laneH);
      if (!d.an) { g.fillStyle = '#444'; g.font = `${12 * dpr}px Segoe UI`; g.fillText(t('emptyDeck', { d: id }), 40 * dpr, mid + 4 * dpr); return; }
      const an = d.an, wv = an.wave, pos = d.pos(), rate = d.rateAt(tm) || 1;
      const sp = pxPerSec / rate;
      const reg = aiRegion(id);
      if (reg) { g.fillStyle = 'rgba(176,123,255,0.13)'; g.fillRect(W / 2 + (reg[0] - pos) * sp, y0, (reg[1] - reg[0]) * sp, laneH); }
      if (d.loop) { g.fillStyle = 'rgba(255,204,51,0.12)'; g.fillRect(W / 2 + (d.loop.start - pos) * sp, y0, (d.loop.end - d.loop.start) * sp, laneH); }
      const firstVis = pos - W / 2 / sp, lastVis = pos + W / 2 / sp;
      const b0 = Math.ceil((firstVis - an.firstBeat) / an.beatLen), b1 = Math.floor((lastVis - an.firstBeat) / an.beatLen);
      const dbIdx = Math.round((an.downbeat - an.firstBeat) / an.beatLen);
      g.font = `${9 * dpr}px Consolas`;
      for (let b = b0; b <= b1; b++) {
        const bt = an.firstBeat + b * an.beatLen, x = W / 2 + (bt - pos) * sp;
        const isBar = ((b - dbIdx) % 4 + 4) % 4 === 0;
        g.fillStyle = isBar ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.09)';
        g.fillRect(x, y0, isBar ? 1.5 * dpr : 1, laneH);
        if (isBar) { const bar = (b - dbIdx) / 4 + 1; if (bar % 4 === 1) { g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillText(String(bar), x + 3 * dpr, y0 + 10 * dpr); } }
      }
      const step = Math.max(1, Math.round(dpr));
      const amp = laneH / 2 * 0.9;
      for (let x = 0; x < W; x += step) {
        const tt = pos + (x - W / 2) / sp;
        const fi = Math.floor((tt - wv.t0) * wv.fps);
        if (fi < 0 || fi >= wv.peak.length) continue;
        const pk = wv.peak[fi] / 255, lo = wv.low[fi] / 255, mi = wv.mid[fi] / 255, hi = wv.high[fi] / 255;
        const k = x < W / 2 ? 0.55 : 1;
        let h = pk * amp;
        g.fillStyle = `rgba(${col[0] * 0.4 | 0},${col[1] * 0.4 | 0},${col[2] * 0.5 | 0},${k})`; g.fillRect(x, mid - h, step, h * 2);
        h = Math.min(h, lo * amp * 0.95);
        g.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${k})`; g.fillRect(x, mid - h, step, h * 2);
        const hm = Math.min(pk * amp, (mi * 0.6 + hi * 0.4) * amp * 0.7);
        g.fillStyle = `rgba(235,245,255,${0.75 * k})`; g.fillRect(x, mid - hm * 0.5, step, hm);
      }
      g.fillStyle = '#ffcc33'; g.fillRect(W / 2 + (d.cue - pos) * sp - 1, y0, 2 * dpr, laneH);
      g.fillStyle = `rgb(${col})`; g.font = `bold ${11 * dpr}px Segoe UI`; g.fillText(id, 8 * dpr, y0 + 14 * dpr);
    });
    g.fillStyle = '#000'; g.fillRect(0, laneH - 1, W, 2);
    g.fillStyle = '#ff3350'; g.fillRect(W / 2 - dpr, 0, 2 * dpr, H);
    const A = decks.A, B = decks.B;
    if (A.an && B.an && A.isRunning() && B.isRunning()) {
      const pa = A.posAt(tm), pb = B.posAt(tm);
      const ba = A.an.beatLen / A.rateAt(tm), bb = B.an.beatLen / B.rateAt(tm);
      const fa = ((pa - A.an.firstBeat) / A.an.beatLen) % 1, fb = ((pb - B.an.firstBeat) / B.an.beatLen) % 1;
      let df = fa - fb; df -= Math.round(df);
      const ms = df * (ba + bb) / 2 * 1000;
      g.font = `bold ${11 * dpr}px Consolas`;
      g.fillStyle = Math.abs(ms) < 12 ? '#3ddc84' : '#ffcc33';
      g.fillText(`PHASE ${ms >= 0 ? '+' : ''}${ms.toFixed(1)} ms`, W - 140 * dpr, laneH + 4 * dpr);
      rhythmPhaseMs = ms;
    } else rhythmPhaseMs = null;
  }

  // ---------------- AI mix ----------------
  let ai = null;        // { plan, from, to }
  let amIndex = -1;     // index in the automix list of the track now playing
  const logEl = $('#aiLog');
  function aiLog(lines, clear) {
    if (clear) logEl.innerHTML = '';
    for (const l of [].concat(lines)) { const li = document.createElement('li'); li.textContent = l; li.dir = 'auto'; logEl.appendChild(li); }
    logEl.scrollTop = logEl.scrollHeight;
  }
  function updateCompat() {
    const el = $('#aiCompat'); el.innerHTML = '';
    const a = decks.A.an, b = decks.B.an;
    if (!a || !b) return;
    const bpmA = a.bpm * decks.A.rateAt(ctx.currentTime);
    const diff = Math.abs(b.bpm - bpmA) / bpmA * 100;
    const chip = (txt, cls) => { const s = document.createElement('span'); s.className = 'chip ' + cls; s.textContent = txt; s.dir = 'auto'; el.appendChild(s); };
    chip(t('tempoChip', { p: diff.toFixed(1) }), diff < 6 ? 'good' : diff < 10 ? 'mid' : 'bad');
    const c = Analyzer.keyCompat(a.key, b.key);
    const cname = { 'perfect match': 'kPerfect', 'adjacent (harmonic)': 'kAdj', 'energy boost (+2)': 'kBoost', 'relative major/minor': 'kRel', 'diagonal mix': 'kDiag', 'key clash': 'kClash' }[c.label] || 'kUnknown';
    chip(`${a.key.camelot} → ${b.key.camelot}: ${t(cname)}`, c.score >= 0.8 ? 'good' : c.score >= 0.5 ? 'mid' : 'bad');
    chip(t('introChip', { n: b.introEndBar }), b.introEndBar >= 16 ? 'good' : b.introEndBar >= 8 ? 'mid' : 'bad');
  }
  // AI options are remembered between sessions
  for (const id of ['aiMode', 'aiStyle', 'aiBars', 'aiTempo']) {
    const v = store.get(id, null); if (v != null && !SELFTEST) $('#' + id).value = v;
    $('#' + id).addEventListener('change', e => store.set(id, e.target.value));
  }
  function aiOpts(extra) {
    return Object.assign({
      now: ctx.currentTime, mode: $('#aiMode').value, style: $('#aiStyle').value,
      bars: $('#aiBars').value, tempo: $('#aiTempo').value
    }, extra || {});
  }
  function startAI(fromId, extra) {
    resume();
    if (ai) { toast(t('aiRunning')); return null; }
    let from = fromId;
    const A = decks.A, B = decks.B;
    if (!from) {
      if (A.isRunning() && !B.isRunning()) from = 'A';
      else if (B.isRunning() && !A.isRunning()) from = 'B';
      else if (A.isRunning() && B.isRunning()) from = eng.value('M', 'xfader') <= 0 ? 'A' : 'B';
      else if (A.an) from = 'A'; else if (B.an) from = 'B';
    }
    if (!from) { toast(t('needTwo')); return null; }
    const to = other(from);
    const fd = decks[from], td = decks[to];
    if (!td.an) { toast(t('loadNextOn', { d: to })); return null; }
    if (!fd.an) { toast(t('loadOn', { d: from })); return null; }
    if (td.isRunning()) td.pause();
    td.loop = null;
    if (!fd.isRunning()) {
      if (fd.pausedPos < 0.05) fd.pausedPos = Math.max(0, fd.an.downbeat - 0.02);
      fd.play();
      eng.set('M', 'xfader', from === 'A' ? -1 : 1);
    }
    if (fd.loop) fd.exitLoop();
    const p = AutoMix.plan(fd, td, aiOpts(Object.assign({ volTo: eng.value(from, 'volume') }, extra)));
    if (p.error) { aiLog(p.log.concat(p.error), true); toast(p.error); return null; }
    AutoMix.execute(eng, fd, td, p);
    ai = { plan: p, from, to };
    aiLog(p.log, true);
    $('#aiMix').classList.add('waiting');
    $('.ai-dot').classList.add('on');
    return p;
  }
  function cancelAI(silent) {
    if (!ai) return;
    const { plan: p, from, to } = ai;
    const tm = ctx.currentTime;
    eng.cancelAutomation();
    const fd = decks[from], td = decks[to];
    if (tm < p.tToStart) { td.pause(); td.pausedPos = p.toOffset; td.pitch = 1; }
    else if (td.playing) td.setRate(td.rateAt(tm), tm + 0.01);
    if (fd.playing && fd.stopAt < Infinity) fd.playAt(tm + 0.005, fd.posAt(tm + 0.005), fd.rateAt(tm));
    ai = null;
    $('#aiMix').classList.remove('waiting', 'busy');
    $('.ai-dot').classList.remove('on');
    $('#aiBar').style.width = '0';
    $('#aiCountdown').textContent = '';
    $('#aiStatus').textContent = t('cancelled');
    if (!silent) aiLog(t('mixCancelled'));
  }
  $('#aiMix').onclick = () => { if (ai) return toast(t('aiInProgress')); startAI(); };
  $('#aiCancel').onclick = () => cancelAI();
  $('#aiSkip').onclick = () => {
    if (!ai) return toast(t('noMix'));
    const { plan: p, from } = ai;
    if (ctx.currentTime > p.tStart - 6) return toast(t('aboutToStart'));
    cancelAI(true);
    const fd = decks[from];
    fd.seek(fd.barPos(Math.max(0, p.sBar - 2)));
    setTimeout(() => { startAI(from); }, 80);
  };
  function aiFrame() {
    if (!ai) return;
    const p = ai.plan, tm = ctx.currentTime;
    const st = $('#aiStatus'), bar = $('#aiBar'), cd = $('#aiCountdown');
    if (tm < p.tStart) {
      const s = p.tStart - tm;
      st.textContent = t('stIn', { s: p.styleName, n: s.toFixed(0) });
      cd.textContent = t('startsIn', { t: fmt(s, false), b: p.bars, s: p.styleName });
      bar.style.width = '0';
    } else if (tm < p.tEnd) {
      const f = (tm - p.tStart) / (p.tEnd - p.tStart);
      $('#aiMix').classList.remove('waiting'); $('#aiMix').classList.add('busy');
      st.textContent = t('mixing', { p: Math.round(f * 100) });
      cd.textContent = t('barOf', { s: p.styleName, i: Math.floor(f * p.bars) + 1, n: p.bars });
      bar.style.width = (f * 100) + '%';
    } else if (tm < p.tRateEnd + 0.3) {
      st.textContent = t('glide'); cd.textContent = t('returning', { d: p.to, bpm: decks[p.to].an.bpm.toFixed(1) });
      bar.style.width = '100%';
    } else {
      $('#aiMix').classList.remove('busy', 'waiting');
      $('.ai-dot').classList.remove('on');
      st.textContent = t('done'); cd.textContent = t('complete');
      aiLog(t('mixDone', { d: p.to }));
      ai = null;
      if (automixOn()) { amIndex++; setTimeout(automixStep, 200); }
      renderList();
    }
  }

  // ---------------- automix list (AI plays the whole list) ----------------
  const automixOn = () => $('#automixOn').checked;
  let amBusy = false;
  async function automixStep() {
    if (!automixOn() || ai || amBusy) return;
    const list = automix.length ? automix : library.map(x => x.id);
    if (list.length < 2) return;
    amBusy = true;
    try {
      const A = decks.A, B = decks.B;
      let cur = A.isRunning() ? 'A' : B.isRunning() ? 'B' : null;
      if (!cur) {
        amIndex = Math.max(0, amIndex);
        if (amIndex >= list.length) return;
        await loadToDeck('A', byId.get(list[amIndex]));
        A.pausedPos = Math.max(0, A.an.downbeat - 0.02);
        eng.set('M', 'xfader', -1);
        A.play(); cur = 'A';
        aiLog(t('amStart', { t: byId.get(list[amIndex]).title }), true);
      } else if (amIndex < 0) {
        const curId = decks[cur].meta && decks[cur].meta.id;
        amIndex = Math.max(0, list.indexOf(curId));
      }
      const nextI = amIndex + 1;
      if (nextI >= list.length) { if (!automixStep.ended) aiLog(t('amEnd')); automixStep.ended = true; return; }
      automixStep.ended = false;
      const nx = other(cur);
      if (!decks[nx].meta || decks[nx].meta.id !== list[nextI]) await loadToDeck(nx, byId.get(list[nextI]));
      startAI(cur, { mode: 'best' });
    } finally { amBusy = false; }
  }
  $('#automixOn').addEventListener('change', () => {
    if (automixOn()) { amIndex = -1; automixStep.ended = false; automixStep(); toast(t('amOn')); }
  });
  setInterval(() => { if (automixOn() && !ai) automixStep(); }, 1500);

  // ---------------- export (offline render) ----------------
  function encodeWav(buf) {
    const n = buf.length, ch = buf.numberOfChannels;
    const out = new ArrayBuffer(44 + n * ch * 2), v = new DataView(out);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
    v.setUint32(24, buf.sampleRate, true); v.setUint32(28, buf.sampleRate * ch * 2, true);
    v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * ch * 2, true);
    const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
    let o = 44;
    for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const s = Math.max(-1, Math.min(1, data[c][i])); v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
    return out;
  }
  async function exportMix(itemsOverride) {
    let items = itemsOverride;
    if (!items) {
      if (automix.length >= 2) items = automix.map(id => byId.get(id));
      else if (decks.A.meta && decks.B.meta) items = [decks.A.meta, decks.B.meta];
      else { toast(t('exportNeed')); return null; }
    }
    modal(`<b>${esc(t('rendering', { n: items.length }))}</b><div id="expTxt" dir="auto"></div><div class="progress-line"><i id="expBar"></i></div>`, false);
    try {
      const tracks = [];
      for (let i = 0; i < items.length; i++) {
        $('#expTxt').textContent = t('exAnalyzing', { i: i + 1, n: items.length, t: items[i].title });
        const v = await getDecoded(items[i]);
        tracks.push({ buffer: v.buffer, an: v.an, meta: items[i] });
      }
      $('#expTxt').textContent = t('exMixing');
      const opts = { style: $('#aiStyle').value, bars: $('#aiBars').value, tempo: $('#aiTempo').value };
      const res = await AutoMix.renderSet(tracks, opts, f => { $('#expBar').style.width = (f * 100) + '%'; });
      $('#expBar').style.width = '100%';
      $('#expTxt').textContent = t('exEncoding');
      await new Promise(r => setTimeout(r, 30));
      res.wav = encodeWav(res.buffer);
      closeModal();
      if (SELFTEST) return res;
      const name = items.map(i => i.title).slice(0, 3).join(' x ').replace(/[\\/:*?"<>|]/g, '') + ' (AI DJ Studio).wav';
      const saved = await saveBytes(res.wav, name, [{ name: 'WAV', extensions: ['wav'] }]);
      aiLog([t('exPlan')].concat(res.plans.map((p, i) => t('exLine', { a: i + 1, b: i + 2, s: p.styleName, n: p.bars, c: p.compat.name || p.compat.label }))), true);
      if (saved) { toast(t('saved', { p: saved }), 5000); if (host) host.reveal(saved); }
      return res;
    } catch (e) {
      console.error(e);
      modal(esc(t('exportFailed', { e: e.message })));
      return null;
    }
  }
  $('#btnExport').onclick = () => exportMix();

  // ---------------- recording ----------------
  let rec = null, recChunks = [];
  $('#btnRec').onclick = () => {
    if (!eng.recDest) return;
    if (rec) { rec.stop(); return; }
    recChunks = [];
    rec = new MediaRecorder(eng.recDest.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 });
    rec.ondataavailable = e => recChunks.push(e.data);
    rec.onstop = async () => {
      $('#btnRec').classList.remove('on'); $('#btnRec').textContent = t('rec');
      const blob = new Blob(recChunks, { type: 'audio/webm' });
      rec = null;
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const saved = await saveBytes(await blob.arrayBuffer(), `AI DJ Studio ${stamp}.webm`, [{ name: 'WebM', extensions: ['webm'] }]);
      if (saved) toast(t('recSaved', { p: saved }), 5000);
    };
    rec.start(1000);
    $('#btnRec').classList.add('on'); $('#btnRec').textContent = t('recStop');
  };

  // ---------------- language / help / keys ----------------
  $('#btnHelp').onclick = () => modal(t('help_html'));
  $('#btnLang').onclick = () => {
    I18N.setLang(I18N.lang === 'he' ? 'en' : 'he');
    if (rec) $('#btnRec').textContent = t('recStop');
    for (const id of ['A', 'B']) if (decks[id].an) ui[id].state.textContent = deckStateText(decks[id].an);
    renderList(); updateCompat();
    if (!ai) aiLog([t('welcome1'), t('welcome2')], true);
  };
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT' || e.ctrlKey || e.altKey || e.metaKey) return;
    // physical key codes → shortcuts work with a Hebrew keyboard layout too
    const map = { KeyQ: () => ui.A.play.click(), KeyP: () => ui.B.play.click(), KeyA: () => ui.A.cue.click(), KeyL: () => ui.B.cue.click(), KeyZ: () => ui.A.sync.click(), KeyM: () => ui.B.sync.click() };
    if (map[e.code]) { map[e.code](); e.preventDefault(); }
    else if (e.code === 'Space') { e.preventDefault(); $('#aiMix').click(); }
    else if (e.key === 'Escape') { if (!$('#modal').classList.contains('hidden')) closeModal(); else cancelAI(); }
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      const v = clamp(eng.value('M', 'xfader') + (e.code === 'ArrowLeft' ? -0.1 : 0.1), -1, 1);
      eng.set('M', 'xfader', v); xf.set(v);
    }
  });

  // ---------------- update check (GitHub releases) ----------------
  function newer(a, b) {
    const pa = a.replace(/^v/, '').split('.').map(Number), pb = b.replace(/^v/, '').split('.').map(Number);
    for (let i = 0; i < 3; i++) { if ((pa[i] || 0) > (pb[i] || 0)) return true; if ((pa[i] || 0) < (pb[i] || 0)) return false; }
    return false;
  }
  async function checkUpdate() {
    if (!host || SELFTEST) return;
    try {
      const cur = await host.version();
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
      if (!r.ok) return;
      const rel = await r.json();
      if (rel.tag_name && newer(rel.tag_name, cur)) {
        const b = $('#updateBanner');
        b.textContent = t('update', { v: rel.tag_name });
        b.classList.remove('hidden');
        b.onclick = e => { e.preventDefault(); host.openUrl(rel.html_url); };
      }
    } catch { /* offline */ }
  }
  setTimeout(checkUpdate, 4000);

  // ---------------- main loop ----------------
  const vuEls = { A: $('.fader-wrap[data-ch="A"] .vu-v i'), B: $('.fader-wrap[data-ch="B"] .vu-v i') };
  let lastCompat = 0;
  function frame() {
    eng.tick();
    const tm = ctx.currentTime;
    for (const id of ['A', 'B']) ui[id].frame();
    for (const { k, ch, ctl, el } of knobs) {
      if (!k.dragging) k.set(eng.value(ch, ctl, tm));
      el.classList.toggle('auto', eng.ramps.some(r => r.target === ch && r.name === ctl && r.t0 <= tm + 0.05 && r.t1 >= tm - 0.05 && r.v0 !== r.v1));
    }
    for (const ch of ['A', 'B']) {
      if (!vols[ch].dragging) vols[ch].set(eng.value(ch, 'volume', tm));
      vuEls[ch].style.height = Math.min(100, Math.pow(eng.level(eng.ch[ch].meter), 0.6) * 100) + '%';
    }
    if (!xf.dragging) xf.set(eng.value('M', 'xfader', tm));
    $('#vuML i').style.width = Math.min(100, Math.pow(eng.level(eng.meterL), 0.6) * 100) + '%';
    $('#vuMR i').style.width = Math.min(100, Math.pow(eng.level(eng.meterR), 0.6) * 100) + '%';
    $('#clock').textContent = new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
    drawRhythm();
    aiFrame();
    if (performance.now() - lastCompat > 1000) { lastCompat = performance.now(); updateCompat(); }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // ---------------- startup ----------------
  if (host) {
    host.onOpenFiles(files => {
      const items = addItems(files);
      if (items[0]) loadToDeck(!decks.A.buffer ? 'A' : 'B', items[0]);
      if (items[1]) loadToDeck(!decks.B.buffer ? 'B' : 'A', items[1]);
    });
    const last = store.get('folder', null);
    if (last && !SELFTEST) host.listFolder(last).then(r => { if (r) { addItems(r.files); $('#folderName').textContent = r.folder; } });
  } else $('#srcFolder').title = t('folderDesktop');
  renderList();
  aiLog([t('welcome1'), t('welcome2')], true);

  // ---------------- self test ----------------
  if (SELFTEST) selftest().catch(async e => {
    await host.selftest.write('selftest.json', JSON.stringify({ ok: false, error: String(e && e.stack || e) }, null, 1));
    host.selftest.quit(1);
  });
  async function selftest() {
    const report = { ok: true, checks: [] };
    const check = (name, ok, detail) => { report.checks.push({ name, ok, detail }); if (!ok) report.ok = false; };
    eng.out.gain.value = 0; // silent
    const info = await host.selftest.info();
    const items = addItems(info.files.map(p => ({ path: p, name: p.split(/[\\/]/).pop() })));
    await sleep(300);
    await loadToDeck('A', items.find(i => /Night Drive/.test(i.name)));
    await loadToDeck('B', items.find(i => /Sunrise/.test(i.name)));
    report.analysis = ['A', 'B'].map(id => { const a = decks[id].an; return { id, bpm: a.bpm, key: a.key.camelot, intro: a.introEndBar, outro: a.outroStartBar, bars: a.nBars, conf: a.tempoConfidence }; });
    check('analysis bpm', Math.abs(decks.A.an.bpm - 124) < 0.05 && Math.abs(decks.B.an.bpm - 127) < 0.05, report.analysis);
    check('hebrew ui', document.documentElement.dir === 'rtl' && $('.ai-txt').textContent.includes('מיקס'), document.documentElement.dir);
    await ctx.resume();
    const A = decks.A, B = decks.B;
    A.seek(A.barPos(A.an.outroStartBar - 3));
    eng.set('M', 'xfader', -1);
    A.play();
    await sleep(300);
    $('#aiStyle').value = 'bassswap'; $('#aiBars').value = '8';
    const p = startAI('A');
    report.plan = { style: p.style, bars: p.bars, sBar: p.sBar, entryBar: p.entryBar, toRate: p.toRate, startsIn: p.tStart - ctx.currentTime, log: p.log };
    check('plan at outro', p.sBar === A.an.outroStartBar, p.sBar);
    check('B rate matches A tempo', Math.abs(B.an.bpm * p.toRate - 124) < 0.01, p.toRate);
    const phases = [];
    while (ctx.currentTime < p.tEnd - 0.3) {
      await sleep(400);
      if (rhythmPhaseMs != null) phases.push(+rhythmPhaseMs.toFixed(2));
      if (ctx.currentTime > p.tStart + (p.tEnd - p.tStart) * 0.55 && !report.shot) { report.shot = true; await host.selftest.shot('mid-mix.png'); }
    }
    report.phases = phases;
    check('beat phase locked during mix (<5 ms)', phases.length > 3 && phases.every(v => Math.abs(v) < 5), phases);
    await sleep(800);
    check('A stopped after mix', !A.playing, A.playing);
    check('B playing after mix', B.isRunning(), B.playing);
    check('crossfader on B', eng.value('M', 'xfader') > 0.99, eng.value('M', 'xfader'));
    check('A EQ reset', Math.abs(eng.value('A', 'eqLow') - 0.5) < 1e-6, eng.value('A', 'eqLow'));
    $('#btnLang').click(); await sleep(300);
    check('english toggle', document.documentElement.dir === 'ltr' && $('.ai-txt').textContent.includes('MIX'), $('.ai-txt').textContent);
    await host.selftest.shot('english.png');
    $('#btnLang').click(); await sleep(300);
    $('#btnHelp').click(); await sleep(200);
    await host.selftest.shot('help.png'); closeModal();
    $('#aiStyle').value = 'auto'; $('#aiBars').value = 'auto';
    const t0 = performance.now();
    const res = await exportMix(items.slice().sort((a, b) => a.name.localeCompare(b.name)));
    report.export = { seconds: res.duration, renderMs: Math.round(performance.now() - t0), plans: res.plans.map(q => ({ style: q.style, bars: q.bars, sBar: q.sBar, entryBar: q.entryBar, toRate: q.toRate, tStart: q.tStart, tEnd: q.tEnd, compat: q.compat.name, log: q.log })) };
    check('export rendered', res.buffer.length > 44100 * 60, res.buffer.length);
    let peak = 0; const ch0 = res.buffer.getChannelData(0); for (let i = 0; i < ch0.length; i += 7) peak = Math.max(peak, Math.abs(ch0[i]));
    check('export not silent / not clipping', peak > 0.2 && peak <= 1.0, peak);
    await host.selftest.write('mix.wav', res.wav);
    await sleep(200);
    await host.selftest.shot('after-mix.png');
    await host.selftest.write('selftest.json', JSON.stringify(report, null, 1));
    host.selftest.quit(report.ok ? 0 : 2);
  }
  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
})();
