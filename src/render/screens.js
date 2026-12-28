/**
 * Full-screen scenes: title, select (track list), pause, map, notes, complete.
 * Each takes an env { R, ctx, state, ui, t, since, SW, SH } from the renderer.
 */
import { ruleOf } from './glens.js';
import { LEVELS } from '../world/levels/index.js';
import { albumPos } from './album.js';
import { PAL, PAL_U32 as U } from './palette.js';
import { terrainOf, hAt } from './titleart.js';
import { drawText, measureText, wrapText } from './font.js';
import { rect, frame, hline, vline, pline, panel, px, ditherRect, clamp, ruler, pcircle } from './draw.js';
import { typeLabel, typeShort, glyphFor } from './glyphs.js';
import { iconSprite, gateSprite, padlockSprite, symbolSprite, blit, artCanvas, MAP_SYMBOLS, tickSprite } from './sprites.js';
import { ARTEFACT_NAMES, POI_TYPES, CELL_PX } from '../world/codes.js';
import { gridRef, bearingDeg } from './hud.js';
import { gatePlacement } from './mapbake.js';
import { RULE_LINE } from './hud.js';
import { ROMAN, TITLE, SELECT, PAUSE, NOTES, COMPLETE, MAP, fmt } from '../text.js';
import { TITLE_SCENE, THUMB, drawPanel, TITLE_VARIANTS, TITLE_DEFAULT, TITLE_LAYOUT } from './panels.js';

/** Geometry the tests measure text against (kept in step with the draw code below). */
export const LAYOUT = Object.freeze({
  sw: 384,
  select: Object.freeze({ x0: 8, lw: 222, nameX: 40, panelX: 242, panelW: 134 }),
  map: Object.freeze({ rx: 234, rw: 144, ix0: 240, iw: 132, labelX: 16, nameX: 80 }),
  pause: Object.freeze({ w: 150, itemX: 26 }),
  complete: Object.freeze({ w: 262 }),
  // field notes: one note per page, set whole in a centred column between the header and footer rules
  notes: Object.freeze({ colX: 42, colW: 300, lineH: 12, top: 24, bottom: 194, maxLines: 8, headY: 8, footY: 204 }),
});

const CHECK = [[0, 2], [1, 3], [2, 2], [3, 1], [4, 0]];
function check(ctx, x, y, color) { ctx.fillStyle = color; for (const [a, b] of CHECK) ctx.fillRect(x + a, y + b, 1, 1); }

function ticksBorder(ctx, SW, SH) {
  frame(ctx, 1, 1, SW - 2, SH - 2, PAL.ink);
  frame(ctx, 4, 4, SW - 8, SH - 8, PAL.grid);
}


// ------------------------------------------------------------------ track accents
/** The palette name of a track's signature hue (magenta when none). */
function accentNameOf(lv) { const a = lv && lv.palette && lv.palette.accent; return a && PAL[a] ? a : 'magenta'; }
function accentOfLevel(lv) { return PAL[accentNameOf(lv)]; }
/** ink or snow text, whichever reads on a fill of this colour */
function onFill(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.5 ? PAL.ink : PAL.snow;
}

function blink(t, rate = 1.6, duty = 0.62) { return ((t * rate) % 1) < duty; }

function levelList(ui) {
  // the tracklist is built from the level files; main.js always supplies ui.levels (= LEVELS)
  return (ui.levels || []).map((l, i) => ({
    id: l.id, name: l.name, gaelic: l.gaelic, gridLetters: l.gridLetters, accent: accentNameOf(l),
    subtitle: l.subtitle || (ROMAN[i] + '.'), chain: (l.gate && l.gate.chain) || l.chain || [], rule: l.rule || null,
  }));
}

// ================================================================== title
// The start screen is one full-bleed painting (panels.js 'title'; five greyscale + ember variants, src/render/title/*.js: castlerigg,
// shelter, mentol, dolmen, menhir; ui.titleVariant picks one); only the small lines of text are drawn over it, where TITLE_LAYOUT says.
const TITLE_SPECS = Object.freeze(Object.fromEntries(TITLE_VARIANTS.map((v) => [v, Object.freeze({ kind: 'title', levelIndex: albumPos('rannoch'), variant: v, warm: true })])));
const TITLE_SPEC = TITLE_SPECS[TITLE_DEFAULT];
function title(env) {
  const { ctx, t, SW, SH, ui } = env;
  const v = TITLE_SPECS[ui.titleVariant] ? ui.titleVariant : TITLE_DEFAULT;
  const L = TITLE_LAYOUT[v], K = L.colors, show = (name) => !L.hide.includes(name);
  drawPanel(ctx, TITLE_SPECS[v] || TITLE_SPEC, 0, 0, TITLE_SCENE.w, TITLE_SCENE.h, t);
  const halo = { halo: PAL[K.halo] };
  if (show('prompt') && blink(t, 1.2, 0.65)) {
    const prompt = ui.touchVisible ? TITLE.promptTouch : TITLE.prompt;
    drawText(ctx, prompt, L.prompt.x, L.prompt.y, PAL[K.prompt], { spacing: 1, align: 'center', halo: PAL[K.promptHalo] });
    const w = measureText(prompt, { spacing: 1 });
    drawText(ctx, '→', L.prompt.x - w / 2 - 12 + (Math.floor(t * 3) & 1), L.prompt.y, PAL[K.arrow], { halo: PAL[K.promptHalo] });
    drawText(ctx, '←', L.prompt.x + w / 2 + 6 - (Math.floor(t * 3) & 1), L.prompt.y, PAL[K.arrow], { halo: PAL[K.promptHalo] });
  }
  if (show('controls')) drawText(ctx, ui.touchVisible ? TITLE.controlsTouch : TITLE.controlsKeys, SW / 2, L.controls, PAL[K.controls], { font: 'small', align: 'center', halo: PAL[K.halo] });
}

// ================================================================== select
/** Tracklist thumbnail: the track's own night skyline (a ridge panel, cached in panels.js). */

function isUnlocked(ui, levels, i) {
  const l = levels[i];
  if (ui.unlocked) {
    if (typeof ui.unlocked === 'number') return i < ui.unlocked;
    if (Array.isArray(ui.unlocked)) return ui.unlocked.includes(l.id) || ui.unlocked.includes(i) || (typeof ui.unlocked[i] === 'boolean' && ui.unlocked[i]);
  }
  if (ui.progress && Array.isArray(ui.progress.unlocked)) return ui.progress.unlocked.includes(l.id);
  return i === 0;
}
function isCompleted(ui, levels, i) {
  const l = levels[i];
  const c = ui.completed || (ui.progress && ui.progress.completed);
  return Array.isArray(c) && (c.includes(l.id) || c.includes(i));
}

/** the glen from above, with the signal line climbing through its real heights from the lowest ground to the summit */
let sliceCv = null, sliceImg = null;
function slice(ctx, i, x0, y0, w, h, t, open) {
  if (!sliceCv || sliceCv.width !== w || sliceCv.height !== h) { sliceCv = document.createElement('canvas'); sliceCv.width = w; sliceCv.height = h; sliceImg = null; }
  const c2 = sliceCv.getContext('2d'); if (!sliceImg) sliceImg = c2.createImageData(w, h);
  const T = terrainOf(i), k = T.size / Math.max(w, h), d = new Uint32Array(sliceImg.data.buffer), at = open ? ((t / 9) % 1) * 1.04 : 0.45, row = new Float32Array(w + 1), prev = new Float32Array(w + 1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x <= w; x++) row[x] = hAt(T, x * k, y * k);
    for (let x = 0; x < w; x++) {
      const v = row[x], u = y ? prev[x] : v, edge = (v > at) !== (row[x + 1] > at) || (v > at) !== (u > at), step = Math.floor(v * 9) !== Math.floor(row[x + 1] * 9) || Math.floor(v * 9) !== Math.floor(u * 9);
      d[y * w + x] = edge ? (open ? U.ember : U.slate) : step ? (v > at ? U.ash : U.char) : v > at && ((x + y) & 1) === 0 ? U.char : U.ink;
    }
    prev.set(row);
  }
  c2.putImageData(sliceImg, 0, 0); ctx.drawImage(sliceCv, x0, y0);
}

function select(env) {
  const { ctx, ui, t, SW, SH } = env;
  const levels = levelList(ui);
  const sel = clamp(ui.selected | 0, 0, levels.length - 1);
  const accName = 'magenta';
  const accent = PAL[accName], onAcc = onFill(accent);
  rect(ctx, 0, 0, SW, SH, PAL.paper);
  // parchment header: a scroll bar with the accent line under it
  rect(ctx, 0, 0, SW, 16, PAL.paper2);
  hline(ctx, 0, 16, SW, accent);
  hline(ctx, 0, 17, SW, PAL.ink);
  drawText(ctx, SELECT.header, 8, 4, PAL.ink, { spacing: 1 });
  drawText(ctx, SELECT.headerRight, SW - 8, 6, PAL.contourIdx, { font: 'small', spacing: 1, align: 'right' });
  ruler(ctx, 0, 16, SW, 8, PAL.grid, 3, 2, 4);

  // the list sits on a parchment sheet
  const x0 = LAYOUT.select.x0, y0 = 22, rh = 22, lw = LAYOUT.select.lw;
  rect(ctx, x0 - 1, 19, lw + 2, SH - 19 - 15, PAL.paper);
  frame(ctx, x0 - 1, 19, lw + 2, SH - 19 - 15, PAL.contourIdx);
  levels.forEach((lv, i) => {
    const y = y0 + i * rh;
    const unlocked = isUnlocked(ui, levels, i), done = isCompleted(ui, levels, i), on = i === sel;
    const acc = PAL[lv.accent || 'magenta'];
    if (on) {
      rect(ctx, x0, y, lw, rh - 2, PAL.paper2);
      rect(ctx, x0, y, 3, rh - 2, acc);
      frame(ctx, x0, y, lw, rh - 2, PAL.ink);
    } else {
      ctx.fillStyle = PAL.grid;
      for (let x = x0; x < x0 + lw; x += 2) ctx.fillRect(x, y + rh - 2, 1, 1);
    }
    const col = unlocked ? PAL.ink : PAL.rock;
    // roman numeral plate in the track's own hue
    const nx = x0 + 7, ny = y + 3;
    rect(ctx, nx, ny, 26, 15, unlocked ? (on ? acc : PAL.paper) : PAL.paper2);
    frame(ctx, nx, ny, 26, 15, unlocked ? acc : PAL.rock);
    drawText(ctx, ROMAN[i] || String(i + 1), nx + 13, ny + 4, unlocked ? (on ? onFill(acc) : PAL.ink) : PAL.rock, { align: 'center' });
    // name + gaelic
    drawText(ctx, String(lv.name).toUpperCase(), x0 + 40, y + 3, col, { spacing: 1 });
    drawText(ctx, lv.gaelic || '', x0 + 40, y + 13, unlocked ? PAL.contourIdx : PAL.rock, { font: 'small', italic: true });
    // right: grid letters box + lock / check
    const gx = x0 + lw - 26;
    rect(ctx, gx, y + 3, 18, 13, unlocked ? PAL.paper : PAL.paper2);
    frame(ctx, gx, y + 3, 18, 13, unlocked ? PAL.grid : PAL.rock);
    drawText(ctx, lv.gridLetters || '', gx + 9, y + 7, unlocked ? PAL.waterInk : PAL.rock, { align: 'center' });
    if (!unlocked) blit(ctx, padlockSprite(PAL.rock), gx - 12, y + 6);
    else if (done) check(ctx, gx - 11, y + 7, PAL.ink);
    if (done && ui.progress && ui.progress.routes && ui.progress.routes[lv.id]) {   // a little groove under a pressed side
      ctx.fillStyle = acc;
      for (let k = 0; k < 22; k++) ctx.fillRect(x0 + lw - 62 + k, y + 16 + Math.round(Math.sin(k * 0.7 + i * 2) * 1.4), 1, 1);
    }
  });

  // right: a black film frame, the track's night skyline between two rows of sprocket holes, then its details
  const rx = LAYOUT.select.panelX, rw = SW - rx - 8;
  const lv = levels[sel];
  const unlocked = isUnlocked(ui, levels, sel);
  rect(ctx, rx, 19, rw, SH - 19 - 15, PAL.paper);
  frame(ctx, rx, 19, rw, SH - 19 - 15, accent);
  frame(ctx, rx + 2, 21, rw - 4, SH - 19 - 15 - 4, PAL.night);
  const tx = rx + Math.round((rw - THUMB.w) / 2), ty = 28;
  slice(ctx, sel, tx, ty, THUMB.w, THUMB.h, t, unlocked);
  // a finished side shows its sheet with the groove cut into it
  const routes = ui.progress && ui.progress.routes, def = LEVELS.find((l) => l.id === lv.id);
  if (unlocked && routes && routes[lv.id] && def && env.R.records) {
    env.R.records.sleeve(def, routes[lv.id], tx + Math.round((THUMB.w - THUMB.h) / 2), ty, THUMB.h, [tx, ty, THUMB.w, THUMB.h]);
  }
  frame(ctx, tx - 1, ty - 1, THUMB.w + 2, THUMB.h + 2, unlocked ? accent : PAL.rock);
  rect(ctx, tx, ty, 14, 9, PAL.ink);
  drawText(ctx, lv.gridLetters || '', tx + 2, ty + 2, unlocked ? accent : PAL.rock, { font: 'small', spacing: 1 });
  if (!unlocked) {
    rect(ctx, tx + THUMB.w / 2 - 18, ty + THUMB.h / 2 - 14, 36, 28, PAL.ink);
    frame(ctx, tx + THUMB.w / 2 - 18, ty + THUMB.h / 2 - 14, 36, 28, PAL.rock);
    ctx.drawImage(padlockSprite(PAL.rock), tx + THUMB.w / 2 - 3, ty + THUMB.h / 2 - 8);
    drawText(ctx, SELECT.locked, tx + THUMB.w / 2, ty + THUMB.h / 2 + 3, PAL.rock, { font: 'small', align: 'center' });
  }
  const cx = rx + rw / 2;
  const subT = String(lv.subtitle || '').toUpperCase();
  const subFont = measureText(subT, {}) <= rw - 8 ? 'main' : 'small';
  drawText(ctx, subT, cx, subFont === 'main' ? 118 : 120, unlocked ? accent : PAL.rock, { align: 'center', font: subFont, spacing: subFont === 'small' ? 1 : 0 });
  drawText(ctx, String(lv.name).toUpperCase(), cx, 130, unlocked ? PAL.snow : PAL.rock, { align: 'center', font: 'small', spacing: 1 });
  hline(ctx, rx + 10, 141, rw - 20, PAL.dusk);
  // gate chain: the OS symbols on little paper tiles
  // the blank sheet has no key: its errand is to be printed
  drawText(ctx, lv.rule === 'blank' ? 'PRINT THE SHEET: 45%' : SELECT.chainHeading, rx + 10, 146, PAL.rock, { font: 'small', spacing: 1 });
  const chain = lv.rule === 'blank' ? [] : lv.chain || [];
  let ix = rx + 10;
  chain.forEach((type) => {
    rect(ctx, ix - 1, 154, 10, 10, unlocked ? PAL.paper : PAL.paper2);
    frame(ctx, ix - 1, 154, 10, 10, unlocked ? accent : PAL.rock);
    ctx.drawImage(iconSprite(type, unlocked), ix, 155);
    ix += 13;
  });
  rect(ctx, ix, 153, 11, 10, PAL.paper2);
  ctx.drawImage(gateSprite(false, unlocked ? null : PAL.rock), ix, 153);
  const doneNow = isCompleted(ui, levels, sel);
  const status = !unlocked ? SELECT.locked : doneNow ? SELECT.statusDone : SELECT.statusOpen;
  drawText(ctx, status, rx + 10, 172, unlocked ? PAL.snow : PAL.rock, { font: 'small', spacing: 1 });
  if (doneNow) check(ctx, rx + 10 + measureText(status, { font: 'small', spacing: 1 }) + 4, 171, accent);
  if (unlocked && blink(t, 1.4, 0.7)) drawText(ctx, SELECT.prompt, cx, 185, accent, { font: 'small', align: 'center', spacing: 1 });

  // footer: parchment bar
  rect(ctx, 0, SH - 14, SW, 14, PAL.paper2);
  hline(ctx, 0, SH - 14, SW, PAL.ink);
  hline(ctx, 0, SH - 15, SW, accent);
  drawText(ctx, SELECT.footer, SW / 2, SH - 9, PAL.contourIdx, { font: 'small', spacing: 1, align: 'center' });
}

// =================================================================== pause
function pause(env) {
  const { ctx, state, ui, t, SW, SH } = env;
  const acc = accentOfLevel(state && ((state.world && state.world.level) || state.level));
  const items = ui.items || PAUSE.items.map((it) => it.label);
  const sel = clamp(ui.selected | 0, 0, items.length - 1);
  const w = LAYOUT.pause.w, h = 34 + items.length * 13 + 14;
  const x = Math.round((SW - w) / 2), y = Math.round((SH - h) / 2);
  panel(ctx, x, y, w, h, { fill: PAL.paper, shadow: null, inner: acc });
  rect(ctx, x + 3, y + 3, w - 6, 20, acc);
  const onAcc = onFill(acc);
  drawText(ctx, PAUSE.heading, x + w / 2 + 1, y + 7 + 1, onAcc === PAL.snow ? PAL.ink : PAL.snow, { align: 'center', scale: 1, spacing: 4 });
  drawText(ctx, PAUSE.heading, x + w / 2, y + 7, onAcc, { align: 'center', spacing: 4 });
  items.forEach((it, i) => {
    const iy = y + 30 + i * 13;
    if (i === sel) {
      rect(ctx, x + 8, iy - 2, w - 16, 11, PAL.paper2);
      rect(ctx, x + 8, iy - 2, 2, 11, acc);
      drawText(ctx, '→', x + 12 + (Math.floor(t * 3) & 1), iy, PAL.ink, {});
    }
    drawText(ctx, it, x + LAYOUT.pause.itemX, iy, i === sel ? PAL.ink : PAL.contourIdx, { spacing: 1 });
  });
  drawText(ctx, PAUSE.footer, x + w / 2, y + h - 11, PAL.contourIdx, { font: 'small', align: 'center', spacing: 1 });
}

// ====================================================================== map
function mapScreen(env) {
  const { R, ctx, state, ui, t, SW, SH } = env;
  rect(ctx, 0, 0, SW, SH, PAL.night);
  ditherRect(ctx, 0, 0, SW, SH, PAL.ink, 0.12);
  const w = (state && state.world) || R.world;
  // sheet
  const sx = 6, sy = 4, sw = 220, sh = 208;
  panel(ctx, sx, sy, sw, sh, { fill: PAL.paper2, shadow: PAL.ink });
  const mx = 22, my = 20, n = 188;
  if (R.bigMap && w) ctx.drawImage(R.bigMap, mx, my);
  else rect(ctx, mx, my, n, n, PAL.paper);
  frame(ctx, mx - 1, my - 1, n + 2, n + 2, PAL.ink);
  if (!w) return;
  const lv = w.level || {};
  const f = n / w.size;
  // edge labels
  const [e0, n0] = lv.gridOrigin || [0, 0];
  const two = (v) => String(((v % 100) + 100) % 100).padStart(2, '0');
  const kmPx = (n / (w.size * (w.cellMeters || 40) / 1000));
  for (let k = 0; k * kmPx < n; k++) {
    const gx = mx + Math.round(k * kmPx);
    if (k > 0 || true) drawText(ctx, two(e0 + k), gx, my - 9, PAL.waterInk, { font: 'small', align: 'center' });
    const gy = my + Math.round(k * kmPx);
    if (k > 0) drawText(ctx, two(n0 - k), mx - 4, gy - 2, PAL.waterInk, { font: 'small', align: 'right' });
  }
  drawText(ctx, lv.gridLetters || '', sx + 3, sy + 3, PAL.ink, { font: 'small', spacing: 1 });
  const know = (state && state.knowledge) || {};
  const rule = ruleOf(state || { world: w });
  const chain = rule === 'blank' ? [] : (state && state.chainProgress) || [];
  const chainTypes = new Set(chain.map((c) => c.type));
  const resIds = new Set(((state && state.resonance) || []).map((r) => r.poiId).filter(Boolean));
  const pois = w.pois || [];

  // the player's route: dotted magenta
  const trail = (state && state.trail) || [];
  if (trail.length) {
    ctx.fillStyle = PAL.magenta;
    let pxp = -1, pyp = -1;
    for (let i = 0; i < trail.length; i++) {
      const X = Math.round(mx + trail[i].x * f), Y = Math.round(my + trail[i].y * f);
      if (X === pxp && Y === pyp) continue;
      pxp = X; pyp = Y;
      if (i % 3 !== 2) ctx.fillRect(X, Y, 1, 1);
    }
  }

  // every POI on the sheet, with what the walker knows about it
  const pulse = Math.floor(t * 2.5) & 1;
  const byEar = rule === 'ear';
  for (const poi of pois) {
    const spr = symbolSprite(poi.type);
    const kn = know[poi.id];
    if (byEar && !(kn && kn.woken)) continue;                             // by ear no sleeper is placed: only what you woke
    const rv0 = state && state.rule === 'blank' && state.reveal;
    if (rv0 && !rv0.data[Math.floor(poi.y / rv0.cell) * rv0.w + Math.floor(poi.x / rv0.cell)]) continue;
    const cxp = mx + poi.x * f, cyp = my + poi.y * f;
    const X = Math.round(cxp - spr.width / 2), Y = Math.round(cyp - spr.height / 2);
    if (chainTypes.has(poi.type)) pcircle(ctx, Math.round(cxp), Math.round(cyp), 6, PAL.magenta);
    if (resIds.has(poi.id)) {
      pcircle(ctx, Math.round(cxp), Math.round(cyp), 7 + pulse, pulse ? PAL.snow : PAL.magenta);
      pcircle(ctx, Math.round(cxp), Math.round(cyp), 8 - pulse, pulse ? PAL.magenta : PAL.snow);
    }
    rect(ctx, X - 1, Y - 1, spr.width + 2, spr.height + 2, PAL.paper);
    ctx.drawImage(spr, X, Y);
    if (!kn) continue;
    const mxp = X + spr.width + 1, myp = Y - 4;
    if (kn.woken) {
      rect(ctx, mxp - 1, myp - 1, 7, 6, PAL.paper);
      ctx.drawImage(tickSprite(PAL.ink), mxp, myp);
    } else if (kn.heard > 0) {
      drawText(ctx, '?', mxp, myp, PAL.magenta, { font: 'small', halo: PAL.paper });
    }
    const gl = [];
    for (const key of kn.learned || []) { const g = glyphFor(key, poi.condition); if (!gl.includes(g)) gl.push(g); }
    if (gl.length) {
      const txt = gl.slice(0, 2).join(' ') + (gl.length > 2 ? '+' : '');
      const tw = measureText(txt, { font: 'small' });
      const right = X + spr.width + 3 + tw < mx + n - 2;
      drawText(ctx, txt, right ? X + spr.width + 3 : X - 3 - tw, Y + (spr.height >> 1) - 1, PAL.contourIdx, { font: 'small', halo: PAL.paper });
    }
  }
  // ...and after a minute with nothing found, a rough ring round somewhere worth listening
  const rc = byEar && state && state.roughCircle;
  if (rc) { pcircle(ctx, Math.round(mx + rc.x * f), Math.round(my + rc.y * f), Math.round(rc.r * f), PAL.magenta); pcircle(ctx, Math.round(mx + rc.x * f), Math.round(my + rc.y * f), Math.round(rc.r * f) + 1 + pulse, PAL.magenta); }
  // the blank sheet is blank here too, but for what has been surveyed
  const rv = state && state.rule === 'blank' && state.reveal;
  if (rv) {
    const k = rv.cell * f;
    for (let j = 0; j < rv.h; j++) for (let i = 0; i < rv.w; i++) if (!rv.data[j * rv.w + i]) rect(ctx, mx + Math.floor(i * k), my + Math.floor(j * k), Math.ceil(k), Math.ceil(k), PAL.snow);
  }
  // gate
  const gp = gatePlacement(w);
  if (gp && !(byEar && !(state && state.gateOpen))) {
    const gs = symbolSprite('gate');
    const mapPx = w.size * CELL_PX;
    const X = Math.round(mx + (gp.x / mapPx) * n - 1), Y = Math.round(my + (gp.y / mapPx) * n - 3);
    const open = state && state.gateOpen;
    rect(ctx, clamp(X, mx, mx + n - 11) - 1, clamp(Y, my, my + n - 10) - 1, 11, 10, PAL.paper);
    ctx.drawImage(open ? gateSprite(true) : gs, clamp(X, mx, mx + n - 11), clamp(Y, my, my + n - 10));
  }
  // player
  if (state && state.player) {
    const p = state.player;
    const X = Math.round(mx + p.x * f), Y = Math.round(my + p.y * f);
    const on = blink(t, 2.2, 0.6);
    // ink-ringed magenta disc, white halo that blinks, plus a heading tick
    pline(ctx, X, Y, X + Math.cos(p.heading || 0) * 8, Y + Math.sin(p.heading || 0) * 8, PAL.ink);
    ctx.fillStyle = on ? PAL.snow : PAL.paper;
    ctx.fillRect(X - 3, Y - 2, 7, 5); ctx.fillRect(X - 2, Y - 3, 5, 7);
    ctx.fillStyle = PAL.ink;
    ctx.fillRect(X - 2, Y - 2, 5, 5);
    ctx.fillStyle = PAL.magenta;
    ctx.fillRect(X - 1, Y - 1, 3, 3);
  }

  // ------------------------------------------------------------ right panel
  const rx = LAYOUT.map.rx, rw = SW - rx - 6, ix0 = rx + 6, iw = rw - 12;
  panel(ctx, rx, 4, rw, 208, { fill: PAL.paper, shadow: PAL.ink });
  drawText(ctx, String(lv.name || '').toUpperCase(), ix0, 8, PAL.ink, { spacing: 1 });
  drawText(ctx, lv.gaelic || '', ix0, 19, PAL.contourIdx, { font: 'small' });
  const subT = String(lv.subtitle || '').toUpperCase();
  const subW = measureText(subT, { font: 'small' });
  const twoLine = measureText(String(lv.gaelic || ''), { font: 'small' }) + subW + 6 > iw;
  if (twoLine) drawText(ctx, subT, ix0, 26, PAL.magenta, { font: 'small' });
  else drawText(ctx, subT, rx + rw - 6, 19, PAL.magenta, { font: 'small', align: 'right' });
  const ho = twoLine ? 7 : 0;
  hline(ctx, rx + 5, 26 + ho, rw - 10, PAL.ink);

  // legend: symbol, type label, what its artefact does
  drawText(ctx, MAP.legend, ix0, 30 + ho, PAL.contourIdx, { font: 'small', spacing: 1 });
  const present = new Set(pois.map((p) => p.type));
  POI_TYPES.forEach((type, i) => {
    const y = 37 + ho + i * 8;
    const spr = symbolSprite(type);
    const here = present.has(type);
    const cxm = ix0 + 5;
    if (here) {
      if (chainTypes.has(type)) pcircle(ctx, cxm, y + 4, 6, PAL.magenta);
      ctx.drawImage(spr, Math.round(cxm - spr.width / 2), Math.round(y + 4 - spr.height / 2));
    } else { ctx.fillStyle = PAL.rock; for (let k = 0; k < 5; k += 2) ctx.fillRect(cxm - 2 + k, y + 4, 1, 1); }
    drawText(ctx, typeLabel(type), ix0 + LAYOUT.map.labelX, y + 1, here ? PAL.ink : PAL.rock, { font: 'small' });
    drawText(ctx, type === 'bothy' ? MAP.bothyRow : ARTEFACT_NAMES[type].toUpperCase(), ix0 + LAYOUT.map.nameX, y + 1, here ? PAL.contourIdx : PAL.rock, { font: 'small' });
  });
  hline(ctx, rx + 5, 102 + ho, rw - 10, PAL.grid);

  // the key: what has to sound together
  let ky = 105 + ho;
  if (rule === 'blank') ky = mapSurvey(ctx, state, ix0, iw, rx + rw - 6, ky);
  else {
  // "KEY · WAUKEN THEGITHER": the first word in magenta, the rest in the legend brown
  const [keyWord, ...keyRest] = MAP.keyHeading.split(' ');
  const keyW = drawText(ctx, keyWord, ix0, ky, PAL.magenta, { font: 'small', spacing: 1 });
  drawText(ctx, keyRest.join(' '), ix0 + keyW + 4, ky, PAL.contourIdx, { font: 'small' });
  ky += 8;
  let kx = ix0;
  chain.forEach((c, i) => {
    const count = c.count != null ? c.count : pois.filter((q) => q.type === c.type).length;
    const label = count > 1 ? fmt(MAP.anyType, { type: typeShort(c.type) }) : typeShort(c.type);
    const cw = 12 + measureText(label, { font: 'small' }) + 1;
    const sep = i < chain.length - 1 ? 7 : 0;
    if (kx > ix0 && kx + cw > ix0 + iw) { kx = ix0; ky += 10; }
    rect(ctx, kx, ky - 1, 10, 10, c.resonating ? PAL.paper : PAL.paper2);
    frame(ctx, kx, ky - 1, 10, 10, c.resonating ? PAL.magenta : PAL.rock);
    ctx.drawImage(iconSprite(c.type, true), kx + 1, ky);
    drawText(ctx, label, kx + 12, ky + 1, c.resonating ? PAL.ink : PAL.contourIdx, { font: 'small' });
    kx += cw;
    if (sep) { drawText(ctx, '+', kx + 1, ky + 1, PAL.magenta, { font: 'small' }); kx += sep; }
  });
  ky += 11;
  if (w.gate) {
    const lit = chain.filter((c) => c.resonating).length;
    ctx.drawImage(gateSprite(!!(state && state.gateOpen)), ix0, ky - 1);   // native 11x10: the ring-cross keeps every pixel
    drawText(ctx, String(w.gate.name || 'Bealach').toUpperCase(), ix0 + 12, ky + 1, PAL.magenta, { font: 'small' });
    const stat = state && state.gateOpen ? MAP.gateOpen : `${lit}/${chain.length}`;
    drawText(ctx, stat, rx + rw - 6, ky + 1, PAL.ink, { font: 'small', align: 'right' });
    ky += 9;
  }

  }
  hline(ctx, rx + 5, ky, rw - 10, PAL.grid);
  if (RULE_LINE[rule]) {                                          // the glen's one rule, said again
    const lines = wrapText(RULE_LINE[rule], iw, { font: 'small' });
    lines.forEach((l, i) => drawText(ctx, l, ix0, ky + 3 + i * 7, PAL.magenta, { font: 'small' }));
    ky += 5 + lines.length * 7;
    hline(ctx, rx + 5, ky, rw - 10, PAL.grid);
  }

  // what has been learned, per place
  const footTop = 177;
  let ly = ky + 3;
  if (ly + 14 < footTop) drawText(ctx, MAP.learned, ix0, ly, PAL.magenta, { font: 'small', spacing: 1 });
  ly += 8;
  const learnedLines = [];
  for (const poi of pois) {
    const kn = know[poi.id];
    if (!kn || !kn.learned || !kn.learned.length) continue;
    const gl = [];
    for (const key of kn.learned) { const g = glyphFor(key, poi.condition); if (!gl.includes(g)) gl.push(g); }
    learnedLines.push({ name: String(poi.name || poi.id), gl: gl.join(' ') });
  }
  const room = Math.max(0, Math.min(4, Math.floor((footTop - 2 - ly) / 7)));
  if (!learnedLines.length) {
    wrapText(MAP.learnedEmpty, iw, { font: 'small' }).slice(0, Math.min(2, Math.floor((footTop - ly) / 7))).forEach((l, i) => drawText(ctx, l, ix0, ly + i * 7, PAL.rock, { font: 'small' }));
  }
  learnedLines.slice(0, room).forEach((L, i) => {
    const gw = measureText(L.gl, { font: 'small' });
    let name = L.name.toUpperCase();
    while (name.length > 3 && measureText(name + ':', { font: 'small' }) + 3 + gw > iw) name = name.slice(0, -1);
    drawText(ctx, name + ':', ix0, ly + i * 7, PAL.ink, { font: 'small' });
    drawText(ctx, L.gl, rx + rw - 6, ly + i * 7, PAL.magenta, { font: 'small', align: 'right' });
  });
  if (learnedLines.length > room && room > 0) drawText(ctx, '+' + (learnedLines.length - room), rx + rw - 6, footTop - 8, PAL.contourIdx, { font: 'small', align: 'right' });

  // footer: route, position, scale
  hline(ctx, rx + 5, footTop - 1, rw - 10, PAL.ink);
  ctx.fillStyle = PAL.magenta;
  for (let k = 0; k < 12; k += 3) ctx.fillRect(ix0 + k, footTop + 5, 2, 1);
  const rl = wrapText(MAP.route, iw - 16, { font: 'small' });
  rl.slice(0, 2).forEach((l, i) => drawText(ctx, l, ix0 + 16, footTop + 2 + i * 7, PAL.ink, { font: 'small' }));
  if (state && state.player) {
    const p = state.player;
    drawText(ctx, fmt(MAP.you, { ref: gridRef(w, p.x, p.y) }), ix0, 194, PAL.waterInk, { font: 'small' });
    drawText(ctx, `${Math.round(p.elevation || 0)}M`, rx + rw - 6, 194, PAL.ink, { font: 'small', align: 'right' });
  }
  // scale bar: 1 km
  const kmw = Math.round(kmPx);
  rect(ctx, ix0, 204, kmw, 2, PAL.ink); rect(ctx, ix0 + (kmw >> 1), 204, kmw >> 1, 2, PAL.paper);
  frame(ctx, ix0, 204, kmw, 2, PAL.ink);
  drawText(ctx, MAP.scaleBar, ix0 + kmw + 4, 202, PAL.ink, { font: 'small' });
  drawText(ctx, MAP.footer, rx + rw - 6, 202, PAL.contourIdx, { font: 'small', align: 'right' });
  // north arrow
  const nx = sx + sw - 12, ny = sy + 14;
  pline(ctx, nx, ny + 8, nx, ny, PAL.ink); pline(ctx, nx, ny, nx - 2, ny + 3, PAL.ink); pline(ctx, nx, ny, nx + 2, ny + 3, PAL.ink);
  drawText(ctx, 'N', nx, ny - 8, PAL.ink, { font: 'small', align: 'center' });
}

/** The blank sheet's errand on the map: how much is printed, and its three marks. */
function mapSurvey(ctx, state, x, w, right, y) {
  const have = clamp((state && state.survey) || 0, 0, 1), top = 0.45;
  drawText(ctx, 'SURVEYED', x, y, PAL.magenta, { font: 'small', spacing: 1 });
  drawText(ctx, Math.round(have * 100) + '%', right, y, PAL.ink, { font: 'small', align: 'right' });
  const by = y + 9;
  rect(ctx, x, by, w, 5, PAL.paper2);
  rect(ctx, x, by, Math.round(w * Math.min(1, have / top)), 5, PAL.magenta);
  for (const k of [0.15, 0.3, 0.45]) {
    const X = x + Math.round((w - 1) * k / top);
    rect(ctx, X, by - 2, 1, 9, have >= k ? PAL.ink : PAL.rock);
    drawText(ctx, Math.round(k * 100) + '%', Math.min(X, right), by + 9, have >= k ? PAL.ink : PAL.contourIdx, { font: 'small', align: k >= top ? 'right' : 'center' });
  }
  return by + 17;
}

// =================================================================== notes
/** A field note as it is set on the notes page: the whole text wrapped to the column (the tests measure this). */
export function noteLines(text) { return wrapText(String(text), LAYOUT.notes.colW); }

/** Field notes: a plain dark page. Heading and count at the top, one note set whole in the middle, page marks and keys at the foot. */
function notes(env) {
  const { ctx, ui, SW, SH } = env;
  const L = LAYOUT.notes;
  const list = ui.notes || [];
  const page = clamp(ui.scroll | 0, 0, Math.max(0, list.length - 1));
  rect(ctx, 0, 0, SW, SH, PAL.ink);
  drawText(ctx, NOTES.heading, 8, L.headY, PAL.fog, { font: 'small', spacing: 2 });
  drawText(ctx, fmt(NOTES.count, { n: list.length }), SW - 8, L.headY, PAL.rock, { font: 'small', spacing: 1, align: 'right' });
  hline(ctx, 8, L.top - 6, SW - 16, PAL.char);
  hline(ctx, 8, L.bottom + 4, SW - 16, PAL.char);
  // the note, centred as a block in the space between the rules
  const lines = noteLines(list.length ? list[page] : NOTES.empty).slice(0, L.maxLines);
  const blockH = (lines.length - 1) * L.lineH + 7;
  const y0 = Math.round(L.top + (L.bottom - L.top - blockH) / 2);
  const col = list.length ? PAL.snow : PAL.fog;
  lines.forEach((l, i) => drawText(ctx, l, L.colX, y0 + i * L.lineH, col));
  if (list.length > 1) {
    const w = drawText(ctx, fmt(NOTES.page, { n: page + 1, N: list.length }), 8, L.footY, PAL.paleblue, { font: 'small', spacing: 1 });
    if (page > 0) drawText(ctx, '↑', 8 + w + 6, L.footY - 1, PAL.paleblue, {});
    if (page < list.length - 1) drawText(ctx, '↓', 8 + w + 14, L.footY - 1, PAL.paleblue, {});
  }
  drawText(ctx, NOTES.footer, SW - 8, L.footY, PAL.rock, { font: 'small', align: 'right', spacing: 1 });
}

// ================================================================= complete
function motifStave(ctx, cx, y, t, acc = PAL.magenta) {
  // the contour motif [0,2,4,1,3] as five marks on the strip, the sounding one in the signal colour
  const w = 70, x = cx - w / 2;
  [0, 2, 4, 1, 3].forEach((deg, i) => { const on = Math.floor(t * 4) % 5 === i; ctx.fillStyle = on ? acc : PAL.ink; ctx.fillRect(Math.round(x + 4 + i * 14), Math.round(y + 12 - 3 - deg * 2.5), on ? 6 : 3, 3 + deg * 2.5); });
}

function complete(env) {
  const { ctx, state, ui, t, since, SW, SH } = env;
  const lv = (state && state.world && state.world.level) || (state && state.level) || {};
  const idx = albumPos(lv);
  const ease = clamp(since / 0.5, 0, 1);
  const acc = PAL.ember;
  // the glen stays in view: the words stand over it, and the facts are a band along the foot
  const bannerLines = wrapText(COMPLETE.banner, (LAYOUT.complete.w - 24) / 2, { spacing: 2 }).slice(0, 3), foot = SH - Math.round(62 * ease), num = ROMAN[idx] || String(idx + 1);
  bannerLines.forEach((l, i) => { const x = 14 - Math.round((1 - ease) * (60 + i * 50)), y = 40 + i * 20; for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [2, 2]]) drawText(ctx, l, x + a, y + b, PAL.paper, { scale: 2, spacing: 2 }); drawText(ctx, l, x, y, acc, { scale: 2, spacing: 2 }); });
  rect(ctx, 0, foot, SW, SH - foot, PAL.paper); hline(ctx, 0, foot, SW, PAL.ink); rect(ctx, 0, foot, Math.round(SW * ease), 2, acc);
  const gate = state && state.world && state.world.gate, mid = 150, right = SW - 12;
  drawText(ctx, fmt(COMPLETE.line, { numeral: num }), 12, foot + 10, PAL.ink, { spacing: 1 });
  drawText(ctx, String(lv.subtitle || lv.name || '').toUpperCase(), 12, foot + 22, PAL.contourIdx, { font: 'small', spacing: 1 });
  drawText(ctx, gate ? gate.name : 'Bealach', 12, foot + 32, PAL.contourIdx, { italic: true });
  motifStave(ctx, mid + 28, foot + 13, t, acc);
  const nf = ui.fragmentCount != null ? ui.fragmentCount : ((state && state.fragments) || []).length;
  drawText(ctx, fmt(COMPLETE.motifCounter, { n: Math.max(nf, idx + 1) }) + ' ' + COMPLETE.motifDone, mid, foot + 33, PAL.contourIdx, { font: 'small', spacing: 1 });
  const next = ui.next || (ui.levels && ui.levels[idx + 1]);
  if (next) {
    drawText(ctx, COMPLETE.nextHeading, right, foot + 9, PAL.contourIdx, { font: 'small', align: 'right', spacing: 1 });
    drawText(ctx, String(next.name).toUpperCase(), right, foot + 17, PAL.ink, { align: 'right', spacing: 1 });
    drawText(ctx, String(next.subtitle || '').toUpperCase(), right, foot + 29, PAL.contourIdx, { font: 'small', align: 'right', spacing: 1 });
  } else wrapText(COMPLETE.lastTrack, 118, { spacing: 1 }).slice(0, 3).forEach((l, i) => drawText(ctx, l, right, foot + 9 + i * 10, PAL.ink, { align: 'right', spacing: 1 }));
  if (blink(t, 1.3, 0.65)) drawText(ctx, COMPLETE.prompt, SW / 2, foot + 50, PAL.ink, { font: 'small', align: 'center', spacing: 2 });
}

export const Screens = { title, select, pause, map: mapScreen, notes, complete };
