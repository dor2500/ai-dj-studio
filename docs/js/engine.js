/* MixMind DJ – audio engine
 * Engine(ctx) works with a live AudioContext or an OfflineAudioContext (mix export).
 * Channel = mixer strip (gain, 3-band EQ, filter, echo, fader, crossfader side).
 * Deck    = player of one track, routed into a Channel. Positions are computed from
 *           scheduled start time and rate segments, so everything is sample-accurate.
 */
(function (root) {
  'use strict';

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- control → audio-param mapping ----------
  function eqDb(v) { // knob 0..1, 0.5 = flat
    return v >= 0.5 ? (v - 0.5) * 2 * 6 : -Math.pow((0.5 - v) * 2, 0.8) * 32;
  }
  function filterFreqs(v) { // -1..1  (<0 low-pass, >0 high-pass)
    const lp = v < -0.02 ? 20000 * Math.pow(10, v * 2.2) : 22000;
    const hp = v > 0.02 ? 20 * Math.pow(10, v * 2.6) : 10;
    return { lp, hp };
  }
  function faderGain(v) { return v <= 0 ? 0 : Math.pow(v, 2) * 1.1; }

  class Channel {
    constructor(eng, id) {
      const ctx = eng.ctx;
      this.eng = eng; this.id = id;
      this.input = ctx.createGain();           // trim / auto-gain
      this.low = ctx.createBiquadFilter(); this.low.type = 'lowshelf'; this.low.frequency.value = 220;
      this.mid = ctx.createBiquadFilter(); this.mid.type = 'peaking'; this.mid.frequency.value = 1000; this.mid.Q.value = 0.8;
      this.high = ctx.createBiquadFilter(); this.high.type = 'highshelf'; this.high.frequency.value = 3800;
      this.hp = ctx.createBiquadFilter(); this.hp.type = 'highpass'; this.hp.frequency.value = 10; this.hp.Q.value = 1.1;
      this.lp = ctx.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 22000; this.lp.Q.value = 1.1;
      this.vol = ctx.createGain();
      this.xf = ctx.createGain();
      this.echoSend = ctx.createGain(); this.echoSend.gain.value = 0;
      this.delay = ctx.createDelay(4); this.delay.delayTime.value = 0.375;
      this.fbFilter = ctx.createBiquadFilter(); this.fbFilter.type = 'bandpass'; this.fbFilter.frequency.value = 1400; this.fbFilter.Q.value = 0.5;
      this.fb = ctx.createGain(); this.fb.gain.value = 0.55;
      this.echoOut = ctx.createGain(); this.echoOut.gain.value = 0.8;
      this.meter = ctx.createAnalyser(); this.meter.fftSize = 512;

      this.input.connect(this.low); this.low.connect(this.mid); this.mid.connect(this.high);
      this.high.connect(this.hp); this.hp.connect(this.lp); this.lp.connect(this.vol);
      this.vol.connect(this.xf); this.xf.connect(eng.mix);
      this.vol.connect(this.meter);
      this.vol.connect(this.echoSend); this.echoSend.connect(this.delay);
      this.delay.connect(this.fbFilter); this.fbFilter.connect(this.fb); this.fb.connect(this.delay);
      this.delay.connect(this.echoOut); this.echoOut.connect(eng.mix);
    }
    // returns [[AudioParam, value], ...] for a control value
    map(name, v) {
      switch (name) {
        case 'gain': return [[this.input.gain, v]];
        case 'eqLow': return [[this.low.gain, eqDb(v)]];
        case 'eqMid': return [[this.mid.gain, eqDb(v)]];
        case 'eqHigh': return [[this.high.gain, eqDb(v)]];
        case 'filter': { const f = filterFreqs(v); return [[this.lp.frequency, f.lp], [this.hp.frequency, f.hp]]; }
        case 'volume': return [[this.vol.gain, faderGain(v)]];
        case 'echo': return [[this.echoSend.gain, v * 0.9]];
        case 'xfGain': return [[this.xf.gain, v]];
        default: return [];
      }
    }
    allParams() {
      return [this.input.gain, this.low.gain, this.mid.gain, this.high.gain, this.lp.frequency, this.hp.frequency,
        this.vol.gain, this.echoSend.gain, this.xf.gain];
    }
  }

  class Engine {
    constructor(ctx, opts = {}) {
      this.ctx = ctx;
      this.offline = !!opts.offline;
      this.mix = ctx.createGain();
      this.master = ctx.createGain(); this.master.gain.value = 0.9;
      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -2; this.limiter.knee.value = 0; this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.002; this.limiter.release.value = 0.12;
      this.out = ctx.createGain(); this.out.gain.value = 1;
      this.mix.connect(this.master); this.master.connect(this.limiter); this.limiter.connect(this.out);
      this.out.connect(ctx.destination);
      if (!this.offline) {
        this.split = ctx.createChannelSplitter(2);
        this.meterL = ctx.createAnalyser(); this.meterR = ctx.createAnalyser();
        this.meterL.fftSize = this.meterR.fftSize = 512;
        this.limiter.connect(this.split); this.split.connect(this.meterL, 0); this.split.connect(this.meterR, 1);
        if (ctx.createMediaStreamDestination) { this.recDest = ctx.createMediaStreamDestination(); this.limiter.connect(this.recDest); }
      }
      this.ch = { A: new Channel(this, 'A'), B: new Channel(this, 'B') };
      this.ctrl = {
        A: { gain: 1, eqLow: 0.5, eqMid: 0.5, eqHigh: 0.5, filter: 0, volume: 0.9, echo: 0 },
        B: { gain: 1, eqLow: 0.5, eqMid: 0.5, eqHigh: 0.5, filter: 0, volume: 0.9, echo: 0 },
        M: { xfader: 0, master: 0.9 }
      };
      this.ramps = [];
      for (const id of ['A', 'B']) for (const k in this.ctrl[id]) this._apply(id, k, this.ctrl[id][k], null);
      this._apply('M', 'xfader', 0, null);
    }
    now() { return this.ctx.currentTime; }

    _paramsFor(target, name, v) {
      if (target === 'M') {
        if (name === 'xfader') {
          const p = (clamp(v, -1, 1) + 1) / 2;
          return [[this.ch.A.xf.gain, Math.cos(p * Math.PI / 2) * 1.0], [this.ch.B.xf.gain, Math.sin(p * Math.PI / 2) * 1.0]]
            .map(([pr, g]) => [pr, Math.min(1, g * 1.41)]);
        }
        if (name === 'master') return [[this.master.gain, v]];
        return [];
      }
      return this.ch[target].map(name, v);
    }
    _apply(target, name, v, when) {
      for (const [p, val] of this._paramsFor(target, name, v)) {
        if (when == null) p.value = val;
        else { p.cancelScheduledValues(when); p.setTargetAtTime(val, when, 0.008); }
      }
    }
    // Manual control change (UI): cancels AI automation of that control.
    set(target, name, v) {
      this.ramps = this.ramps.filter(r => !(r.target === target && r.name === name));
      this.ctrl[target][name] = v;
      this._apply(target, name, v, this.offline ? null : this.now());
    }
    // Scheduled automation of a control from v0 to v1 between t0 and t1 (t0===t1 => step).
    ramp(target, name, v0, v1, t0, t1, curve) {
      const r = { target, name, v0, v1, t0, t1, curve: curve || 'lin' };
      this.ramps.push(r);
      const steps = t1 > t0 ? Math.max(2, Math.ceil((t1 - t0) * 40)) : 0;
      const first = this._paramsFor(target, name, v0);
      for (const [p, val] of first) { p.cancelScheduledValues(t0); p.setValueAtTime(val, t0); }
      if (!steps) {
        for (const [p, val] of this._paramsFor(target, name, v1)) p.setValueAtTime(val, t0 + 0.0001);
        return r;
      }
      for (let i = 1; i <= steps; i++) {
        const t = t0 + (t1 - t0) * i / steps;
        const v = this.rampValue(r, t);
        for (const [p, val] of this._paramsFor(target, name, v)) p.linearRampToValueAtTime(val, t);
      }
      return r;
    }
    rampValue(r, t) {
      if (t <= r.t0) return r.v0;
      if (t >= r.t1) return r.v1;
      let x = (t - r.t0) / (r.t1 - r.t0);
      if (r.curve === 'ease') x = x * x * (3 - 2 * x);
      return r.v0 + (r.v1 - r.v0) * x;
    }
    // Current value of a control for the UI (follows automation).
    value(target, name, t) {
      t = t == null ? this.now() : t;
      let v = this.ctrl[target][name], best = null;
      for (const r of this.ramps) if (r.target === target && r.name === name && r.t0 <= t && (!best || r.t0 >= best.t0)) best = r;
      if (best) v = this.rampValue(best, t);
      return v;
    }
    // Commit finished ramps into ctrl state (called by the UI loop).
    tick() {
      const t = this.now();
      const done = this.ramps.filter(r => r.t1 <= t).sort((a, b) => a.t1 - b.t1);
      for (const r of done) this.ctrl[r.target][r.name] = r.v1;
      if (done.length) this.ramps = this.ramps.filter(r => r.t1 > t);
    }
    cancelAutomation() {
      const t = this.now();
      const vals = {};
      for (const id of ['A', 'B', 'M']) { vals[id] = {}; for (const k in this.ctrl[id]) vals[id][k] = this.value(id, k, t); }
      this.ramps = [];
      for (const id of ['A', 'B']) for (const p of this.ch[id].allParams()) p.cancelScheduledValues(t);
      this.master.gain.cancelScheduledValues(t);
      for (const id of ['A', 'B', 'M']) for (const k in vals[id]) { this.ctrl[id][k] = vals[id][k]; this._apply(id, k, vals[id][k], t); }
    }
    level(analyser) {
      const a = analyser._buf || (analyser._buf = new Float32Array(analyser.fftSize));
      analyser.getFloatTimeDomainData(a);
      let pk = 0; for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > pk) pk = v; }
      return pk;
    }
  }

  class Deck {
    constructor(eng, channel) {
      this.eng = eng; this.ch = channel; this.id = channel.id;
      this.buffer = null; this.an = null; this.meta = null;
      this.playing = false; this.src = null;
      this.anchorT = 0; this.anchorPos = 0; this.segs = [{ t: 0, rate: 1 }];
      this.pausedPos = 0; this.stopAt = Infinity;
      this.pitch = 1;            // user tempo (pitch slider)
      this.loop = null;          // {start, end}
      this.cue = 0; this.hotcues = [null, null, null, null];
      this.onEnded = null;
    }
    get duration() { return this.buffer ? this.buffer.duration : 0; }
    load(buffer, analysis, meta) {
      this.stop();
      this.buffer = buffer; this.an = analysis; this.meta = meta;
      this.pausedPos = 0; this.cue = analysis ? Math.max(0, analysis.downbeat) : 0;
      this.hotcues = [null, null, null, null]; this.loop = null;
      this.pitch = 1; this.segs = [{ t: 0, rate: 1 }];
    }
    rateAt(t) {
      let r = this.segs[0].rate;
      for (const s of this.segs) { if (s.t <= t) r = s.rate; else break; }
      return r;
    }
    rawPosAt(t) {
      if (!this.playing) return this.pausedPos;
      if (t > this.stopAt) t = this.stopAt;
      if (t <= this.anchorT) return this.anchorPos;
      let pos = this.anchorPos, prevT = this.anchorT, rate = this.rateAt(this.anchorT);
      for (const s of this.segs) {
        if (s.t <= prevT) { rate = s.rate; continue; }
        if (s.t >= t) break;
        pos += (s.t - prevT) * rate; prevT = s.t; rate = s.rate;
      }
      return pos + (t - prevT) * rate;
    }
    posAt(t) {
      let p = this.rawPosAt(t);
      if (this.playing && this.loop && p >= this.loop.end) p = this.loop.start + (p - this.loop.start) % (this.loop.end - this.loop.start);
      return Math.min(p, this.duration);
    }
    pos() { return this.posAt(this.eng.now()); }
    isRunning(t) { t = t == null ? this.eng.now() : t; return this.playing && t >= this.anchorT && t < this.stopAt; }
    bpmNow() { return this.an ? this.an.bpm * this.rateAt(this.eng.now()) : 0; }

    _kill() {
      if (this.src) { const s = this.src; this.src = null; try { s.onended = null; s.stop(); } catch (e) {} s.disconnect(); }
    }
    // Start playback at context time `when`, from buffer offset `offset`, at `rate`.
    playAt(when, offset, rate) {
      if (!this.buffer) return;
      this._kill();
      const ctx = this.eng.ctx;
      const src = ctx.createBufferSource();
      src.buffer = this.buffer;
      rate = rate || this.pitch;
      src.playbackRate.setValueAtTime(rate, 0);
      src.playbackRate.setValueAtTime(rate, when);
      if (this.loop) { src.loop = true; src.loopStart = this.loop.start; src.loopEnd = this.loop.end; }
      src.connect(this.ch.input);
      src.start(when, Math.max(0, Math.min(offset, this.buffer.duration - 0.01)));
      src.onended = () => {
        if (this.src !== src) return;
        this.pausedPos = this.posAt(this.stopAt < Infinity ? this.stopAt : this.eng.now());
        this.playing = false; this.src = null; this.stopAt = Infinity;
        if (this.onEnded) this.onEnded(this);
      };
      this.src = src; this.playing = true; this.stopAt = Infinity;
      this.anchorT = when; this.anchorPos = offset; this.segs = [{ t: when, rate }];
      this.pitch = rate;
    }
    setRate(rate, when) {
      when = when == null ? this.eng.now() : when;
      this.segs = this.segs.filter(s => s.t < when);
      this.segs.push({ t: when, rate });
      if (this.src) { this.src.playbackRate.cancelScheduledValues(when); this.src.playbackRate.setValueAtTime(rate, when); }
      if (!this.playing || when <= this.eng.now() + 0.001) this.pitch = rate;
    }
    scheduleStop(when) { if (this.src) { this.src.stop(when); this.stopAt = when; } }
    play() { if (!this.playing && this.buffer) this.playAt(this.eng.now() + 0.01, this.pausedPos, this.pitch); }
    pause() {
      if (!this.playing) return;
      this.pausedPos = this.pos(); this.pitch = this.rateAt(this.eng.now());
      this._kill(); this.playing = false; this.stopAt = Infinity;
    }
    stop() { this.pause(); this.pausedPos = 0; }
    toggle() { this.playing ? this.pause() : this.play(); }
    seek(p) {
      p = clamp(p, 0, Math.max(0, this.duration - 0.05));
      if (this.loop && (p < this.loop.start || p >= this.loop.end)) this.loop = null;
      if (this.playing) this.playAt(this.eng.now() + 0.005, p, this.rateAt(this.eng.now()));
      else this.pausedPos = p;
    }
    // ----- beat grid helpers -----
    beatIndexAt(p) { const a = this.an; return (p - a.firstBeat) / a.beatLen; }
    nearestBeatPos(p) { const a = this.an; return a.firstBeat + Math.round((p - a.firstBeat) / a.beatLen) * a.beatLen; }
    barPos(m) { return this.an.downbeat + m * this.an.barLen; }
    // ----- loops -----
    setLoop(beats) {
      if (!this.an) return;
      if (this.loop && Math.abs((this.loop.end - this.loop.start) - beats * this.an.beatLen) < 1e-3) { this.exitLoop(); return; }
      const p = this.pos();
      const a = this.an;
      const start = this.loop ? this.loop.start : a.firstBeat + Math.floor((p - a.firstBeat) / a.beatLen + 0.02) * a.beatLen;
      const end = start + beats * a.beatLen;
      if (this.playing) {
        // re-anchor so position math stays exact
        const now = this.eng.now();
        let cur = this.posAt(now);
        if (cur >= end) cur = start + (cur - start) % (end - start);
        this.loop = { start, end };
        this.playAt(now + 0.005, cur + 0.005 * this.rateAt(now), this.rateAt(now));
      } else this.loop = { start, end };
    }
    exitLoop() {
      if (!this.loop) return;
      if (this.playing) {
        const now = this.eng.now(); const cur = this.posAt(now);
        this.loop = null;
        this.playAt(now + 0.005, cur + 0.005 * this.rateAt(now), this.rateAt(now));
      } else this.loop = null;
    }
    // ----- sync to another deck (tempo + beat phase) -----
    syncTo(other) {
      if (!this.an || !other.an) return;
      const target = other.bpmNow() || other.an.bpm;
      let base = this.an.bpm;
      const cands = [base, base * 2, base / 2];
      base = cands.reduce((b, c) => Math.abs(Math.log(c / target)) < Math.abs(Math.log(b / target)) ? c : b);
      const mult = base / this.an.bpm;
      const rate = target / base;
      const now = this.eng.now();
      if (this.playing && other.isRunning(now)) {
        const po = other.posAt(now), pt = this.posAt(now);
        const phO = ((po - other.an.firstBeat) / other.an.beatLen) % 1;
        const myBeat = this.an.beatLen / mult;
        const phT = ((pt - this.an.firstBeat) / myBeat) % 1;
        let d = phO - phT; d -= Math.round(d);
        this.playAt(now + 0.005, pt + d * myBeat + 0.005 * rate, rate);
      } else this.setRate(rate);
      this.pitch = rate;
    }
  }

  root.DJEngine = { Engine, Deck, Channel, eqDb, filterFreqs, clamp };
})(typeof window !== 'undefined' ? window : globalThis);
