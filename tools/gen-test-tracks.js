// Generates synthetic dance tracks with a known tempo, key and structure,
// used to check the analyzer and the automix.  node tools/gen-test-tracks.js
const fs = require('fs');
const path = require('path');

const SR = 44100;
const midi = m => 440 * Math.pow(2, (m - 69) / 12);

function makeTrack({ bpm, offset, rootMidi, minor, progression, introBars, mainBars, outroBars, seed }) {
  const beat = 60 / bpm, bar = beat * 4;
  const totalBars = introBars + mainBars + outroBars;
  const dur = offset + totalBars * bar + 1.5;
  const n = Math.floor(dur * SR);
  const L = new Float32Array(n), R = new Float32Array(n);
  let s = seed;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  const add = (t, buf, gain, pan = 0) => {
    const i0 = Math.floor(t * SR);
    const gl = gain * Math.min(1, 1 - pan), gr = gain * Math.min(1, 1 + pan);
    for (let i = 0; i < buf.length && i0 + i < n; i++) { L[i0 + i] += buf[i] * gl; R[i0 + i] += buf[i] * gr; }
  };
  // instruments
  const kick = new Float32Array(Math.floor(0.35 * SR));
  { let ph = 0; for (let i = 0; i < kick.length; i++) { const t = i / SR; const f = 48 + 110 * Math.exp(-t * 28); ph += 2 * Math.PI * f / SR; kick[i] = Math.sin(ph) * Math.exp(-t * 7) ; } }
  const hat = new Float32Array(Math.floor(0.06 * SR));
  { let p = 0; for (let i = 0; i < hat.length; i++) { const w = rnd(); hat[i] = (w - p) * Math.exp(-i / SR * 70); p = w; } }
  const clap = new Float32Array(Math.floor(0.2 * SR));
  { let lp = 0; for (let i = 0; i < clap.length; i++) { const w = rnd(); lp += 0.35 * (w - lp); clap[i] = (w - lp) * Math.exp(-i / SR * 22); } }
  const crash = new Float32Array(Math.floor(1.6 * SR));
  { let p = 0; for (let i = 0; i < crash.length; i++) { const w = rnd(); crash[i] = (w - p) * Math.exp(-i / SR * 2.6) * 0.5; p = w; } }
  function bassNote(m, len) {
    const b = new Float32Array(Math.floor(len * SR)); const f = midi(m); let lp = 0, ph = 0;
    for (let i = 0; i < b.length; i++) { ph = (ph + f / SR) % 1; const saw = 2 * ph - 1; lp += 0.08 * (saw - lp); const env = Math.min(1, i / 200) * Math.min(1, (b.length - i) / 400); b[i] = lp * env; }
    return b;
  }
  function pad(notes, len) {
    const b = new Float32Array(Math.floor(len * SR));
    for (const m of notes) { const f = midi(m); for (let i = 0; i < b.length; i++) { const env = Math.min(1, i / (0.05 * SR)) * Math.min(1, (b.length - i) / (0.1 * SR)); b[i] += (Math.sin(2 * Math.PI * f * i / SR) + 0.3 * Math.sin(4 * Math.PI * f * i / SR)) * env / notes.length; } }
    return b;
  }
  const third = minor ? 3 : 4;
  for (let m = 0; m < totalBars; m++) {
    const t0 = offset + m * bar;
    const main = m >= introBars && m < introBars + mainBars;
    const chordRoot = rootMidi + progression[m % progression.length];
    const chordMinor = minor ? [0, 5, 7].indexOf(progression[m % progression.length]) === 0 || progression[m % progression.length] === 7 && minor : false;
    if (m % 8 === 0 && m > 0) add(t0, crash, 0.25, 0.2);
    for (let b = 0; b < 4; b++) {
      const tb = t0 + b * beat;
      add(tb, kick, 0.9);
      add(tb + beat / 2, hat, 0.22, -0.3);
      if (main || m >= introBars - 8) add(tb + beat / 4, hat, 0.08, 0.3);
      if (main && (b === 1 || b === 3)) add(tb, clap, 0.3, 0.1);
      if (main) add(tb + beat / 2, bassNote(chordRoot - 24, beat * 0.45), 0.55);
    }
    if (main) {
      const q = chordMinor ? 3 : (progression[m % progression.length] === 0 ? third : 4);
      add(t0, pad([chordRoot, chordRoot + q, chordRoot + 7, chordRoot + 12], bar), 0.22);
    }
  }
  // normalise
  let pk = 0; for (let i = 0; i < n; i++) pk = Math.max(pk, Math.abs(L[i]), Math.abs(R[i]));
  const g = 0.89 / pk; for (let i = 0; i < n; i++) { L[i] *= g; R[i] *= g; }
  return { L, R, n };
}

function writeWav(file, { L, R, n }) {
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(L[i] * 32767))), 44 + i * 4);
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(R[i] * 32767))), 46 + i * 4);
  }
  fs.writeFileSync(file, buf);
}

const out = path.join(__dirname, '..', 'test-audio');
fs.mkdirSync(out, { recursive: true });
const tracks = [
  { file: 'Test Artist - Night Drive (124 Am).wav', bpm: 124, offset: 0.37, rootMidi: 57, minor: true, progression: [0, 0, 8, 8, 3, 3, 10, 10], introBars: 16, mainBars: 48, outroBars: 16, seed: 11 },
  { file: 'Test Artist - Sunrise Groove (127 Em).wav', bpm: 127, offset: 0.12, rootMidi: 52, minor: true, progression: [0, 0, 8, 8, 3, 3, 10, 10], introBars: 16, mainBars: 48, outroBars: 16, seed: 23 },
  { file: 'Test Artist - Deep Pulse (122 Fm).wav', bpm: 122, offset: 0.9, rootMidi: 53, minor: true, progression: [0, 0, 8, 8, 3, 3, 10, 10], introBars: 8, mainBars: 40, outroBars: 16, seed: 37 }
];
for (const t of tracks) {
  writeWav(path.join(out, t.file), makeTrack(t));
  console.log('wrote', t.file);
}
fs.writeFileSync(path.join(out, 'expected.json'), JSON.stringify(tracks, null, 1));
