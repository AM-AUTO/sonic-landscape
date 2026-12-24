// Minimal RGB raster + PNG writer with a 5x7 font (no dependencies).
import { deflateSync } from 'node:zlib';

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

// each glyph: 5 columns, bit 0 = top row
const F = {
  ' ': '0000000000', '!': '00005f0000', '"': '0007000700', '#': '147f147f14', '%': '2313086462', '&': '3649552250', "'": '0005030000',
  '(': '001c224100', ')': '0041221c00', '*': '14083e0814', '+': '08083e0808', ',': '0050300000', '-': '0808080808', '.': '0060600000', '/': '2010080402',
  0: '3e5149453e', 1: '00427f4000', 2: '4261514946', 3: '2141454b31', 4: '1814127f10', 5: '2745454539', 6: '3c4a494930', 7: '0171090503', 8: '3649494936', 9: '064949291e',
  ':': '0036360000', ';': '0056360000', '<': '0008142241', '=': '1414141414', '>': '4122140800', '?': '0201510906', '@': '324979413e',
  A: '7e1111117e', B: '7f49494936', C: '3e41414122', D: '7f4141221c', E: '7f49494941', F: '7f09090901', G: '3e4149497a', H: '7f0808087f', I: '00417f4100',
  J: '2040413f01', K: '7f08142241', L: '7f40404040', M: '7f020c027f', N: '7f0408107f', O: '3e4141413e', P: '7f09090906', Q: '3e4151215e', R: '7f09192946',
  S: '4649494931', T: '01017f0101', U: '3f4040403f', V: '1f2040201f', W: '3f4038403f', X: '6314081463', Y: '0708700807', Z: '6151494543',
  '[': '007f414100', ']': '0041417f00', '^': '0402010204', _: '4040404040', '|': '00007f0000', '~': '0804081008',
};

export class Canvas {
  constructor(w, h, bg = [14, 16, 24]) {
    this.w = w; this.h = h; this.px = Buffer.alloc(w * h * 3);
    this.rect(0, 0, w, h, bg);
  }
  set(x, y, c) { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; const o = (y * this.w + x) * 3; this.px[o] = c[0]; this.px[o + 1] = c[1]; this.px[o + 2] = c[2]; }
  rect(x, y, w, h, c) { for (let j = Math.max(0, y | 0); j < Math.min(this.h, (y + h) | 0); j++) for (let i = Math.max(0, x | 0); i < Math.min(this.w, (x + w) | 0); i++) this.set(i, j, c); }
  vline(x, y, h, c, dash = 1) { for (let j = 0; j < h; j += dash) this.set(x, y + j, c); }
  hline(x, y, w, c, dash = 1) { for (let i = 0; i < w; i += dash) this.set(x + i, y, c); }
  line(x0, y0, x1, y1, c) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) this.set(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n), c);
  }
  text(x, y, str, c = [220, 224, 232], scale = 1) {
    let cx = x;
    for (const ch of String(str)) {
      const g = F[ch] || F[ch.toUpperCase()] || F['?'];
      for (let col = 0; col < 5; col++) {
        const bits = parseInt(g.slice(col * 2, col * 2 + 2), 16);
        for (let row = 0; row < 7; row++) if (bits >> row & 1) this.rect(cx + col * scale, y + row * scale, scale, scale, c);
      }
      cx += 6 * scale;
    }
    return cx - x;
  }
  png() {
    const { w, h } = this, raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) this.px.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
    const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  }
}
const RAMP = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]];
export const ramp = (x) => {
  x = Math.max(0, Math.min(1, x || 0)) * (RAMP.length - 1);
  const i = Math.floor(x), f = x - i, a = RAMP[i], b = RAMP[Math.min(RAMP.length - 1, i + 1)];
  return [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * f));
};
