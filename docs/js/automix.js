/* MixMind DJ – AI transition planner
 * Looks at both tracks' analysis (tempo, beat grid, phrases, energy, key) and decides
 * where to leave track A, where to enter track B, which transition technique to use,
 * how long it should be, and writes the full automation timeline for it.
 */
(function (root) {
  'use strict';
  const A = root.Analyzer;

  const T = (k, v) => (root.I18N ? root.I18N.t(k, v) : k);
  const STYLE_KEYS = { bassswap: 'stBassswap', blend: 'stBlend', filter: 'stFilter', echo: 'stEcho', cut: 'stCut' };
  const styleName = s => T(STYLE_KEYS[s]);
  const COMPAT_KEYS = { 'perfect match': 'kPerfect', 'adjacent (harmonic)': 'kAdj', 'energy boost (+2)': 'kBoost', 'relative major/minor': 'kRel', 'diagonal mix': 'kDiag', 'key clash': 'kClash', 'unknown': 'kUnknown' };
  const compatName = c => T(COMPAT_KEYS[c.label] || 'kUnknown');
  const STYLE_NAMES = new Proxy({}, { get: (o, k) => styleName(k) });

  /**
   * @param from  Deck currently playing (or scheduled)
   * @param to    Deck holding the next track (stopped)
   * @param opts  { now, mode:'best'|'now', style:'auto'|..., bars:'auto'|8|16|32,
   *               tempo:'return'|'keep', maxStretch:0.1, lead:1.5 }
   */
  function plan(from, to, opts) {
    const a = from.an, b = to.an;
    const log = [];
    const now = opts.now;
    const lead = opts.lead == null ? 1.5 : opts.lead;
    const rA = from.rateAt(now);
    const p0 = from.posAt(now);
    const bpmA = a.bpm * rA;
    log.push(T('lDeck', { d: from.id, bpm: a.bpm.toFixed(2), play: rA !== 1 ? T('lPlayingAt', { bpm: bpmA.toFixed(2) }) : '', k: a.key.name, c: a.key.camelot }));
    log.push(T('lDeckB', { d: to.id, bpm: b.bpm.toFixed(2), k: b.key.name, c: b.key.camelot, n: b.introEndBar }));

    // ---- tempo ----
    const cands = [b.bpm, b.bpm * 2, b.bpm / 2];
    const bEff = cands.reduce((x, c) => Math.abs(Math.log(c / bpmA)) < Math.abs(Math.log(x / bpmA)) ? c : x);
    let rateB = bpmA / bEff;
    const maxStretch = opts.maxStretch || 0.1;
    let tempoMatch = Math.abs(rateB - 1) <= maxStretch;
    if (bEff !== b.bpm) log.push(T('lHalf', { a: b.bpm.toFixed(1), b: bEff.toFixed(1) }));
    if (tempoMatch) log.push(T('lTempo', { d: to.id, p: (rateB * 100 - 100 >= 0 ? '+' : '') + (rateB * 100 - 100).toFixed(2), bpm: bpmA.toFixed(2) }));
    else { log.push(T('lGap', { p: (Math.abs(rateB - 1) * 100).toFixed(1) })); rateB = 1; }

    // ---- key ----
    const kA = A.shiftedKey(a.key, rA), kB = A.shiftedKey(b.key, rateB);
    const compat = A.keyCompat(kA, kB);
    compat.name = compatName(compat);
    log.push(T('lHarm', { a: kA.camelot, b: kB.camelot, sh: Math.abs(kB.semis || 0) >= 0.5 ? T('lAfterPitch') : '', l: compat.name, p: Math.round(compat.score * 100) }));
    const unsure = [[from.id, a], [to.id, b]].filter(([, x]) => x.tempoConfidence != null && x.tempoConfidence < 6.5);
    unsure.forEach(([d]) => log.push(T('lConf', { d })));

    // ---- intro character of B, outro of A ----
    const introB = b.bars.slice(0, Math.max(1, b.introEndBar));
    const introBass = introB.reduce((s, x) => s + x.low, 0) / introB.length;
    const outroA = a.bars.slice(a.outroStartBar);
    const outroBass = outroA.length ? outroA.reduce((s, x) => s + x.low, 0) / outroA.length : 1;

    // ---- choose technique ----
    let style = opts.style && opts.style !== 'auto' ? opts.style : null;
    let why = '';
    if (!style) {
      if (!tempoMatch) { style = 'echo'; why = T('wTempo'); }
      else if (unsure.length) { style = 'echo'; why = T('wConf'); }
      else if (compat.score < 0.4) { style = 'filter'; why = T('wKey'); }
      else if (b.introEndBar >= 16 && introBass < 0.55) { style = 'bassswap'; why = T('wBass', { n: b.introEndBar }); }
      else if (b.introEndBar >= 8) { style = 'blend'; why = T('wBlend'); }
      else { style = 'filter'; why = T('wShort'); }
    } else why = T('wUser');
    if (!tempoMatch && style !== 'echo' && style !== 'cut') { style = 'echo'; why = T('wTempoBlend'); }

    // ---- length (bars) ----
    let L;
    if (opts.bars && opts.bars !== 'auto') L = +opts.bars;
    else if (style === 'bassswap') L = b.introEndBar >= 32 && outroA.length >= 24 ? 32 : 16;
    else if (style === 'blend') L = 16;
    else if (style === 'filter') L = 8;
    else L = 4; // echo / cut
    if (style === 'echo' || style === 'cut') L = Math.min(L, 4);

    // ---- where B comes in: aim B's drop at the end of the transition ----
    let entryBar;
    if (style === 'echo' || style === 'cut') entryBar = Math.max(0, b.introEndBar - 8);
    else entryBar = Math.max(0, b.introEndBar - L);
    if (entryBar + L > b.nBars - 8) entryBar = 0;

    // ---- where A goes out ----
    const barTimeA = m => now + (a.downbeat + m * a.barLen - p0) / rA;     // context time of A's bar m
    const curBar = (p0 - a.downbeat) / a.barLen;
    const minBar = Math.ceil(curBar + lead / (a.barLen / rA) - 1e-6);
    const lastBar = a.nBars;
    let s;
    if (opts.mode === 'now') {
      s = Math.max(minBar, Math.ceil(curBar / 4 - 1e-6) * 4);
      if (s < minBar) s += 4;
      if (s + L > lastBar) L = Math.max(2, lastBar - s);
      log.push(T('lNow', { n: s + 1 }));
    } else {
      // ideal: overlap A's outro; transition ends no later than A's last bar
      let ideal = Math.min(a.outroStartBar, lastBar - L);
      if (style === 'echo' || style === 'cut') ideal = Math.min(a.outroStartBar, lastBar - L);
      ideal = Math.floor(ideal / 8) * 8;
      if (ideal >= minBar) s = ideal;
      else {
        s = Math.ceil(minBar / 4) * 4;
        if (s + L > lastBar) L = Math.max(2, lastBar - s);
        log.push(T('lPassed'));
      }
      log.push(T('lOutro', { o: a.outroStartBar + 1, n: a.nBars, s: s + 1 }));
    }
    if (L <= 0 || s >= lastBar) return { error: T('lNoRoom'), log };

    const barSecs = a.barLen / rA;
    const TB = k => barTimeA(s + k);                // k in bars from transition start
    const toOffset = Math.max(0, b.downbeat + entryBar * b.barLen);
    const overlap = !(style === 'echo' || style === 'cut');
    const tStart = TB(0), tEnd = TB(L);
    const tToStart = overlap ? tStart : tEnd;
    log.push(T('lTech', { s: styleName(style), n: L, sec: (L * barSecs).toFixed(1), w: why }));
    log.push(T('lEnter', { d: to.id, b: entryBar + 1, drop: entryBar ? T('lDrop') : '' }));

    // ---- automation ----
    const F = from.id, Tn = to.id;
    const xfFrom = F === 'A' ? -1 : 1, xfTo = -xfFrom;
    const ramps = [];
    const R = (target, name, v0, v1, k0, k1, curve) => ramps.push({ target, name, v0, v1, t0: TB(k0), t1: TB(k1), curve });
    const step = (target, name, v, k) => ramps.push({ target, name, v0: v, v1: v, t0: TB(k), t1: TB(k) });
    const beat = 0.25; // one beat in bars
    const volTo = opts.volTo == null ? 0.9 : opts.volTo;
    const k0 = overlap ? 0 : L;
    // To deck starts clean
    step(Tn, 'eqHigh', 0.5, k0); step(Tn, 'eqMid', 0.5, k0); step(Tn, 'echo', 0, k0); step(Tn, 'volume', volTo, k0);

    if (style === 'bassswap') {
      const h = L / 2;
      step(Tn, 'eqLow', 0, 0); step(Tn, 'filter', 0, 0);
      R('M', 'xfader', xfFrom, 0, 0, h, 'ease');
      R(F, 'eqHigh', 0.5, 0.38, h / 2, h);
      R(F, 'eqLow', 0.5, 0.0, h, h + beat);
      R(Tn, 'eqLow', 0.0, 0.5, h, h + beat);
      R(F, 'filter', 0, 0.3, h + h / 2, L);
      R('M', 'xfader', 0, xfTo, h, L, 'ease');
    } else if (style === 'blend') {
      step(Tn, 'eqLow', 0.2, 0); step(Tn, 'filter', 0, 0);
      R('M', 'xfader', xfFrom, xfTo, 0, L, 'ease');
      R(F, 'eqLow', 0.5, 0.12, L / 2, L * 3 / 4);
      R(Tn, 'eqLow', 0.2, 0.5, L / 2, L * 3 / 4);
    } else if (style === 'filter') {
      const h = L / 2;
      step(Tn, 'eqLow', 0, 0);
      R(Tn, 'filter', -0.7, 0, 0, L, 'ease');
      R(F, 'filter', 0, 0.75, 0, L);
      R('M', 'xfader', xfFrom, 0, 0, h, 'ease');
      R(F, 'eqLow', 0.5, 0, h, h + beat);
      R(Tn, 'eqLow', 0, 0.5, h, h + beat);
      R('M', 'xfader', 0, xfTo, h, L, 'ease');
    } else if (style === 'echo') {
      R(F, 'filter', 0, 0.45, 0, L - 1);
      R(F, 'echo', 0, 1, L - 1, L);
      step(F, 'echo', 0, L);
      step(Tn, 'eqLow', 0.5, L); step(Tn, 'filter', 0, L);
      step('M', 'xfader', xfTo, L);
    } else { // cut
      step(Tn, 'eqLow', 0.5, L); step(Tn, 'filter', 0, L);
      R(F, 'eqLow', 0.5, 0, L - 1, L);
      step('M', 'xfader', xfTo, L);
    }
    // put the outgoing channel back to neutral just after it stops
    const reset = L + (style === 'echo' ? 0.05 : 0.02);
    for (const [n, v] of [['eqLow', 0.5], ['eqMid', 0.5], ['eqHigh', 0.5], ['filter', 0]]) step(F, n, v, reset);

    // ---- tempo after the mix ----
    const rateSteps = [];
    let tRateEnd = tEnd;
    if (tempoMatch && Math.abs(rateB - 1) > 0.002 && (opts.tempo || 'return') === 'return') {
      const bars = 16, n = 32;
      const t0 = tEnd + barSecs * 4, dur = bars * barSecs;
      for (let i = 1; i <= n; i++) rateSteps.push({ t: t0 + dur * i / n, rate: rateB + (1 - rateB) * i / n });
      tRateEnd = t0 + dur;
      log.push(T('lGlide', { d: to.id, bpm: b.bpm.toFixed(1), n: bars }));
    }

    return {
      from: F, to: Tn, style, styleName: styleName(style), bars: L, sBar: s, entryBar,
      toOffset, toRate: rateB, tStart, tToStart, tEnd, tStop: tEnd + (style === 'echo' ? 0 : 0.02),
      tRateEnd, ramps, rateSteps, compat, tempoMatch, log,
      delayTime: Math.min(3.9, 0.75 * 60 / bpmA)
    };
  }

  // Schedules a plan on an engine.
  function execute(eng, from, to, p) {
    to.playAt(p.tToStart, p.toOffset, p.toRate);
    eng.ch[p.from].delay.delayTime.setValueAtTime(p.delayTime, p.tStart);
    const sorted = p.ramps.slice().sort((x, y) => x.t0 - y.t0);
    for (const r of sorted) eng.ramp(r.target, r.name, r.v0, r.v1, r.t0, r.t1, r.curve);
    from.scheduleStop(p.tStop);
    for (const s of p.rateSteps) to.setRate(s.rate, s.t);
  }

  /**
   * Renders a whole set (list of {buffer, an, meta}) to an AudioBuffer with OfflineAudioContext.
   * Returns { buffer, plans }.
   */
  async function renderSet(tracks, opts, onProgress) {
    const { Engine, Deck } = root.DJEngine;
    const sr = 44100;
    // Pass 1: plan on a dummy timeline (positions only) to know the length.
    const dummyCtx = new OfflineAudioContext(2, sr, sr);
    const sim = (ctx) => {
      const eng = new Engine(ctx, { offline: true });
      const plans = [];
      const decks = [];
      let side = 'A';
      let cur = new Deck(eng, eng.ch[side]);
      cur.load(tracks[0].buffer, tracks[0].an, tracks[0].meta);
      eng.ctrl.A.gain = tracks[0].an.gain; eng._apply('A', 'gain', tracks[0].an.gain, null);
      eng.ctrl.M.xfader = -1; eng._apply('M', 'xfader', -1, null);
      const startOff = Math.max(0, tracks[0].an.downbeat - 0.05);
      cur.playAt(0.05, startOff, 1);
      decks.push(cur);
      let t = 0.05;
      for (let i = 1; i < tracks.length; i++) {
        side = side === 'A' ? 'B' : 'A';
        const nx = new Deck(eng, eng.ch[side]);
        nx.load(tracks[i].buffer, tracks[i].an, tracks[i].meta);
        const p = plan(cur, nx, Object.assign({}, opts, { now: t, mode: 'best', lead: 0.5 }));
        if (p.error) throw new Error(p.error);
        // track gain for the incoming side, set just before it starts
        p.ramps.unshift({ target: side, name: 'gain', v0: tracks[i].an.gain, v1: tracks[i].an.gain, t0: p.tToStart - 0.01, t1: p.tToStart - 0.01 });
        execute(eng, cur, nx, p);
        plans.push(p);
        decks.push(nx);
        t = Math.max(p.tRateEnd, p.tEnd) + 0.1;
        cur = nx;
      }
      // end time of the last deck
      const last = cur;
      const lastSeg = last.segs[last.segs.length - 1];
      const posLast = last.rawPosAt(lastSeg.t);
      const end = lastSeg.t + (last.duration - posLast) / lastSeg.rate;
      return { eng, plans, end, decks };
    };
    const dry = sim(dummyCtx);
    const total = dry.end + 3;
    const ctx = new OfflineAudioContext(2, Math.ceil(total * sr), sr);
    const real = sim(ctx);
    if (onProgress) {
      for (let s = 5; s < total; s += 5) ctx.suspend(s).then(() => { onProgress(s / total); ctx.resume(); });
    }
    const buffer = await ctx.startRendering();
    return { buffer, plans: real.plans, duration: total };
  }

  root.AutoMix = { plan, execute, renderSet, STYLE_NAMES };
})(typeof window !== 'undefined' ? window : globalThis);
