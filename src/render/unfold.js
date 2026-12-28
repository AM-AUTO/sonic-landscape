/**
 * screen 'unfold': the next sheet is being printed, so the folded map opens panel by panel as the work lands.
 * Needs no World: ui.unfold = { p: 0..1, levelId }. The sheet is drawn once per level into its own buffer;
 * each frame only blits panels and the one flap that is turning.
 */
import { finish } from './field.js';
import { PAL, PAL_U32 as U } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH } from '../world/codes.js';
import { drawText, measureText } from './font.js';
import { palettesFor, ROLE } from './sheet.js';
import { albumPos, numeralOf } from './album.js';
import { fieldOf } from './title/kit.js';
import { LEVELS } from '../world/levels/index.js';

const PW = 80, PH = 80, COLS = 4, ROWS = 2, W = PW * COLS, H = PH * ROWS;
const FOLDS = COLS;                                         // three flaps to the right, then the whole strip folds down
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => v * v * (3 - 2 * v);
const hex = (u) => '#' + [0, 8, 16].map((b) => ((u >>> b) & 255).toString(16).padStart(2, '0')).join('');

export function createUnfold({ ctx, fb, fbImg }) {
  let made = null;                  // { id, T, face, cover, level }
  let shown = 0, lastT = null, lastId = null;

  function canvas(w, h) {
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingEnabled = false;
    return [c, g];
  }
  const pixels = (g, w, h) => new Uint32Array(g.getImageData(0, 0, w, h).data.buffer);

  /** the printed face: the glen's ground, relief tint and contours, 1 km grid, title cartouche */
  function printFace(level, field) {
    const day = palettesFor(level.id).day;
    const base = day[ROLE.BASE], shade = day[ROLE.SHADE], line = day[ROLE.LINE], idx = day[ROLE.IDX];
    const [, g] = canvas(W, H);
    const img = g.createImageData(W, H), u = new Uint32Array(img.data.buffer);
    const S = field.size - 1;
    const hs = new Float32Array(W * H);
    let lo = Infinity, hi = -Infinity;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = field.h((x / W) * S, ((y + (W - H) / 2) / W) * S);
      hs[y * W + x] = v; if (v < lo) lo = v; if (v > hi) hi = v;
    }
    const n = 8 / Math.max(1e-6, hi - lo);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const k = y * W + x, b = Math.floor((hs[k] - lo) * n);
      const r = x + 1 < W ? Math.floor((hs[k + 1] - lo) * n) : b, d = y + 1 < H ? Math.floor((hs[k + W] - lo) * n) : b;
      let col = b > 4 && ((x + y) & 1) === 0 && (b > 5 || (x & 1) === 0) ? shade : base;
      if (r !== b || d !== b) col = Math.max(b, r, d) % 4 === 0 ? idx : line;
      if (x % PW === 40 || y % PH === 40) col = col === base || col === shade ? U.grid : col;
      u[k] = col;
    }
    g.putImageData(img, 0, 0);
    const [e0, n0] = level.gridOrigin || [0, 0];
    const two = (v) => String(((v % 100) + 100) % 100).padStart(2, '0');
    for (let i = 0; i < COLS; i++) drawText(g, two(e0 + i), i * PW + 42, 3, PAL.ink, { font: 'small', halo: hex(base) });
    for (let j = 0; j < ROWS; j++) drawText(g, two(n0 - j), 3, j * PH + 37, PAL.ink, { font: 'small', halo: hex(base) });
    // the cartouche, lower right
    const name = String(level.name).toUpperCase(), gael = String(level.gaelic || '').toUpperCase();
    const font = measureText(name, {}) > 140 ? 'small' : 'main';
    const cw = Math.max(measureText(name, { font }), measureText(gael, { font: 'small' }), 74) + 14, cx = W - cw - 8, cy = H - 44;
    g.fillStyle = PAL.ink; g.fillRect(cx - 1, cy - 1, cw + 2, 38);
    g.fillStyle = PAL.paper; g.fillRect(cx, cy, cw, 36);
    g.fillStyle = PAL[(level.palette && level.palette.accent) || 'magenta'] || PAL.magenta; g.fillRect(cx + 2, cy + 2, cw - 4, 3);
    drawText(g, name, cx + 7, cy + 10, PAL.ink, { font });
    drawText(g, gael, cx + 7, cy + 21, PAL.contourIdx, { font: 'small' });
    drawText(g, 'SHEET ' + (albumPos(level) + 1) + ' OF ' + LEVELS.length + '  ·  ' + (level.gridLetters || ''), cx + 7, cy + 29, PAL.ink, { font: 'small' });
    // neatline
    g.fillStyle = PAL.ink;
    g.fillRect(0, 0, W, 1); g.fillRect(0, H - 1, W, 1); g.fillRect(0, 0, 1, H); g.fillRect(W - 1, 0, 1, H);
    return pixels(g, W, H);
  }

  /** the packet as it sits on the shelf: accent boards, numeral, name */
  function printCover(level, face) {
    const [, g] = canvas(PW, PH);
    const img = g.createImageData(PW, PH), u = new Uint32Array(img.data.buffer);
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) u[y * PW + x] = face[y * W + x + PW];
    g.putImageData(img, 0, 0);
    const acc = PAL[(level.palette && level.palette.accent) || 'magenta'] || PAL.magenta;
    g.fillStyle = PAL.ink; g.fillRect(0, 0, PW, 46);
    g.fillStyle = acc; g.fillRect(2, 2, PW - 4, 42);
    g.fillStyle = PAL.paper; g.fillRect(6, 6, PW - 12, 34);
    drawText(g, numeralOf(level), PW / 2, 11, PAL.ink, { align: 'center', scale: 2 });
    drawText(g, 'CONTOURS', PW / 2, 31, PAL.contourIdx, { align: 'center', font: 'small', spacing: 1 });
    const words = String(level.name).toUpperCase().split(' ');
    words.forEach((w, i) => {
      const font = measureText(w, {}) > PW - 10 ? 'small' : 'main', tw = measureText(w, { font });
      const y = PH - 6 - (words.length - i) * 10;
      g.fillStyle = PAL.paper; g.fillRect((PW - tw) / 2 - 3, y - 2, tw + 6, 11);
      drawText(g, w, PW / 2, y, PAL.ink, { align: 'center', font });
    });
    g.fillStyle = PAL.ink; g.fillRect(0, 0, PW, 1); g.fillRect(0, PH - 1, PW, 1); g.fillRect(0, 0, 1, PH); g.fillRect(PW - 1, 0, 1, PH);
    return pixels(g, PW, PH);
  }

  function prepare(id) {
    const level = LEVELS.find((l) => l.id === id) || LEVELS[0];
    if (made && made.id === level.id) return made;              // the terrain it was printed from stays for this opening
    const field = fieldOf(LEVELS.indexOf(level));
    const face = printFace(level, field);
    made = { id: level.id, level, face, cover: printCover(level, face) };
    return made;
  }

  // ------------------------------------------------------------ blits
  function fill(x, y, w, h, c) {
    const x0 = Math.max(0, x), x1 = Math.min(SW, x + w);
    for (let j = Math.max(0, y); j < Math.min(SH, y + h); j++) fb.fill(c, j * SW + x0, j * SW + Math.max(x0, x1));
  }
  /** copy src rect (sx,sy,sw,sh) into (dx,dy,dw,dh), nearest; `dim` darkens every other pixel */
  function blit(src, stride, sx, sy, sw, sh, dx, dy, dw, dh, dim = 0) {
    if (dw <= 0 || dh <= 0) return;
    for (let j = 0; j < dh; j++) {
      const Y = dy + j;
      if (Y < 0 || Y >= SH) continue;
      const row = (sy + ((j * sh / dh) | 0)) * stride + sx;
      for (let i = 0; i < dw; i++) {
        const X = dx + i;
        if (X < 0 || X >= SW) continue;
        fb[Y * SW + X] = dim && (((X + Y) & 1) === 0) && (dim > 1 || (X & 1) === 0) ? U.slate : src[row + ((i * sw / dw) | 0)];
      }
    }
  }
  /** the unprinted back of the paper */
  function back(x, y, w, h, shade) {
    for (let j = 0; j < h; j++) {
      const Y = y + j;
      if (Y < 0 || Y >= SH) continue;
      for (let i = 0; i < w; i++) {
        const X = x + i;
        if (X < 0 || X >= SW) continue;
        const edge = i === 0 || j === 0 || i === w - 1 || j === h - 1;
        fb[Y * SW + X] = edge ? U.ink : shade > 0.55 && ((X + Y) & 1) === 0 ? U.rock : (Y % 9 === 4 && ((X >> 1) & 3) !== 0 && i > 8 && i < w - 8) ? U.fog : U.paper2;
      }
    }
  }
  const crease = (x, y, h) => { for (let j = 0; j < h; j++) { const Y = y + j; if (Y >= 0 && Y < SH && x >= 1 && x < SW) { if (j & 1) fb[Y * SW + x] = U.rock; fb[Y * SW + x - 1] = j & 1 ? fb[Y * SW + x - 1] : U.snow; } } };
  const creaseH = (x, y, w) => { for (let i = 0; i < w; i++) { const X = x + i; if (X >= 0 && X < SW && y >= 1 && y < SH) { if (i & 1) fb[y * SW + X] = U.rock; else fb[(y - 1) * SW + X] = U.snow; } } };

  function draw(ui, t) {
    const st = ui.unfold || {};
    const id = st.levelId || LEVELS[0].id;
    const m = prepare(id);
    if (lastId !== id || lastT == null || t < lastT || t - lastT > 1) { shown = 0; lastId = id; lastT = t; }
    const dt = Math.min(0.1, t - lastT);
    lastT = t;
    // follow the bake, but never snap: a whole unfold takes at least half a second, and it never runs backwards
    const target = clamp01(st.p || 0);
    shown = Math.max(shown, Math.min(target, shown + dt * Math.max(0.45, (target - shown) * 4), shown + dt * 2));
    const open = shown * FOLDS;                                  // 0..4
    const k = Math.min(COLS - 1, Math.floor(open)), a = smooth(clamp01(open - k));       // horizontal flap k, its angle
    const down = smooth(clamp01(open - (COLS - 1)));             // the last fold: downwards
    const flatW = open >= COLS - 1 ? COLS : 1 + k;               // panels lying flat in the top strip
    const across = open >= COLS - 1 ? W : PW * (1 + k + a);
    const x0 = Math.round((SW - across) / 2), y0 = Math.round((SH - (PH + PH * down)) / 2) - 2;

    // the desk
    for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) fb[y * SW + x] = (x + y * 3) % 11 === 0 && (y & 1) === 0 ? U.char : U.ink;
    // shadow of the whole sheet
    const hNow = Math.round(PH + PH * down), wNow = Math.round(across);
    fill(x0 + 5, y0 + 6, wNow, hNow, U.night);

    const coverOnly = open <= 0.02;
    if (coverOnly) blit(m.cover, PW, 0, 0, PW, PH, x0, y0, PW, PH);
    else {
      for (let c = 0; c < flatW; c++) blit(m.face, W, c * PW, 0, PW, PH, x0 + c * PW, y0, PW, PH);
      if (open < COLS - 1) {                                     // the turning flap, hinged on the right edge of the flat part
        const hinge = x0 + flatW * PW, cos = Math.cos(a * Math.PI), w = Math.round(Math.abs(cos) * PW);
        const lift = Math.round(Math.sin(a * Math.PI) * 6);
        if (cos > 0) {                                           // still folded over: we see its back (first flap: the cover)
          fill(hinge - w + 3, y0 + 4, w, PH, U.night);
          if (flatW === 1) blit(m.cover, PW, 0, 0, PW, PH, hinge - w, y0 - lift, w, PH + lift * 2, a > 0.25 ? 1 : 0);
          else back(hinge - w, y0 - lift, w, PH + lift * 2, a * 2);
        } else blit(m.face, W, flatW * PW, 0, PW, PH, hinge, y0 - lift, w, PH + lift * 2, a < 0.72 ? (a < 0.6 ? 2 : 1) : 0);
      }
      if (open >= COLS - 1) {                                    // the lower half swings down off the middle fold
        const cos = Math.cos(down * Math.PI), h = Math.round(Math.abs(cos) * PH);
        const hinge = y0 + PH, spread = Math.round(Math.sin(down * Math.PI) * 6);
        if (down > 0.001) {
          if (cos > 0) back(x0 - spread, hinge - h, W + spread * 2, h, down * 2);
          else blit(m.face, W, 0, PH, W, PH, x0 - spread, hinge, W + spread * 2, h, down < 0.72 ? (down < 0.6 ? 2 : 1) : 0);
        }
      }
      for (let c = 1; c < flatW; c++) crease(x0 + c * PW, y0 + 1, PH - 2);
      if (down >= 1) { creaseH(x0 + 1, y0 + PH, W - 2); for (let c = 1; c < COLS; c++) crease(x0 + c * PW, y0 + PH + 1, PH - 2); }
    }
    // survey bar: how much of the sheet has been printed, as the map's own black-and-white scale
    const bw = 160, bx = (SW - bw) / 2, by = SH - 9;
    fill(bx - 1, by - 1, bw + 2, 5, U.ash);
    for (let i = 0; i < 10; i++) fill(bx + i * 16, by, 16, 3, i < Math.floor(shown * 10) ? (i & 1 ? U.paper : U[(m.level.palette && m.level.palette.accent) || 'magenta'] || U.magenta) : U.char);
    finish(fb); ctx.putImageData(fbImg, 0, 0);
    // margin lettering
    const name = numeralOf(m.level) + '  ·  ' + String(m.level.name).toUpperCase();
    drawText(ctx, name, SW / 2, 7, PAL.paper, { align: 'center', spacing: 2, font: measureText(name, { spacing: 2 }) > SW - 16 ? 'small' : 'main' });
    if (m.level.subtitle) drawText(ctx, String(m.level.subtitle).replace(/^[IVX]+\.\s*/, '').toUpperCase(), SW / 2, 18, PAL.rock, { align: 'center', font: 'small', spacing: 2 });
  }

  return { draw, get shown() { return shown; } };
}
