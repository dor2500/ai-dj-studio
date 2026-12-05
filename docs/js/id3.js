/* AI DJ Studio – minimal ID3 tag reader (title / artist), with Hebrew-friendly decoding */
(function (root) {
  'use strict';
  const dec = (enc) => { try { return new TextDecoder(enc); } catch { return new TextDecoder('utf-8'); } };
  // Old Israeli MP3s often store Hebrew as windows-1255 bytes in "latin-1" frames.
  function decodeLatin(bytes) {
    let high = 0, heb = 0;
    for (const b of bytes) { if (b >= 0x80) { high++; if (b >= 0xe0 && b <= 0xfa) heb++; } }
    if (high && heb / high > 0.6) return dec('windows-1255').decode(bytes);
    return dec('iso-8859-1').decode(bytes);
  }
  function decodeText(enc, bytes) {
    let s;
    if (enc === 0) s = decodeLatin(bytes);
    else if (enc === 1) {
      if (bytes[0] === 0xfe && bytes[1] === 0xff) s = dec('utf-16be').decode(bytes.subarray(2));
      else if (bytes[0] === 0xff && bytes[1] === 0xfe) s = dec('utf-16le').decode(bytes.subarray(2));
      else s = dec('utf-16le').decode(bytes);
    } else if (enc === 2) s = dec('utf-16be').decode(bytes);
    else s = dec('utf-8').decode(bytes);
    return s.replace(/\u0000+$/g, '').split('\u0000')[0].trim();
  }
  function read(buffer) {
    const u = new Uint8Array(buffer);
    const out = {};
    if (u.length > 10 && u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33) {
      const ver = u[3];
      const size = (u[6] << 21) | (u[7] << 14) | (u[8] << 7) | u[9];
      let p = 10;
      if (u[5] & 0x40) { // extended header
        const ext = ver === 4 ? ((u[10] << 21) | (u[11] << 14) | (u[12] << 7) | u[13]) : (((u[10] << 24) | (u[11] << 16) | (u[12] << 8) | u[13]) + 4);
        p += ext;
      }
      const end = Math.min(u.length, 10 + size);
      while (p + 10 < end) {
        if (ver === 2) {
          const id = String.fromCharCode(u[p], u[p + 1], u[p + 2]);
          const sz = (u[p + 3] << 16) | (u[p + 4] << 8) | u[p + 5];
          if (!/^[A-Z0-9]{3}$/.test(id) || !sz) break;
          if (id === 'TT2' || id === 'TP1') out[id === 'TT2' ? 'title' : 'artist'] = decodeText(u[p + 6], u.subarray(p + 7, p + 6 + sz));
          p += 6 + sz; continue;
        }
        const id = String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]);
        const sz = ver === 4 ? ((u[p + 4] << 21) | (u[p + 5] << 14) | (u[p + 6] << 7) | u[p + 7]) : ((u[p + 4] << 24) | (u[p + 5] << 16) | (u[p + 6] << 8) | u[p + 7]);
        if (!/^[A-Z0-9]{4}$/.test(id) || sz <= 0 || p + 10 + sz > end) break;
        if (id === 'TIT2' || id === 'TPE1') {
          const v = decodeText(u[p + 10], u.subarray(p + 11, p + 10 + sz));
          if (v) out[id === 'TIT2' ? 'title' : 'artist'] = v;
        }
        p += 10 + sz;
      }
    }
    if ((!out.title || !out.artist) && u.length > 128) {
      const t = u.subarray(u.length - 128);
      if (t[0] === 0x54 && t[1] === 0x41 && t[2] === 0x47) {
        const f = (a, b) => decodeLatin(t.subarray(a, b)).replace(/\u0000.*$/, '').trim();
        out.title = out.title || f(3, 33); out.artist = out.artist || f(33, 63);
      }
    }
    if (!out.title) delete out.title;
    if (!out.artist) delete out.artist;
    return out;
  }
  root.ID3 = { read };
})(typeof window !== 'undefined' ? window : globalThis);
