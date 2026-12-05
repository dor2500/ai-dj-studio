// Runs the analyzer on test-audio/*.wav and compares with the known values.
const fs = require('fs');
const path = require('path');
const A = require('../renderer/js/analyzer.js');

function readWav(file) {
  const b = fs.readFileSync(file);
  let p = 12, fmt, data;
  while (p < b.length) {
    const id = b.toString('ascii', p, p + 4), sz = b.readUInt32LE(p + 4);
    if (id === 'fmt ') fmt = { ch: b.readUInt16LE(p + 10), sr: b.readUInt32LE(p + 12) };
    if (id === 'data') data = b.subarray(p + 8, p + 8 + sz);
    p += 8 + sz;
  }
  const n = data.length / (2 * fmt.ch);
  const chans = Array.from({ length: fmt.ch }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < fmt.ch; c++) chans[c][i] = data.readInt16LE((i * fmt.ch + c) * 2) / 32768;
  return { chans, sr: fmt.sr };
}

(async () => {
  const dir = path.join(__dirname, '..', 'test-audio');
  const exp = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
  let fails = 0;
  for (const e of exp) {
    const { chans, sr } = readWav(path.join(dir, e.file));
    const t0 = Date.now();
    const r = await A.analyze(chans, sr);
    const beat = 60 / e.bpm;
    const phaseErr = ((r.firstBeat - e.offset) % beat + beat * 1.5) % beat - beat / 2;
    const dbErr = ((r.downbeat - e.offset) % (beat * 4) + beat * 6) % (beat * 4) - beat * 2;
    const ok = Math.abs(r.bpm - e.bpm) < 0.05 && Math.abs(phaseErr) < 0.02 && Math.abs(dbErr) < 0.02;
    if (!ok) fails++;
    console.log(`${ok ? 'PASS' : 'FAIL'} ${e.file}
   bpm ${r.bpm.toFixed(3)} (want ${e.bpm})  beat phase err ${(phaseErr * 1000).toFixed(1)} ms  downbeat err ${(dbErr * 1000).toFixed(1)} ms
   key ${r.key.name} ${r.key.camelot}  intro ends bar ${r.introEndBar} (want ${e.introBars})  outro from bar ${r.outroStartBar} (want ${e.introBars + e.mainBars})  bars ${r.nBars}
   conf ${r.tempoConfidence.toFixed(2)}  gain ${r.gain.toFixed(2)}  sections ${r.sections.map(s => s.bar + s.type[0]).join(' ')}  ${Date.now() - t0} ms`);
  }
  process.exit(fails ? 1 : 0);
})();
