/**
 * screen 'record': the run played back over the whole sheet (see playback.js), and after VIII all eight sheets.
 */
import { PAL, PAL_U32 as U, PAL_RGB, PAL_NAMES } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH } from '../world/codes.js';
import { drawText, measureText } from './font.js';
import { put } from './pix.js';
import { palettesFor, ROLE } from './sheet.js';
import { numeralOf } from './album.js';
import { createPlayback, normaliseRoute, thumbSheet, SIDE } from './playback.js';
import { buildWorld } from '../world/terrain.js';
import { LEVELS } from '../world/levels/index.js';

const NO_ROUTE = Object.freeze({ x: [], y: [], f: [], marks: [], cells: 0 });
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

const LUMA = PAL_NAMES.map((name) => { const [r, g, b] = PAL_RGB[name]; return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; });
/** the darkest-enough palette colour nearest to `rgb`, no brighter than cap */
function dimTo(rgb, cap) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < PAL_NAMES.length; i++) {
    if (LUMA[i] > cap) continue;
    const c = PAL_RGB[PAL_NAMES[i]], d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return U[PAL_NAMES[best]];
}
const rgbOf = (u) => [u & 255, (u >>> 8) & 255, (u >>> 16) & 255];
/** the glen's night print, held down: grounds dim, contours a faint tone over them, so the groove is the brightest line */
export function quietOf(pal) {
  const night = pal.night, q = Uint32Array.from(night);
  const base = rgbOf(night[ROLE.BASE]);
  for (let i = 0; i < q.length; i++) q[i] = dimTo(rgbOf(night[i]), 0.3);
  for (const r of [ROLE.LINE, ROLE.IDX]) {
    const c = rgbOf(night[r]);
    q[r] = dimTo(base.map((v, k) => v + (c[k] - v) * 0.6), 0.45);
  }
  return q;
}

export function createRecordScreen({ R, ctx, fb, fbImg }) {
  const play = createPlayback();
  let single = null;            // { rec, key, route, thumb, pre, pal, f }
  const sheets = new Map();     // levelId -> { thumb, pal, look, world size }
  let album = null;

  let worker = null;
  const asked = new Set();
  function startWorker() {
    if (worker !== null) return worker;
    try {
      worker = new Worker(new URL('./thumbworker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => {
        const { key, thumb, size } = e.data, level = LEVELS.find((l) => l.id === key.split(':')[0]);
        sheets.set(key, { thumb, pal: palettesFor(level.id), size, level });
      };
      worker.onerror = () => { worker = false; asked.clear(); };
    } catch { worker = false; }
    return worker;
  }

  /**
   * A small sheet of a level, printed through its own palette. The loaded level is made here and now (cheap);
   * any other is built in a worker so the screen never stalls, and null comes back until it arrives.
   */
  function sheetOf(level, n) {
    const key = level.id + ':' + n;
    let s = sheets.get(key);
    if (s) return s;
    const here = R.world && R.world.level && R.world.level.id === level.id;
    if (!here && startWorker()) {
      if (!asked.has(key)) { asked.add(key); worker.postMessage({ key, id: level.id, n }); }
      return null;
    }
    const world = here ? R.world : buildWorld(level);
    s = { thumb: thumbSheet(world, n), pal: palettesFor(level.id), size: world.size, level };
    sheets.set(key, s);
    return s;
  }

  const ALBUM_N = 88;

  /**
   * Called as each level is set. Once the last track begins, the other seven album sheets are ordered from the worker
   * so the finale opens with them. Without a worker nothing is done here: building them would stall the game.
   */
  function warm(level) {
    if (!level || level.id !== LEVELS[LEVELS.length - 1].id || !startWorker()) return;
    for (const l of LEVELS) if (l.id !== level.id) sheetOf(l, ALBUM_N);
  }

  /** a sheet not yet printed: folded paper in that glen's colours */
  function folded(level, ox, oy, n) {
    const day = palettesFor(level.id).day, base = day[ROLE.BASE], shade = day[ROLE.SHADE], line = day[ROLE.LINE];
    const half = n >> 1, quarter = n >> 2;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const panel = ((x / quarter) | 0) + ((y / half) | 0);
      let c = panel & 1 ? (((x + y) & 1) === 0 ? shade : base) : base;
      if (x % quarter === 0 || y === half) c = line;                        // the creases
      else if (x % quarter === 1 || y === half + 1) c = U.snow;
      if (x === 0 || y === 0 || x === n - 1 || y === n - 1) c = U.ink;
      put(fb, ox + x, oy + y, c);
    }
    const acc = U[(level.palette && level.palette.accent) || 'magenta'] || U.magenta;
    for (let y = 0; y < 14; y++) for (let x = 0; x < 30; x++) put(fb, ox + half - 15 + x, oy + half - 7 + y, x === 0 || y === 0 || x === 29 || y === 13 ? U.ink : y < 4 ? acc : U.paper);
  }

  function prepareSingle(rec) {
    const route = normaliseRoute(rec);
    if (!route || !R.sheet) return null;
    const thumb = R.thumb || thumbSheet(R.world, SIDE);
    return { rec, key: R.world, n: route.x.length, route, thumb, pre: play.prepare(route, thumb, R.world.size, SIDE), pal: R.pal, f: 0, quiet: quietOf(R.pal) };
  }

  function blackout() {
    fb.fill(U.ink);
  }

  function drawOne(ui, t) {
    const r = ui.record || {};
    const src = r.rec || r.route;
    const count = src && (src.samples || src.points || src.route || src);
    if (!single || single.rec !== src || single.key !== R.world || (count && count.length > single.n * 3)) single = prepareSingle(src);
    blackout();
    const lv = (R.world && R.world.level) || {};
    if (!single) {                                   // nothing recorded: show the sheet itself
      ctx.putImageData(fbImg, 0, 0);
      drawText(ctx, 'THE RECORD', SW / 2, SH / 2 - 4, PAL.paper, { align: 'center', spacing: 2 });
      return;
    }
    const u = clamp01(r.u || 0);
    const f = u >= 1 ? 1 : play.fraction(single.route, r.sample, u);
    single.f = f;
    const done = u >= 0.999 ? 1 : 0;
    const ox = 2, oy = 2;
    const [sx, sy] = play.drawSheet(fb, { thumb: single.thumb, pal: single.pal, quiet: single.quiet, pre: single.pre, route: single.route, f, ox, oy, t, done });
    if (!done) {
      const rot = r.sample && r.sample.rot && r.sample.rot.length >= 9 ? r.sample.rot : [1, 0, 0, 0, Math.cos(u * 90), -Math.sin(u * 90), 0, Math.sin(u * 90), Math.cos(u * 90)];
      play.stone(fb, sx, sy, rot, t);
    }
    // margin
    const mx = SIDE + 8, mw = SW - mx - 6, cx = mx + mw / 2;
    const accent = U[(lv.palette && lv.palette.accent) || 'magenta'] || U.magenta;
    play.disc(fb, Math.round(cx) - 4, 96, f, done ? t * 0.5 : t, accent);
    ctx.putImageData(fbImg, 0, 0);
    const accCss = PAL[(lv.palette && lv.palette.accent) || 'magenta'] || PAL.magenta;
    drawText(ctx, done ? 'PRESSED' : 'THE RECORD', cx, 12, PAL.paper, { align: 'center', spacing: 2 });
    drawText(ctx, 'SIDE ' + numeralOf(lv), cx, 26, accCss, { align: 'center', font: 'small', spacing: 2 });
    const name = String(lv.name || '').toUpperCase();
    drawText(ctx, name, cx, 36, PAL.snow, { align: 'center', font: measureText(name, {}) > mw ? 'small' : 'main' });
    if (lv.subtitle) drawText(ctx, String(lv.subtitle).toUpperCase(), cx, 48, PAL.rock, { align: 'center', font: 'small' });
    const km = (single.route.cells * 50 * f) / 1000;
    const marks = single.route.marks.filter((m) => m.f <= f + 1e-6).length;
    const row = (label, value, y) => {
      drawText(ctx, label, mx + 8, y, PAL.ash, { font: 'small', spacing: 1 });
      drawText(ctx, value, SW - 14, y, PAL.paper, { font: 'small', align: 'right', spacing: 1 });
    };
    row('GROOVE', km.toFixed(1) + ' KM', 140);
    row('MARKS', String(marks), 150);
    const secs = Math.round((r.seconds || 14) * u);
    row('PLAYING', '0:' + String(secs).padStart(2, '0'), 160);
    for (let x = mx + 8; x < SW - 14; x += 2) { ctx.fillStyle = x - mx - 8 <= (mw - 22) * u ? accCss : PAL.slate; ctx.fillRect(x, 170, 1, 2); }
    drawText(ctx, ui.touchVisible ? 'HOP TO GO ON' : 'ENTER TO GO ON', cx, SH - 14, done && Math.floor(t * 2) % 2 ? PAL.paper : PAL.ash, { align: 'center', font: 'small', spacing: 1 });
  }

  function albumList(ui) {
    const r = ui.record || {};
    const given = r.album && typeof r.album === 'object' ? r.album : r.all || (r.rec && r.rec.album) || (r.rec && r.rec.routes);
    const stored = (ui.progress && ui.progress.routes) || (r.progress && r.progress.routes) || null;
    if (Array.isArray(given)) return given.map((g, i) => ({ level: LEVELS.find((l) => l.id === (g.levelId || g.id)) || LEVELS[i], src: g.route || g.rec || g }));
    if (given && typeof given === 'object') return LEVELS.map((level) => ({ level, src: given[level.id] }));
    if (r.album === true && stored) return LEVELS.map((level) => ({ level, src: stored[level.id] }));
    return null;
  }

  /** all eight sheets laid out, played one after another */
  function drawAlbum(ui, list, t) {
    const n = ALBUM_N, u = clamp01((ui.record && ui.record.u) || 0);
    if (!album || album.list !== list.map((e) => e.level.id).join()) album = { list: list.map((e) => e.level.id).join(), items: list.map((e) => ({ level: e.level, route: normaliseRoute(e.src), sheet: null, pre: null })) };
    const pos = u * list.length, now = Math.min(list.length - 1, pos | 0);
    // ask for every sheet at once; take at most one new one per frame, the one about to play first
    for (const it of [album.items[now], ...album.items]) {
      if (it.sheet) continue;
      const sheet = sheetOf(it.level, n);
      if (!sheet) continue;
      it.sheet = sheet;
      if (it.route) it.pre = play.prepare(it.route, sheet.thumb, sheet.size, n);
      break;
    }
    blackout();
    const where = [];
    for (let i = 0; i < album.items.length; i++) {
      const it = album.items[i], ox = 10 + (i % 4) * (n + 4), oy = 14 + ((i / 4) | 0) * (n + 11);
      where.push([ox, oy]);
      const f = u >= 1 || i < now ? 1.2 : i === now ? clamp01(pos - now) : 0;
      if (it.sheet) {
        if (!it.route) { it.route = NO_ROUTE; it.pre = play.prepare(NO_ROUTE, it.sheet.thumb, it.sheet.size, n); }
        const [sx, sy] = play.drawSheet(fb, { thumb: it.sheet.thumb, pal: it.sheet.pal, pre: it.pre, route: it.route, f: it.route === NO_ROUTE ? -0.01 : f, ox, oy, t, done: u >= 1 && it.route !== NO_ROUTE ? 1 : 0, lift: true });
        if (i === now && u < 1 && it.route !== NO_ROUTE) play.stone(fb, sx, sy, [1, 0, 0, 0, Math.cos(t * 9), -Math.sin(t * 9), 0, Math.sin(t * 9), Math.cos(t * 9)], t, 3.6);
      } else {
        folded(it.level, ox, oy, n);
      }
      if (i === now && u < 1) for (let x = -2; x < n + 2; x++) { put(fb, ox + x, oy - 2, U.flame); put(fb, ox + x, oy + n + 1, U.flame); }
    }
    ctx.putImageData(fbImg, 0, 0);
    drawText(ctx, u >= 1 ? 'THE ALBUM IS PRESSED' : 'THE WHOLE RECORD', SW / 2, 3, PAL.paper, { align: 'center', spacing: 2 });
    album.items.forEach((it, i) => {
      const [ox, oy] = where[i];
      drawText(ctx, numeralOf(it.level) + ' ' + String(it.level.name).toUpperCase(), ox + n / 2, oy + n + 3, i === now && u < 1 ? PAL.flame : i <= now || u >= 1 ? PAL.paper : PAL.ash, { align: 'center', font: 'small' });
    });
  }

  /** a finished sheet at n px with its groove, for the select screen; returns false if there is nothing to show */
  function sleeve(level, src, ox, oy, n, back) {
    const route = normaliseRoute(src);
    if (!route) return false;
    const s = sheetOf(level, n);
    if (!s) return false;
    let pre = s.pre;
    if (!pre || s.src !== src) { pre = s.pre = play.prepare(route, s.thumb, s.size, n); s.src = src; s.img = null; }
    if (!s.img) {
      const buf = new Uint32Array(SW * SH);
      play.drawSheet(buf, { thumb: s.thumb, pal: s.pal, pre, route, f: 1, ox: 0, oy: 0, t: 0, done: 0 });
      s.img = document.createElement('canvas'); s.img.width = n; s.img.height = n;
      const g = s.img.getContext('2d'), id = g.createImageData(n, n), u32 = new Uint32Array(id.data.buffer);
      for (let y = 0; y < n; y++) u32.set(buf.subarray(y * SW, y * SW + n), y * n);
      g.putImageData(id, 0, 0);
    }
    if (back) { ctx.fillStyle = PAL.ink; ctx.fillRect(...back); }      // only once there is a sheet to lay on it
    ctx.drawImage(s.img, ox, oy);
    return true;
  }

  return {
    draw(ui, t) {
      const list = albumList(ui);
      if (list) drawAlbum(ui, list, t); else drawOne(ui, t);
    },
    sleeve,
    warm,
  };
}
