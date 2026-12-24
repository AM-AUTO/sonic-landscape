/**
 * The POIs as objects on the sheet: each type its own silhouette, 12-20 px, drawn from primitives into
 * a scratch tile, then outlined in ink (with a paper halo by day) and blitted to the framebuffer.
 * Pure (no DOM). States: 'idle' | 'primed' | 'awake'.
 *
 * drawPoiObject(fb, type, x, y, o)   x,y = screen px of the POI cell centre
 *   o: { state, beat (float beats), t (s), progress 0..1, n, hitAge (s, or <0), accent (palette name),
 *        snow, moss, halo (u32 or 0), variant (int) }
 */
import { PAL_U32 as U } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH } from '../world/codes.js';
import { put, dput, ring, line } from './pix.js';

export const W = 36, H = 36;
export const AX = 18, AY = 28;                 // tile anchor: the object's foot (POI centre is 5 px above)
const T = new Uint32Array(W * H);

function p(x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 1 && y >= 1 && x < W - 1 && y < H - 1) T[y * W + x] = c; }
function box(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) p(x + i, y + j, c); }
function span(y, x0, x1, c) { for (let x = Math.round(x0); x <= Math.round(x1); x++) p(x, y, c); }
/** a rounded stone lit from the top left, ink-edged */
function rock(cx, cy, rx, ry, tones) {
  for (let y = -ry - 1; y <= ry + 1; y++) for (let x = -rx - 1; x <= rx + 1; x++) {
    const d = (x / (rx + 0.45)) ** 2 + (y / (ry + 0.45)) ** 2;
    if (d > 1.45) continue;
    if (d > 0.92) { p(cx + x, cy + y, U.ink); continue; }
    const lit = -(x / (rx || 1)) * 0.6 - (y / (ry || 1)) * 0.8;
    p(cx + x, cy + y, lit > 0.45 ? tones[2] : lit > -0.25 ? tones[1] : tones[0]);
  }
}
const GREY = [U.slate, U.ash, U.fog], DARK = [U.char, U.slate, U.ash], PALE = [U.ash, U.rock, U.snow];

const pmod = (a, m) => ((a % m) + m) % m;
const pulseOf = (beat) => Math.max(0, 1 - ((beat % 1) + 1) % 1 * 4);   // 1 at the beat, gone a quarter later

const ART = {
  // an OS trig pillar: squat, tapered concrete, flat cap with the brass spider, flush bracket
  trig(o) {
    const brass = o.state === 'awake' ? U.flame : U.lamp;
    for (let y = 16; y <= 25; y++) {
      const hw = 3 + Math.floor((y - 16) / 4);
      span(y, AX - hw, AX - hw + 1, U.snow);
      span(y, AX - hw + 2, AX + 1, U.fog);
      span(y, AX + 2, AX + hw, U.ash);
    }
    box(AX - 4, 13, 9, 3, U.fog); span(13, AX - 4, AX + 4, U.snow); span(15, AX - 4, AX + 4, U.slate);
    span(14, AX - 2, AX + 2, brass); p(AX, 13, brass); p(AX, 15, brass);
    box(AX - 1, 19, 3, 3, U.ink); p(AX, 20, o.state === 'awake' ? o.acc : U.slate);
    box(AX - 7, 26, 15, 2, U.rock); span(26, AX - 7, AX + 7, U.fog); span(27, AX - 7, AX + 7, U.ash);
    if (o.state !== 'idle') { box(AX, 9, 1, 3, brass); p(AX, 7, U.snow); }
  },
  // a heaped cairn, stone by stone; struck, the stones fly and drop back
  cairn(o) {
    const S = [[-5, 25, 3, 2], [1, 26, 4, 2], [7, 26, 2, 1], [-2, 22, 3, 2], [4, 22, 3, 2], [0, 18, 3, 2], [-1, 14, 2, 2], [0, 11, 1, 1]];
    const a = o.hitAge >= 0 && o.hitAge < 1.6 ? o.hitAge : -1;
    const hop = o.state === 'awake' ? pulseOf(o.beat) : 0;
    for (let i = 0; i < S.length; i++) {
      let [dx, y, rx, ry] = S[i];
      if (a >= 0 && i > 1) {                        // thrown out along its own ray, then back onto the heap
        const k = a < 0.3 ? a / 0.3 : a < 0.9 ? 1 : 1 - (a - 0.9) / 0.7;
        const dir = (i & 1 ? 1 : -1) * (5 + (i % 3) * 3);
        dx += Math.round(dir * k);
        y += Math.round((21 + (i % 4) * 2 - y) * k - Math.sin(Math.min(1, a / 0.3) * Math.PI) * 7);
      } else if (hop > 0 && i === 7) y -= Math.round(hop * 3);
      else if (hop > 0.5 && i > 4) y -= 1;
      rock(AX + dx, y, rx, ry, i % 3 === 0 ? PALE : GREY);
    }
    if (o.state === 'awake') p(AX, 11 - Math.round(hop * 3), o.acc);
  },
  // a crannog: a round thatched house on stilts, standing in its own water
  lochan(o) {
    for (let y = -4; y <= 4; y++) { const w = Math.round(10 * Math.sqrt(1 - (y / 4.6) ** 2)); span(24 + y, AX - w, AX + w, y < -2 ? U.waterDeep : y > 2 ? U.waterInk : U.water); }
    for (const x of [-5, -2, 2, 5]) { box(AX + x, 20, 1, 5, U.char); p(AX + x, 25, U.water); }
    span(19, AX - 7, AX + 7, U.woodDark); span(20, AX - 7, AX + 7, U.char);
    box(AX - 5, 16, 11, 3, U.contourIdx); for (let x = -4; x <= 4; x += 2) p(AX + x, 17, U.contour);
    const lit = o.state !== 'idle';
    box(AX - 1, 16, 3, 3, lit ? (o.state === 'awake' && pulseOf(o.beat) > 0.4 ? U.flame : U.lamp) : U.ink);
    for (let y = 8; y <= 15; y++) { const hw = (y - 8) * 1.1 + 0.5; span(y, AX - hw, AX + hw, y & 1 ? U.lamp : U.contour); span(y, AX + hw * 0.35, AX + hw, y & 1 ? U.contourIdx : U.contour); p(AX - hw, y, U.flame); }
    p(AX, 6, U.char); p(AX, 7, U.char);
    const sway = lit ? Math.round(Math.sin(o.t * 3)) : 0;
    for (const [dx, h] of [[-10, 4], [-8, 6], [9, 5]]) { line3(AX + dx, 25, AX + dx + sway, 25 - h, U.woodDark); p(AX + dx + sway, 25 - h, U.lamp); }
  },
  // the fall: a split rock step, the water fanning out into its pool
  waterfall(o) {
    const lip = [13, 11, 10, 9, 10, 12, 12, 12, 12, 12, 12, 12, 12, 11, 9, 9, 10, 12, 15];
    for (let i = 0; i < lip.length; i++) {
      const x = AX - 9 + i;
      for (let y = lip[i]; y <= 26 - (i === 0 || i === 18 ? 2 : 0); y++) {
        const d = y - lip[i];
        p(x, y, d === 0 ? U.fog : d === 1 ? U.ash : i < 9 ? ((y + i * 3) % 7 === 0 ? U.ash : U.slate) : ((y + i * 2) % 6 === 0 ? U.ink : U.char));
      }
    }
    const speed = o.state === 'awake' ? 22 : o.state === 'primed' ? 15 : 8;
    const off = [0, 3, 1, 5, 2, 6, 4, 1, 3, 5, 2];
    for (let y = 12; y <= 25; y++) {
      const hw = y < 15 ? 3 : y < 21 ? 3 + (y > 17 ? 1 : 0) : 5;
      for (let x = -hw; x <= hw; x++) {
        const k = pmod(y - Math.floor(o.t * speed) + off[x + 5], 6);
        let c = k < 2 ? U.snow : k < 4 ? U.water : (o.state === 'awake' ? (pulseOf(o.beat) > 0.3 ? o.acc : U.ice) : U.waterDeep);
        if ((x === -hw || x === hw) && k >= 2) c = U.waterInk;
        p(AX + x, y, c);
      }
    }
    for (let y = -2; y <= 2; y++) { const w = Math.round(10 * Math.sqrt(1 - (y / 2.7) ** 2)); span(27 + y, AX - w, AX + w, y > 0 ? U.waterInk : U.waterDeep); }
    for (let x = -6; x <= 6; x++) { const b = (Math.floor(o.t * 8) + x * 3) & 3; p(AX + x, 26 - (b === 0 ? 1 : 0), U.snow); if (b === 1) p(AX + x, 27, U.water); }
  },
  // a stone cottage: gable, chimney, window; the door opens to lamplight
  bothy(o) {
    box(AX + 4, 10, 3, 6, U.slate); box(AX + 3, 9, 5, 2, U.ash);
    for (let y = 12; y <= 18; y++) { const hw = 2 + (y - 12) * 1.35; span(y, AX - hw, AX + hw, o.snow && y < 16 ? (y < 15 ? U.snow : U.frost) : y & 1 ? U.steelD : U.steel); p(AX - hw, y, U.blue); }
    box(AX - 8, 19, 17, 8, U.rock);
    for (let y = 19; y <= 26; y += 2) for (let x = -8; x <= 8; x += 4) p(AX + x + (y % 4 ? 2 : 0), y, U.ash);
    span(19, AX - 8, AX + 8, U.slate);
    const lit = o.state !== 'idle';
    const win = lit ? (o.state === 'awake' && pulseOf(o.beat) > 0.4 ? U.flame : U.lamp) : U.deepblue;
    for (const wx of [-7, 4]) { box(AX + wx, 20, 4, 4, U.ink); box(AX + wx + 1, 21, 2, 2, win); }
    const open = o.state === 'awake' ? 1 : Math.max(0, Math.min(1, o.progress || 0));
    box(AX - 2, 20, 5, 7, U.ink); box(AX - 1, 21, 3, 6, U.woodDark);
    if (open > 0.02 || lit) { const w = Math.max(1, Math.round(open * 3)); box(AX - 1, 21, w, 6, U.flame); p(AX - 1, 26, U.lamp); }
  },
  // a tall standing stone; bumped, it rocks on its foot
  stone(o) {
    const a = o.hitAge >= 0 && o.hitAge < 1.4 ? Math.sin(o.hitAge * 17) * (1 - o.hitAge / 1.4) * 4 : 0;
    const prof = [[-1, 1], [-2, 2], [-3, 2], [-3, 3], [-3, 3], [-4, 3], [-3, 4], [-4, 4], [-4, 3], [-4, 4], [-3, 4], [-4, 4], [-4, 4], [-5, 4], [-4, 5], [-5, 5], [-5, 5], [-4, 4], [-5, 5]];
    for (let i = 0; i < prof.length; i++) {
      const y = 8 + i, lean = Math.round(a * (1 - i / prof.length));
      const [l, r] = prof[i];
      for (let x = l; x <= r; x++) {
        const c = x <= l + 1 ? U.fog : x >= r - 1 ? U.char : ((x * 7 + i * 5) % 11 === 0 ? U.slate : U.ash);
        p(AX + x + lean, y, c);
      }
    }
    const lean = (i) => Math.round(a * (1 - i / prof.length));
    const glow = o.state === 'awake' ? (pulseOf(o.beat) > 0.3 ? U.snow : o.acc) : o.state === 'primed' ? o.acc : U.char;
    for (const [x, i] of [[-1, 5], [0, 4], [1, 5], [1, 6], [0, 7], [-1, 7], [0, 10], [0, 11], [0, 12], [-1, 13], [1, 13]]) p(AX + x + lean(i), 8 + i, glow);
    if (o.moss) for (const [x, i] of [[-4, 14], [-3, 15], [-4, 16], [-2, 17], [3, 17], [-3, 17], [-5, 18]]) p(AX + x + lean(i), 8 + i, U.woodDark);
    if (o.snow) for (const [x, i] of [[-1, 0], [0, 0], [1, 0], [-2, 1], [-1, 1], [-3, 2]]) p(AX + x + lean(i), 8 + i, U.snow);
    span(27, AX - 7, AX + 7, U.slate); p(AX - 8, 27, U.ash); p(AX + 8, 27, U.ash);
  },
  // a cliff of columns, fissured
  crag(o) {
    const top = [16, 11, 9, 13, 8, 10, 15, 12, 17];
    for (let c = 0; c < 9; c++) {
      const x0 = AX - 10 + c * 2.3;
      for (let x = Math.round(x0); x < Math.round(x0 + 2.3); x++) {
        const t0 = top[c] + (x === Math.round(x0) ? 0 : 1);
        for (let y = t0; y <= 27; y++) p(x, y, y === t0 ? (o.snow ? U.snow : U.fog) : y === t0 + 1 && o.snow ? U.frost : x === Math.round(x0) ? U.ash : c % 3 === 0 ? U.char : U.slate);
      }
      for (let y = top[c] + 3; y <= 27; y++) if ((y * 3 + c * 5) % 13 < 9) p(Math.round(x0 + 2), y, U.ink);
    }
    for (const [x, y] of [[-9, 27], [-8, 26], [6, 27], [8, 27], [9, 26]]) p(AX + x, y, U.rock);
    const fl = o.state === 'awake' ? pulseOf(o.beat) : 0;
    const hit = o.hitAge >= 0 && o.hitAge < 0.7;
    if (o.state !== 'idle' || hit) {
      const c = hit ? (Math.floor(o.t * 12) & 1 ? U.snow : o.acc) : fl > 0.3 ? U.flame : o.acc;
      let x = AX - 1;
      for (let y = 10; y <= 26; y++) { x += [0, 1, 0, -1, -1, 0, 1, 1][(y + (o.variant || 0)) % 8]; p(x, y, c); if (hit && y % 4 === 0) { p(x - 2, y, c); p(x + 2, y + 1, c); } }
    }
  },
  // the summit riser: a beacon mast on a little crown of stones
  summit(o) {
    for (let y = 21; y <= 27; y++) { const hw = 2 + (y - 21) * 1.4; span(y, AX - hw, AX, y === 21 ? U.snow : U.ash); span(y, AX + 1, AX + hw, o.snow && y < 24 ? U.frost : U.slate); }
    rock(AX - 6, 26, 2, 1, GREY); rock(AX + 7, 26, 2, 1, DARK);
    box(AX, 7, 1, 15, U.ink); box(AX - 1, 9, 1, 13, U.fog);
    const c = o.state === 'idle' ? U.rust : o.state === 'primed' ? U.lamp : o.acc;
    const wav = Math.floor(o.t * (o.state === 'idle' ? 2 : 7)) & 1;
    for (let i = 0; i < 8; i++) { const h = 6 - Math.ceil(i * 0.65); for (let j = 0; j < h; j++) p(AX + 1 + i, 8 + j + (i >> 1) * 0.6 + ((i >> 1) & 1 ? wav : 0), j === 0 ? U.flame === c ? U.snow : c : c); }
    box(AX - 2, 5, 3, 3, o.state === 'idle' ? U.ash : (pulseOf(o.beat) > 0.4 ? U.snow : U.flame));
  },
};
function line3(x0, y0, x1, y1, c) {
  const n = Math.max(1, Math.abs(y1 - y0), Math.abs(x1 - x0));
  for (let i = 0; i <= n; i++) p(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c);
}

const NB = [-1, 1, -W, W];
/** build the object tile (with ink outline); returns the shared scratch tile */
export function renderPoiTile(type, o) {
  T.fill(0);
  o.acc = U[o.accent] || U.magenta;
  (ART[type] || ART.cairn)(o);
  const edge = [];
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (T[i]) continue;
    for (const d of NB) if (T[i + d] && T[i + d] !== MARK) { edge.push(i); break; }
  }
  for (const i of edge) T[i] = MARK;
  for (const i of edge) T[i] = U.ink;
  return T;
}
const MARK = 1;

export function drawPoiObject(fb, type, x, y, o) {
  renderPoiTile(type, o);
  const ox = x - AX, oy = y + 5 - AY;
  if (ox > SW || oy > SH || ox + W < 0 || oy + H < 0) return;
  // hard shadow to the south-east
  for (let j = 16; j < H - 1; j++) for (let i = 1; i < W - 3; i++) if (T[j * W + i] && !T[(j + 1) * W + i + 2]) { dput(fb, ox + i + 2, oy + j + 1, U.night, 0.5); }
  if (o.halo) for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) {
    const k = j * W + i;
    if (!T[k] && (T[k - 1] || T[k + 1] || T[k - W] || T[k + W])) put(fb, ox + i, oy + j, o.halo);
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const c = T[j * W + i]; if (c) put(fb, ox + i, oy + j, c); }
  effects(fb, type, x, y, o);
}

/** the parts that live outside the silhouette: rings, beams, pings */
function effects(fb, type, x, y, o) {
  const acc = o.acc, foot = y + 5, ph = ((o.beat % 1) + 1) % 1;
  const awake = o.state === 'awake';
  if (type === 'lochan') {
    if (awake) for (let k = 0; k < 2; k++) { const a = ((o.beat * 0.5 + k * 0.5) % 1 + 1) % 1; ring(fb, x, foot - 3, 10 + a * 14, 5 + a * 7, k ? acc : U.snow, 1 - a * 0.8); }
    else if (o.state === 'primed') ring(fb, x, foot - 3, 13, 7, U.waterInk, 0.6);
  } else if (type === 'trig') {
    if (awake) { const a = o.beat * Math.PI / 2; for (let i = 0; i < 3; i++) { const q = a + i * 2.09; const nx = Math.round(x + Math.cos(q) * 12), ny = Math.round(foot - 17 + Math.sin(q) * 5); put(fb, nx, ny, acc); put(fb, nx + 1, ny, acc); put(fb, nx, ny + 1, U.ink); put(fb, nx + 1, ny + 1, U.ink); put(fb, nx + 1, ny - 1, acc); put(fb, nx + 1, ny - 2, acc); } }
  } else if (type === 'stone') {
    if (o.hitAge >= 0 && o.hitAge < 1.4) for (let k = 0; k < 3; k++) { const a = o.hitAge * 1.6 - k * 0.22; if (a > 0 && a < 1) { ring(fb, x, foot - 9, 7 + a * 26, 9 + a * 20, k === 0 ? U.snow : acc, 1 - a); } }
    else if (awake) ring(fb, x, foot - 1, 11 + (1 - ph) * 1, 4, acc, 0.35 + pulseOf(o.beat) * 0.65);
  } else if (type === 'summit') {
    const k = o.state === 'primed' ? 1 : awake ? 0.7 : 0;
    if (k) for (let i = 0; i < 9; i++) {
      const a = ((o.t * (o.state === 'primed' ? 1.2 + (o.progress || 0) * 2 : 0.7) + i / 9) % 1);
      const hw = Math.round(3 + 9 * (1 - a)), yy = Math.round(foot - 6 - a * 34);
      for (let d = -hw; d <= hw; d += (hw > 5 ? 2 : 1)) if (Math.abs(d) > 2) dput(fb, x + d, yy + (Math.abs(d) >> 2), a > 0.6 ? acc : U.flame, (1 - a) * k);
    }
  } else if (type === 'bothy') {
    if (awake || (o.progress || 0) > 0.05) { const k = awake ? 1 : o.progress; for (let j = 0; j < 7; j++) for (let i = -2 - j; i <= 2 + j; i++) dput(fb, x + i, foot + j, j < 3 ? U.flame : U.lamp, (1 - j / 7) * 0.7 * k); }
  } else if (type === 'cairn') {
    if (awake) ring(fb, x, foot - 1, 12, 4, acc, pulseOf(o.beat));
  } else if (type === 'crag') {
    if (awake && ph < 0.2) for (let i = 0; i < 4; i++) { const bx = x - 12 + ((i * 11 + Math.floor(o.beat) * 7) % 24), by = foot - 20 + ((i * 7 + Math.floor(o.beat) * 5) % 16); for (let d = 0; d < 4; d++) put(fb, bx + d, by, i & 1 ? acc : U.ice); }
  } else if (type === 'waterfall' && awake) {
    ring(fb, x, foot, 11 + ph * 6, 3 + ph * 2, U.snow, 1 - ph);
  }
  // an orbit / knock gauge: eight segments round the object, filled by progress
  if (o.gauge) {
    const n = 8, done = Math.round((o.progress || 0) * n);
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 - Math.PI / 2;
      for (let s = 1; s < 5; s++) {
        const a = a0 + (s / 6) * (Math.PI * 2 / n);
        const gx = Math.round(x + Math.cos(a) * 18), gy = Math.round(foot - 6 + Math.sin(a) * 15);
        if (i < done) { put(fb, gx, gy, acc); put(fb, gx, gy + 1, U.ink); }
        else if (s === 2 || s === 3) put(fb, gx, gy, o.night ? U.paleblue : U.slate);
      }
    }
  }
  void line;
}
