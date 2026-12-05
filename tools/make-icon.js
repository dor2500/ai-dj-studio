// Draws build/icon.png (256x256) – a vinyl disc with an AI glow. node tools/make-icon.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const S = 256, px = Buffer.alloc(S * S * 4);
const mix = (a, b, t) => a + (b - a) * t;
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  // supersample 4x
  let R = 0, G = 0, B = 0, A = 0;
  for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
    const fx = x + (sx + 0.5) / 2, fy = y + (sy + 0.5) / 2;
    const dx = fx - 128, dy = fy - 128, r = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
    let c = [0, 0, 0, 0];
    // rounded square background
    const q = Math.max(Math.abs(dx), Math.abs(dy));
    const corner = Math.hypot(Math.max(0, Math.abs(dx) - 88), Math.max(0, Math.abs(dy) - 88));
    if (q < 124 && corner < 36) {
      const t = (fy / S);
      c = [mix(30, 14, t), mix(22, 12, t), mix(48, 22, t), 255];
    }
    // glow ring
    const glow = Math.exp(-Math.pow((r - 104) / 7, 2));
    if (c[3]) { c[0] = mix(c[0], 176, glow); c[1] = mix(c[1], 123, glow); c[2] = mix(c[2], 255, glow); }
    // disc
    if (r < 98) {
      const groove = 0.5 + 0.5 * Math.sin(r * 1.9);
      const shine = Math.max(0, Math.cos(2 * (ang + 0.8))) * 0.35;
      const v = 18 + groove * 8 + shine * 70;
      c = [v, v, v + 4, 255];
    }
    // label: cyan / orange halves
    if (r < 40) {
      const left = dx < 0;
      c = left ? [43, 196, 255, 255] : [255, 138, 43, 255];
      if (Math.abs(dx) < 1.2) c = [20, 20, 24, 255];
    }
    // waveform "AI" spike across the label
    if (r < 40) {
      const w = Math.sin(fx * 0.35) * Math.exp(-Math.pow(dx / 22, 2)) * 22;
      if (Math.abs(dy - (-w)) < 3) c = [255, 255, 255, 255];
    }
    if (r < 5) c = [10, 10, 12, 255];
    R += c[0]; G += c[1]; B += c[2]; A += c[3];
  }
  const i = (y * S + x) * 4;
  px[i] = R / 4; px[i + 1] = G / 4; px[i + 2] = B / 4; px[i + 3] = A / 4;
}
// PNG encode
const raw = Buffer.alloc((S * 4 + 1) * S);
for (let y = 0; y < S; y++) { raw[y * (S * 4 + 1)] = 0; px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4); }
const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
const crc = b => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
fs.writeFileSync(path.join(__dirname, '..', 'build', 'icon.png'), png);
console.log('icon written');
