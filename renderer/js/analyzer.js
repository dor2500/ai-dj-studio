/* MixMind DJ – track analyzer
 * Pure JS (runs in the renderer and in Node for tests).
 * Finds tempo, beat grid, downbeats, bar energy, intro/outro, musical key,
 * loudness and colored waveform data.
 */
(function (root) {
  'use strict';

  // ---------- FFT (radix-2, in place) ----------
  function makeFFT(N) {
    const levels = Math.log2(N) | 0;
    const rev = new Uint32Array(N);
    for (let i = 0; i < N; i++) {
      let r = 0;
      for (let b = 0; b < levels; b++) r |= ((i >> b) & 1) << (levels - 1 - b);
      rev[i] = r;
    }
    const cos = new Float64Array(N / 2), sin = new Float64Array(N / 2);
    for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / N); sin[i] = Math.sin(2 * Math.PI * i / N); }
    return function fft(re, im) {
      for (let i = 0; i < N; i++) {
        const j = rev[i];
        if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
      }
      for (let size = 2; size <= N; size <<= 1) {
        const half = size >> 1, step = N / size;
        for (let i = 0; i < N; i += size) {
          for (let j = 0, k = 0; j < half; j++, k += step) {
            const a = i + j, b = a + half;
            const tr = re[b] * cos[k] + im[b] * sin[k];
            const ti = -re[b] * sin[k] + im[b] * cos[k];
            re[b] = re[a] - tr; im[b] = im[a] - ti;
            re[a] += tr; im[a] += ti;
          }
        }
      }
    };
  }

  // ---------- Key helpers ----------
  const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const CAMELOT_MAJ = { 0: 8, 7: 9, 2: 10, 9: 11, 4: 12, 11: 1, 6: 2, 1: 3, 8: 4, 3: 5, 10: 6, 5: 7 };
  const CAMELOT_MIN = { 9: 8, 4: 9, 11: 10, 6: 11, 1: 12, 8: 1, 3: 2, 10: 3, 5: 4, 0: 5, 7: 6, 2: 7 };
  // Krumhansl–Kessler key profiles
  const PROF_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const PROF_MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

  function keyInfo(pc, minor) {
    pc = ((pc % 12) + 12) % 12;
    const num = minor ? CAMELOT_MIN[pc] : CAMELOT_MAJ[pc];
    return { pc, minor, name: NOTE[pc] + (minor ? 'm' : ''), camelot: num + (minor ? 'A' : 'B'), camNum: num, camLetter: minor ? 'A' : 'B' };
  }

  // Key after a playback-rate change (no key lock => pitch moves with tempo)
  function shiftedKey(key, rate) {
    const semis = 12 * Math.log2(rate);
    const s = Math.round(semis);
    if (Math.abs(semis) < 0.5) return Object.assign({ semis }, key);
    return Object.assign({ semis }, keyInfo(key.pc + s, key.minor));
  }

  // Harmonic compatibility on the Camelot wheel: 0..1 score + label
  function keyCompat(a, b) {
    if (!a || !b) return { score: 0.5, label: 'unknown' };
    const d = ((b.camNum - a.camNum) % 12 + 12) % 12;
    const dist = Math.min(d, 12 - d);
    if (a.camLetter === b.camLetter) {
      if (dist === 0) return { score: 1, label: 'perfect match' };
      if (dist === 1) return { score: 0.85, label: 'adjacent (harmonic)' };
      if (dist === 2) return { score: 0.55, label: 'energy boost (+2)' };
    } else if (dist === 0) return { score: 0.85, label: 'relative major/minor' };
    else if (dist === 1) return { score: 0.5, label: 'diagonal mix' };
    return { score: 0.15, label: 'key clash' };
  }

  function percentile(arr, p) {
    const a = Array.from(arr).sort((x, y) => x - y);
    if (!a.length) return 0;
    return a[Math.min(a.length - 1, Math.max(0, Math.floor(p * (a.length - 1))))];
  }

  // ---------- Main analysis ----------
  async function analyze(channels, sampleRate, onProgress) {
    const prog = onProgress || function () {};
    const yieldUI = () => new Promise(r => setTimeout(r, 0));
    const len = channels[0].length;
    const duration = len / sampleRate;

    // Mono + decimate to ~22 kHz
    let dec = sampleRate >= 32000 ? 2 : 1;
    const sr = sampleRate / dec;
    const n = Math.floor(len / dec);
    const x = new Float32Array(n);
    const nch = channels.length;
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let c = 0; c < nch; c++) {
        const ch = channels[c];
        for (let d = 0; d < dec; d++) s += ch[i * dec + d];
      }
      x[i] = s / (nch * dec);
    }

    const N = 1024, hop = 256;
    const fps = sr / hop;
    const frames = Math.max(1, Math.floor((n - N) / hop) + 1);
    const fft = makeFFT(N);
    const win = new Float32Array(N);
    for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    const re = new Float64Array(N), im = new Float64Array(N);
    const binHz = sr / N;
    const lowBin = Math.max(1, Math.round(150 / binHz));
    const midBin = Math.round(2500 / binHz);
    const topBin = Math.min(N / 2, Math.round(11000 / binHz));
    // chroma bin map (55 Hz .. 2 kHz)
    const chromaPc = new Int8Array(N / 2).fill(-1);
    for (let k = 1; k < N / 2; k++) {
      const f = k * binHz;
      if (f >= 55 && f <= 2000) chromaPc[k] = ((Math.round(12 * Math.log2(f / 440)) + 69) % 12 + 12) % 12;
    }

    const flux = new Float32Array(frames);
    const lowFlux = new Float32Array(frames);
    const eLow = new Float32Array(frames), eMid = new Float32Array(frames), eHigh = new Float32Array(frames);
    const rms = new Float32Array(frames), peak = new Float32Array(frames);
    const chroma = new Float64Array(12);
    let prevLog = new Float32Array(N / 2), curLog = new Float32Array(N / 2);

    for (let f = 0; f < frames; f++) {
      const off = f * hop;
      let sq = 0, pk = 0;
      for (let i = 0; i < N; i++) {
        const v = x[off + i];
        re[i] = v * win[i]; im[i] = 0;
      }
      for (let i = 0; i < hop; i++) {
        const v = x[off + (N >> 1) - (hop >> 1) + i];
        sq += v * v; const a = v < 0 ? -v : v; if (a > pk) pk = a;
      }
      rms[f] = Math.sqrt(sq / hop); peak[f] = pk;
      fft(re, im);
      let fl = 0, lfl = 0, lo = 0, mi = 0, hi = 0;
      const doChroma = (f & 3) === 0;
      for (let k = 1; k < topBin; k++) {
        const m = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
        const lg = Math.log(1 + 100 * m);
        curLog[k] = lg;
        const d = lg - prevLog[k];
        if (d > 0) { fl += d; if (k < lowBin) lfl += d; }
        const p = m * m;
        if (k < lowBin) lo += p; else if (k < midBin) mi += p; else hi += p;
        if (doChroma && chromaPc[k] >= 0) chroma[chromaPc[k]] += m;
      }
      flux[f] = fl; lowFlux[f] = lfl;
      eLow[f] = Math.sqrt(lo); eMid[f] = Math.sqrt(mi); eHigh[f] = Math.sqrt(hi);
      const t = prevLog; prevLog = curLog; curLog = t;
      if ((f & 2047) === 0) { prog(0.05 + 0.6 * f / frames); await yieldUI(); }
    }
    prog(0.7); await yieldUI();

    // ---- onset envelope: remove local mean, rectify ----
    const onset = new Float32Array(frames);
    {
      const w = Math.round(fps * 0.4);
      let acc = 0;
      const cs = new Float64Array(frames + 1);
      for (let i = 0; i < frames; i++) cs[i + 1] = cs[i] + flux[i];
      for (let i = 0; i < frames; i++) {
        const a = Math.max(0, i - w), b = Math.min(frames, i + w + 1);
        const mean = (cs[b] - cs[a]) / (b - a);
        const v = flux[i] - mean;
        onset[i] = v > 0 ? v : 0;
        acc += onset[i];
      }
      const m = acc / frames || 1;
      for (let i = 0; i < frames; i++) onset[i] /= m;
    }

    // ---- coarse tempo by autocorrelation with a tempo prior ----
    function acAt(lag) {
      const l0 = Math.floor(lag), fr = lag - l0;
      let s0 = 0, s1 = 0;
      for (let i = 0; i + l0 + 1 < frames; i++) { s0 += onset[i] * onset[i + l0]; s1 += onset[i] * onset[i + l0 + 1]; }
      return (s0 * (1 - fr) + s1 * fr) / frames;
    }
    let best = { bpm: 120, score: -1 };
    for (let bpm = 70; bpm <= 185; bpm += 0.5) {
      const lag = 60 * fps / bpm;
      const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 125) / 0.55, 2));
      const s = (acAt(lag) + 0.5 * acAt(lag * 2) + 0.25 * acAt(lag * 4)) * prior;
      if (s > best.score) best = { bpm, score: s };
    }
    await yieldUI();

    // ---- fine tempo + phase by folding the onset envelope ----
    const BINS = 96;
    function fold(bpm) {
      const P = 60 * fps / bpm;
      const h = new Float64Array(BINS);
      for (let i = 0; i < frames; i++) {
        const o = onset[i];
        if (o === 0) continue;
        const ph = (i / P) % 1;
        h[Math.floor(ph * BINS) % BINS] += o;
      }
      // smooth (circular, 3 taps)
      let bi = 0, bv = -1, sum = 0;
      for (let i = 0; i < BINS; i++) {
        const v = h[(i + BINS - 1) % BINS] * 0.5 + h[i] + h[(i + 1) % BINS] * 0.5;
        sum += v;
        if (v > bv) { bv = v; bi = i; }
      }
      return { score: bv, sharp: bv / (sum / BINS || 1), phaseFrames: (bi / BINS) * P };
    }
    let fine = { bpm: best.bpm, score: -1, phaseFrames: 0 };
    for (let bpm = best.bpm - 2; bpm <= best.bpm + 2; bpm += 0.05) {
      const r = fold(bpm);
      if (r.score > fine.score) fine = { bpm, score: r.score, phaseFrames: r.phaseFrames };
    }
    for (let bpm = fine.bpm - 0.06; bpm <= fine.bpm + 0.06; bpm += 0.005) {
      const r = fold(bpm);
      if (r.score > fine.score) fine = { bpm, score: r.score, phaseFrames: r.phaseFrames };
    }
    let bpm = fine.bpm;
    // snap to a clean value when very close (most produced music is on integer/half BPM)
    const rounded = Math.round(bpm * 2) / 2;
    if (Math.abs(rounded - bpm) < 0.04) {
      const r = fold(rounded);
      if (r.score > fine.score * 0.985) { bpm = rounded; fine.phaseFrames = r.phaseFrames; }
    }
    const beatLen = 60 / bpm;
    // Beat phase: the kick drum (low band) marks the beat in dance music; hats often sit on the off-beat.
    {
      const P = 60 * fps / bpm;
      const lowOn = new Float32Array(frames);
      for (let i = 1; i < frames; i++) lowOn[i] = lowFlux[i];
      const h = new Float64Array(BINS);
      let tot = 0;
      for (let i = 0; i < frames; i++) { h[Math.floor(((i / P) % 1) * BINS) % BINS] += lowOn[i]; tot += lowOn[i]; }
      let bi = 0, bv = -1;
      for (let i = 0; i < BINS; i++) {
        const v = h[(i + BINS - 1) % BINS] * 0.5 + h[i] + h[(i + 1) % BINS] * 0.5;
        if (v > bv) { bv = v; bi = i; }
      }
      // use it when the low band has a clear periodic peak
      if (tot > 0 && bv / (tot / BINS * 2) > 2.5) fine.phaseFrames = (bi / BINS) * P;
    }
    // frame index -> time: flux of frame f compares windows centred at f*hop+N/2 and (f-1)*hop+N/2
    const frameTime = f => (f * hop + N / 2 - hop / 2) / sr;
    // +20 ms: measured lag between the flux peak and the true attack of a kick
    let firstBeat = (frameTime(fine.phaseFrames) + 0.02) % beatLen;
    if (firstBeat < 0) firstBeat += beatLen;
    prog(0.8); await yieldUI();

    // ---- per-beat features ----
    const nBeats = Math.max(1, Math.floor((duration - firstBeat) / beatLen));
    const beatFlux = new Float32Array(nBeats), beatLow = new Float32Array(nBeats), beatE = new Float32Array(nBeats);
    const tf = t => Math.max(0, Math.min(frames - 1, Math.round((t * sr - N / 2 + hop / 2) / hop)));
    for (let b = 0; b < nBeats; b++) {
      const t = firstBeat + b * beatLen;
      const f0 = tf(t), r = Math.max(1, Math.round(fps * 0.03));
      let fl = 0, lf = 0;
      for (let f = Math.max(0, f0 - r); f <= Math.min(frames - 1, f0 + r); f++) { fl = Math.max(fl, flux[f]); lf = Math.max(lf, lowFlux[f]); }
      beatFlux[b] = fl; beatLow[b] = lf;
      const fe = tf(t + beatLen);
      let e = 0;
      for (let f = f0; f < fe; f++) e += rms[f];
      beatE[b] = e / Math.max(1, fe - f0);
    }
    // ---- downbeat: which of the 4 beat positions starts the bar ----
    // 1) back-beat parity: snare/clap hits (beats 2 and 4) carry more non-bass flux than beats 1 and 3
    let par = [0, 0];
    for (let b = 0; b < nBeats; b++) par[b & 1] += Math.max(0, beatFlux[b] - beatLow[b]);
    let parity = -1;
    if (par[0] > par[1] * 1.12) parity = 1; else if (par[1] > par[0] * 1.12) parity = 0;
    // 2) harmonic / bass novelty: chords, bass lines and sections change on bar starts
    const bL = new Float32Array(nBeats), bM = new Float32Array(nBeats), bH = new Float32Array(nBeats);
    for (let b = 0; b < nBeats; b++) {
      const f0 = tf(firstBeat + b * beatLen), f1 = tf(firstBeat + (b + 1) * beatLen);
      let l = 0, m = 0, h = 0; const c = Math.max(1, f1 - f0);
      for (let f = f0; f < f1; f++) { l += eLow[f]; m += eMid[f]; h += eHigh[f]; }
      bL[b] = l / c; bM[b] = m / c; bH[b] = h / c;
    }
    const mean = a => a.reduce((s, v) => s + v, 0) / a.length || 1;
    const nL = mean(bL), nM = mean(bM), nH = mean(bH);
    const dScore = [0, 0, 0, 0];
    for (let b = 2; b + 2 <= nBeats; b++) {
      const nov = Math.abs(bL[b] + bL[b + 1] - bL[b - 1] - bL[b - 2]) / nL
        + Math.abs(bM[b] + bM[b + 1] - bM[b - 1] - bM[b - 2]) / nM
        + 0.5 * Math.max(0, bH[b] - bH[b - 1]) / nH;
      dScore[b % 4] += nov;
    }
    if (root.__debugDownbeat) console.log('downbeat novelty', dScore.map(v => v.toFixed(1)).join(' '), 'parity', parity);
    let dbOff = -1;
    for (let k = 0; k < 4; k++) {
      if (parity >= 0 && (k & 1) !== parity) continue;
      if (dbOff < 0 || dScore[k] > dScore[dbOff]) dbOff = k;
    }
    const downbeat = firstBeat + dbOff * beatLen;
    const barLen = beatLen * 4;
    const nBars = Math.max(1, Math.floor((duration - downbeat) / barLen));

    // ---- per-bar energy ----
    const bars = [];
    let maxE = 1e-9, maxL = 1e-9, maxH = 1e-9;
    for (let m = 0; m < nBars; m++) {
      const t = downbeat + m * barLen;
      const f0 = tf(t), f1 = tf(t + barLen);
      let e = 0, l = 0, h = 0, o = 0;
      for (let f = f0; f < f1; f++) { e += rms[f]; l += eLow[f]; h += eHigh[f]; o += onset[f]; }
      const c = Math.max(1, f1 - f0);
      const bar = { t, e: e / c, low: l / c, high: h / c, onset: o / c };
      maxE = Math.max(maxE, bar.e); maxL = Math.max(maxL, bar.low); maxH = Math.max(maxH, bar.high);
      bars.push(bar);
    }
    for (const b of bars) { b.e /= maxE; b.low /= maxL; b.high /= maxH; }

    // ---- intro / outro / sections ----
    const eP = percentile(bars.map(b => b.e), 0.7);
    const lP = percentile(bars.map(b => b.low), 0.7);
    const full = bars.map(b => b.e >= 0.78 * eP && b.low >= 0.55 * lP);
    function snap(bar, total) {
      const r8 = Math.round(bar / 8) * 8;
      if (Math.abs(r8 - bar) <= 2) return Math.max(0, Math.min(total, r8));
      return Math.max(0, Math.min(total, Math.round(bar / 4) * 4));
    }
    let firstFull = full.indexOf(true), lastFull = full.lastIndexOf(true);
    if (firstFull < 0) { firstFull = 0; lastFull = nBars - 1; }
    const introEndBar = snap(firstFull, nBars);
    let outroStartBar = snap(lastFull + 1, nBars);
    if (outroStartBar <= introEndBar) outroStartBar = nBars;
    const sections = [];
    for (let m = 4; m < nBars; m += 4) {
      const a = (bars[m - 1].e + bars[m - 2].e) / 2, b = (bars[m].e + bars[Math.min(nBars - 1, m + 1)].e) / 2;
      const la = (bars[m - 1].low + bars[m - 2].low) / 2, lb = (bars[m].low + bars[Math.min(nBars - 1, m + 1)].low) / 2;
      if (Math.abs(b - a) > 0.18 || Math.abs(lb - la) > 0.35) sections.push({ bar: m, t: bars[m].t, type: (b > a || lb > la) ? 'up' : 'down' });
    }

    // ---- key: high-resolution chroma (8192-pt FFT, peaks only, every ~0.25 s) ----
    {
      const KN = 8192, kfft = makeFFT(KN);
      const kre = new Float64Array(KN), kim = new Float64Array(KN), kwin = new Float32Array(KN);
      for (let i = 0; i < KN; i++) kwin[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (KN - 1));
      const kbin = sr / KN, kLo = Math.ceil(70 / kbin), kHi = Math.floor(2000 / kbin);
      const kpc = new Int8Array(kHi + 2);
      for (let k = kLo; k <= kHi; k++) kpc[k] = ((Math.round(12 * Math.log2(k * kbin / 440)) + 69) % 12 + 12) % 12;
      const mag = new Float64Array(kHi + 2);
      chroma.fill(0);
      const step = Math.round(sr * 0.25);
      let cnt = 0;
      for (let off = 0; off + KN < n; off += step) {
        for (let i = 0; i < KN; i++) { kre[i] = x[off + i] * kwin[i]; kim[i] = 0; }
        kfft(kre, kim);
        for (let k = kLo - 1; k <= kHi + 1; k++) mag[k] = Math.sqrt(kre[k] * kre[k] + kim[k] * kim[k]);
        let mx = 0; for (let k = kLo; k <= kHi; k++) if (mag[k] > mx) mx = mag[k];
        if (mx < 1e-4) continue;
        for (let k = kLo; k <= kHi; k++) {
          const m = mag[k];
          if (m > mag[k - 1] && m >= mag[k + 1] && m > mx * 0.05) chroma[kpc[k]] += Math.sqrt(m / mx);
        }
        if ((++cnt & 63) === 0) await yieldUI();
      }
    }
    let bestKey = { r: -2, pc: 0, minor: false };
    const cm = chroma.reduce((s, v) => s + v, 0) / 12;
    for (let pc = 0; pc < 12; pc++) {
      for (const minor of [false, true]) {
        const prof = minor ? PROF_MIN : PROF_MAJ;
        const pm = prof.reduce((s, v) => s + v, 0) / 12;
        let num = 0, da = 0, db = 0;
        for (let i = 0; i < 12; i++) {
          const a = chroma[(i + pc) % 12] - cm, b = prof[i] - pm;
          num += a * b; da += a * a; db += b * b;
        }
        const r = num / Math.sqrt(da * db || 1);
        if (r > bestKey.r) bestKey = { r, pc, minor };
      }
    }
    const key = keyInfo(bestKey.pc, bestKey.minor);
    key.confidence = bestKey.r;

    // ---- loudness ----
    let sq = 0, cnt = 0;
    for (let f = 0; f < frames; f++) if (rms[f] > 0.003) { sq += rms[f] * rms[f]; cnt++; }
    const rmsDb = 20 * Math.log10(Math.sqrt(sq / Math.max(1, cnt)) + 1e-9);
    const gain = Math.min(3, Math.max(0.3, Math.pow(10, (-15 - rmsDb) / 20)));

    // ---- waveform data (uint8) ----
    const wl = new Uint8Array(frames), wm = new Uint8Array(frames), wh = new Uint8Array(frames), wp = new Uint8Array(frames);
    const mL = percentile(eLow, 0.98) || 1, mM = percentile(eMid, 0.98) || 1, mH = percentile(eHigh, 0.98) || 1, mP = percentile(peak, 0.995) || 1;
    for (let f = 0; f < frames; f++) {
      wl[f] = Math.min(255, 255 * eLow[f] / mL);
      wm[f] = Math.min(255, 255 * eMid[f] / mM);
      wh[f] = Math.min(255, 255 * eHigh[f] / mH);
      wp[f] = Math.min(255, 255 * peak[f] / mP);
    }
    prog(1);

    return {
      version: 2,
      duration, bpm, beatLen, firstBeat, downbeat, barLen, nBars,
      bars, introEndBar, outroStartBar, sections,
      key, rmsDb, gain,
      wave: { fps, t0: frameTime(0), peak: wp, low: wl, mid: wm, high: wh },
      tempoConfidence: fold(bpm).sharp
    };
  }

  const api = { analyze, keyInfo, shiftedKey, keyCompat, NOTE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Analyzer = api;
})(typeof window !== 'undefined' ? window : globalThis);
