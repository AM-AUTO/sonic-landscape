/**
 * Play-view HUD in the OS legend-margin style. Compact: the map is the star.
 */
import { PAL } from './palette.js';
import { drawText, measureText, wrapText } from './font.js';
import { rect, frame, hline, vline, pline, panel, px, clamp, pdisc, pcircle, pcircleDotted } from './draw.js';
import { ruleOf } from './glens.js';
import { iconSprite, iconMono, gateSprite, timeSprite, blit, artCanvas, touchIcon, arrowSprite, octantOf } from './sprites.js';
import { typeShort } from './glyphs.js';
import { CELL_PX, SCREEN_W, SCREEN_H, RESONANCE_SECONDS, phaseBounds } from '../world/codes.js';
import { HUD, fmt } from '../text.js';
import * as TEXT from '../text.js';

export const STRIP_H = 13;
export const MINI = 48;

/** 6-figure grid reference, e.g. "NN 162 563", from a world and a cell position. */
export function gridRef(world, x, y) {
  const lv = world.level || {};
  const [e0, n0] = lv.gridOrigin || [0, 0];
  const cm = (world.cellMeters || 40) / 1000;
  const e = e0 + x * cm, n = n0 - y * cm;
  const d3 = (v) => String(((Math.floor(v * 10) % 1000) + 1000) % 1000).padStart(3, '0');
  return `${lv.gridLetters || ''} ${d3(e)} ${d3(n)}`.trim();
}

export function bearingDeg(heading) {
  return Math.round((((heading * 180) / Math.PI + 90) % 360 + 360) % 360) % 360;
}

export const SPEED_W = 36;
const SPEED_FULL = 18;
/** speed as a needle riding a record groove: the groove wobbles harder the faster the stone rolls */
/** the Cuillin's lie at the stone, or nothing */
const lieOf = (st) => (ruleOf(st) === 'lies' && st.lie) || { angle: 0, dx: 0, dy: 0 };

function speedGroove(ctx, x, y, p, clock) {
  const k = clamp((p.speed || 0) / SPEED_FULL, 0, 1);
  rect(ctx, x, y, SPEED_W, 10, PAL.night);
  const at = 2 + Math.round(k * (SPEED_W - 5));
  for (let i = 2; i < SPEED_W - 2; i++) {
    const amp = i <= at ? 0.4 + k * 2.4 : 0;
    const wy = y + 5 + Math.round(Math.sin(i * (0.7 + k * 0.7) - clock * (6 + k * 22)) * amp);
    px(ctx, x + i, wy, i > at ? PAL.slate : k > 0.66 && i > at - 8 ? PAL.flame : PAL.frost);
  }
  rect(ctx, x + at, y + 1, 1, 8, PAL.magenta);
  px(ctx, x + at - 1, y + 1, PAL.magenta); px(ctx, x + at + 1, y + 1, PAL.magenta);
}

const STRIP_GAP = 6;

/** Which right-hand strip items fit beside the level name. Pure measurement, shared with tests. */
export function stripLayout(st, R) {
  const w = st.world, p = st.player, lv = (w && w.level) || st.level || {};
  const name = String(lv.name || '').toUpperCase();
  const sub = String(lv.subtitle || '').toUpperCase();
  const x = 4 + measureText(name, {}) + 5;
  let rEnd = SCREEN_W - 3;
  if (R && R.touchLeft) rEnd = Math.min(rEnd, R.touchLeft - 4);
  const limit = x + (sub ? measureText(sub, { font: 'small' }) : 0) + 4;
  const brg = String(bearingDeg(p.heading || 0)).padStart(3, '0') + '°';
  const alt = fmt(HUD.altitude, { n: Math.round(p.elevation || 0) });
  const lie = lieOf(st);
  const ref = gridRef(w, p.x + lie.dx, p.y + lie.dy);
  const widths = { ref: measureText(ref, {}), alt: measureText(alt, {}), spd: SPEED_W, time: 9 };
  let avail = rEnd - limit;
  const use = [];
  for (const k of ['ref', 'alt', 'spd', 'time']) {
    const need = widths[k] + (use.length ? STRIP_GAP : 0);
    if (need <= avail) { use.push(k); avail -= need; }
  }
  return { name, sub, x, limit, rEnd, brg, alt, ref, widths, use };
}

export function drawStrip(ctx, st, ui, R) {
  const p = st.player;
  rect(ctx, 0, 0, SCREEN_W, STRIP_H, PAL.paper);
  hline(ctx, 0, STRIP_H - 1, SCREEN_W, PAL.ink);
  // ruler ticks inside the border
  ctx.fillStyle = PAL.grid;
  for (let i = 0; i < SCREEN_W; i += 8) ctx.fillRect(i, STRIP_H - 3 + (i % 32 === 0 ? -1 : 0), 1, 2 + (i % 32 === 0 ? 1 : 0));
  // left: name + subtitle; right cluster kept clear of touch buttons, dropping the least important items if space is short
  const L = stripLayout(st, R);
  drawText(ctx, L.name, 4, 2, PAL.ink, {});
  if (L.sub) drawText(ctx, L.sub, L.x, 4, PAL.contourIdx, { font: 'small' });
  const phase = st.phase || 'day';
  const draws = {
    ref: (X) => drawText(ctx, L.ref, X, 3, PAL.waterInk, {}),
    alt: (X) => drawText(ctx, L.alt, X, 3, PAL.ink, {}),
    spd: (X) => speedGroove(ctx, X, 1, p, (R && R.clock) || 0),
    time: (X) => blit(ctx, timeSprite(phase), X, 2),
  };
  let rx = L.rEnd;
  for (const k of ['time', 'spd', 'alt', 'ref']) {
    if (!L.use.includes(k)) continue;
    rx -= L.widths[k];
    draws[k](rx);
    rx -= STRIP_GAP;
  }
}

function drawMinimap(ctx, st, R) {
  const mini = R.mini;
  if (!mini) return;
  const x = SCREEN_W - MINI - 4, y = Math.max(STRIP_H + 3, R.miniY || 0);
  rect(ctx, x - 1, y - 1, MINI + 2, MINI + 2, PAL.paper);
  frame(ctx, x - 2, y - 2, MINI + 4, MINI + 4, PAL.ink);
  ctx.drawImage(mini, x, y);
  const w = st.world, p = st.player;
  const f = MINI / w.size;
  // what the view takes in: the two edges of it, from the stone
  for (const side of [-0.82, 0.82]) for (let i = 3; i < 17; i++) {
    const a = (R.yaw || 0) + side, vx = Math.round(p.x * f + Math.sin(a) * i), vy = Math.round(p.y * f - Math.cos(a) * i);
    if ((i & 1) && vx >= 0 && vy >= 0 && vx < MINI && vy < MINI) px(ctx, x + vx, y + vy, PAL.snow);
  }
  // discovered pois
  const disc = new Set(st.discovered || []);
  for (const poi of w.pois || []) {
    if (!disc.has(poi.id)) continue;
    rect(ctx, x + Math.round(poi.x * f) - 1, y + Math.round(poi.y * f) - 1, 2, 2, PAL.magenta);
  }
  // gate
  if (w.gate) {
    const gx = clamp(Math.round(w.gate.x * f), 1, MINI - 2), gy = clamp(Math.round(w.gate.y * f), 1, MINI - 2);
    const open = !!st.gateOpen;
    rect(ctx, x + gx - 1, y + gy - 1, 3, 3, open ? PAL.snow : PAL.magenta);
    px(ctx, x + gx, y + gy, PAL.ink);
  }
  // player
  const blink = Math.floor((R.clock || 0) * 3) % 2 === 0;
  const ppx = Math.round(p.x * f), ppy = Math.round(p.y * f);
  rect(ctx, x + ppx - 1, y + ppy - 1, 3, 3, PAL.ink);
  px(ctx, x + ppx, y + ppy, blink ? PAL.snow : PAL.magenta);
}

export const CELL_H = 24;
export const CHAIN_W = 40, GATE_W = 46, CHEV = 5;

/** The floating key box (bottom-left) for a chain of n artefacts: its rectangle and cell x positions. Pure geometry, shared with tests. */
export function keyBoxLayout(n) {
  const w = 6 + n * (CHAIN_W + CHEV) + GATE_W;
  const x = 4, y = SCREEN_H - 3 - CELL_H;
  const cells = [];
  let cx = x + 3;
  for (let i = 0; i < n; i++) { cells.push({ x: cx, w: CHAIN_W }); cx += CHAIN_W + CHEV; }
  return { x, y, w, h: CELL_H, cells, gate: { x: cx, w: GATE_W } };
}

/** km text for a distance in cells (40 m per cell). */
function kmText(dist) {
  if (!(dist > 3)) return HUD.here;
  return fmt(HUD.km, { km: (dist * 0.04).toFixed(1) });
}

function lineTwo(ctx, x, y, oct, dist, color, clock) {
  const near = dist <= 3;
  if (!near) ctx.drawImage(arrowSprite(oct, color), x + 1, y);
  else if (Math.floor(clock * 3) % 2 === 0) { rect(ctx, x + 2, y + 2, 3, 3, color); }
  drawText(ctx, kmText(dist), x + 10, y + 1, PAL.ink, { font: 'small' });
}

function drainBar(ctx, x, y, w, frac, secs, held = false) {
  const f = clamp(frac, 0, 1);
  rect(ctx, x, y, w, 5, PAL.paper2);
  frame(ctx, x, y, w, 5, PAL.rock);
  const bw = Math.max(f > 0 ? 1 : 0, Math.round((w - 2) * f));
  rect(ctx, x + 1, y + 1, bw, 3, f > 0.25 ? PAL.magenta : PAL.contourIdx);
  if (!held) drawText(ctx, fmt(HUD.seconds, { n: Math.max(0, Math.ceil(secs)) }), x + w + 2, y, PAL.ink, { font: 'small' });
}

/** the blank sheet has no errand but to be printed: three marks of how much of the height has been surveyed */
function drawSurvey(ctx, st) {
  const have = clamp(st.survey || 0, 0, 1), x = 4, y = SCREEN_H - 23, w = 112;
  panel(ctx, x, y, w, 20, {});
  drawText(ctx, 'SURVEYED', x + 4, y + 3, PAL.ink, { font: 'small', spacing: 1 });
  drawText(ctx, Math.round(have * 100) + '%', x + w - 4, y + 3, PAL.magenta, { font: 'small', align: 'right' });
  const len = w - 8, x0 = x + 4;
  rect(ctx, x0, y + 12, len, 4, PAL.paper2);
  rect(ctx, x0, y + 12, Math.round(len * Math.min(1, have / 0.45)), 4, PAL.magenta);
  for (const k of [0.15, 0.3, 0.45]) rect(ctx, x0 + Math.round((len - 1) * k / 0.45), y + 10, 1, 8, have >= k ? PAL.ink : PAL.rock);
}

function drawChain(ctx, st, R) {
  const w = st.world;
  const chain = st.chainProgress || [];
  const res = st.resonance || [];
  const p = st.player;
  const clock = R.clock || 0;
  let y = SCREEN_H - 3;
  if (chain.length) {
    const gate = w && w.gate;
    const B = keyBoxLayout(chain.length);
    y = B.y;
    panel(ctx, B.x, B.y, B.w, B.h, {});
    const allLit = chain.every((c) => c.resonating);
    let cx = 7;
    chain.forEach((c, i) => {
      const lit = !!c.resonating;
      // icon box
      rect(ctx, cx, y + 2, 10, 10, lit ? PAL.paper : PAL.paper2);
      frame(ctx, cx, y + 2, 10, 10, lit ? PAL.magenta : PAL.rock);
      ctx.drawImage(iconSprite(c.type, true), cx + 1, y + 3);
      if (lit && Math.floor(clock * 2 + i) % 2 === 0) px(ctx, cx + 9, y + 2, PAL.snow);
      drawText(ctx, typeShort(c.type), cx + 12, y + 4, lit ? PAL.ink : PAL.contourIdx, { font: 'small' });
      // line two
      const ly = y + 14;
      if (lit) {
        let secs = c.remaining;
        const full = st.resonanceSeconds || RESONANCE_SECONDS;
        if (secs == null) { const r = res.find((q) => q.type === c.type); secs = r ? (r.strength == null ? 1 : r.strength) * full : 0; }
        drainBar(ctx, cx + 1, ly + 1, 20, secs / full, secs, !!c.held);
      } else if (c.nearest) {
        const n = c.nearest;
        const brg = (n.bearing != null ? n.bearing : Math.atan2(n.y - p.y, n.x - p.x)) + lieOf(st).angle - (R.yaw || 0);
        const dist = n.dist != null ? n.dist : Math.hypot(n.x - p.x, n.y - p.y);
        lineTwo(ctx, cx, ly, octantOf(brg), dist, PAL.magenta, clock);
      } else {
        hline(ctx, cx + 2, ly + 3, 5, PAL.rock);
      }
      // connector chevron
      const nx = cx + CHAIN_W;
      const next = chain[i + 1];
      ctx.fillStyle = (lit && (next ? next.resonating : st.gateOpen)) ? PAL.magenta : PAL.rock;
      ctx.fillRect(nx, y + 6, 1, 3); ctx.fillRect(nx + 1, y + 7, 1, 1);
      cx += CHAIN_W + CHEV;
    });
    // gate cell
    const open = !!st.gateOpen;
    const gs = gateSprite(open);
    if (open && Math.floor(clock * 3) % 2 === 0) frame(ctx, cx - 1, y + 1, 13, 12, PAL.snow);
    if (!open && allLit) frame(ctx, cx - 1, y + 1, 13, 12, PAL.magenta);
    ctx.drawImage(gs, cx, y + 2);
    drawText(ctx, HUD.gate, cx + 14, y + 4, open ? PAL.magenta : PAL.ink, { font: 'small' });
    const ly = y + 14;
    if (open) drawText(ctx, HUD.gateOpen, cx + 3, ly + 1, PAL.magenta, { font: 'small' });
    else if (gate && p) {
      const dx = gate.x - p.x, dy = gate.y - p.y;
      lineTwo(ctx, cx, ly, octantOf(Math.atan2(dy, dx) - (R.yaw || 0)), Math.hypot(dx, dy), allLit ? PAL.magenta : PAL.waterInk, clock);
    }
  }
  // artefacts sounding that are not part of the key: a slim row above the bar
  const extra = res.filter((r) => !chain.some((c) => c.type === r.type));
  if (extra.length) {
    const rh = 12;
    y -= rh + 1;
    let ix = 7;
    for (const r of extra) {
      const s = clamp(r.strength == null ? 1 : r.strength, 0, 1);
      rect(ctx, ix - 1, y, 10, 12, PAL.paper);
      ctx.drawImage(iconSprite(r.type, true), ix, y + 1);
      rect(ctx, ix, y + 10, 8, 1, PAL.rock);
      rect(ctx, ix, y + 10, Math.max(s > 0 ? 1 : 0, Math.round(8 * s)), 1, s > 0.25 ? PAL.magenta : PAL.contourIdx);
      ix += 14;
    }
  }
}

/** The one plain line each rule glen is taught by: under its title card, and again on the map. */
export const RULE_LINE = Object.freeze({
  blank: 'THE SHEET IS BLANK. ROLLING PRINTS IT.',
  ear: 'NO SIGNS TONIGHT. FOLLOW THE CALLS.',
  lies: 'THE ROCK IS MAGNETIC. THE MAP LIES: TRUST THE SLOPE.',
});

// ---- banner layout (exported so tests/text.test.js can check the real text against the real boxes)
/** Widths and line limits of the three banner kinds. Text that needs more lines than allowed is cut, so tests forbid it. */
export const BANNER_BOX = Object.freeze({
  noteW: 250, noteLines: 4,                 // 'note': one wrapped paragraph
  partialW: 252, poeticLines: 2, plainLines: 3, // 'partial': title, italic poetic hint, plain instruction
  artefactMax: 272,                          // 'artefact': widest allowed box (title + 28 px of furniture); clears the minimap
  artefactSubLines: 2,
});

export function noteLayout(msg) {
  const lines = wrapText(String(msg), BANNER_BOX.noteW, { italic: false });
  return { lines, shown: lines.slice(0, BANNER_BOX.noteLines) };
}

export function partialLayout(title, sub, sub2) {
  const maxW = BANNER_BOX.partialW;
  const poeticAll = sub ? wrapText(String(sub), maxW, { italic: true }) : [];
  const plainAll = sub2 ? wrapText(String(sub2), maxW - 8, {}) : [];
  const poetic = poeticAll.slice(0, BANNER_BOX.poeticLines), plain = plainAll.slice(0, BANNER_BOX.plainLines);
  let lw = measureText(String(title).toUpperCase(), { spacing: 2 });
  for (const l of poetic) lw = Math.max(lw, measureText(l, { italic: true }));
  for (const l of plain) lw = Math.max(lw, measureText(l, {}) + 8);
  const bw = Math.min(maxW + 20, Math.max(150, lw + 20));
  const bh = 15 + poetic.length * 10 + (plain.length ? plain.length * 10 + 5 : 0) + 3;
  return { poetic, plain, poeticAll, plainAll, titleW: measureText(String(title).toUpperCase(), { spacing: 2 }), bw, bh };
}

/** Artefact banner: spaced title (wraps and tightens when long) with an optional small-caps sub-line (wraps to two). */
export function artefactLayout(title, sub) {
  const text = String(title).toUpperCase();
  const subT = sub ? String(sub).toUpperCase() : '';
  const inner = BANNER_BOX.artefactMax - 28;
  let spacing = 3, lines = [text];
  if (measureText(text, { spacing }) > inner) {
    spacing = 1;
    lines = wrapText(text, inner, { spacing });
  }
  const subLinesAll = subT ? wrapText(subT, inner, { font: 'small', spacing: 1 }) : [];
  const subLines = subLinesAll.slice(0, BANNER_BOX.artefactSubLines);
  const titleW = Math.max(...lines.map((l) => measureText(l, { spacing })));
  const subW = subLines.length ? Math.max(...subLines.map((l) => measureText(l, { font: 'small', spacing: 1 }))) : 0;
  const bw = Math.max(titleW, subW) + 28;
  const bh = (subLines.length ? 20 + subLines.length * 7 : 18) + (lines.length - 1) * 10;
  return { text, lines, spacing, titleW, subT, subLines, subLinesAll, subW, bw, bh };
}

function drawMessage(ctx, st, ui, R) {
  const msg = ui && ui.message;
  const rem = ui && ui.messageT;
  if (!msg || !(rem > 0)) return;
  const dur = ui.messageDur || 4;
  const kind = ui.messageKind || 'note';
  const elapsed = Math.max(0, dur - rem);
  const fade = rem < 0.35;
  const col = fade ? PAL.rock : PAL.ink;
  // and they keep to the far side of the sheet from the stone
  const low = R.stoneScreen && R.stoneScreen.y > SCREEN_H * 0.6;
  const foot = (h) => (low ? STRIP_H + 3 : SCREEN_H - h - 3);
  if (kind === 'partial') {
    // STILL SLEEPIN: muted contour-brown banner. Title, poetic hint (italic), plain instruction (main font, wrapped).
    const title = String(msg).toUpperCase();
    const { poetic, plain, bw, bh } = partialLayout(title, ui.messageSub, ui.messageSub2);
    const x = Math.round(SCREEN_W / 2 - bw / 2), y0 = foot(bh);
    const band = fade ? PAL.rock : PAL.contourIdx, edge = fade ? PAL.rock : PAL.contour;
    panel(ctx, x, y0, bw, bh, { fill: PAL.paper2, border: PAL.contourIdx });
    rect(ctx, x + 1, y0 + 1, bw - 2, 12, band);
    drawText(ctx, title, x + 8, y0 + 3, PAL.snow, { spacing: 2 });
    rect(ctx, x + 1, y0 + 13, 3, bh - 14, edge);
    let ty = y0 + 17;
    for (const l of poetic) { drawText(ctx, l, x + 9, ty, fade ? PAL.rock : PAL.contourIdx, { italic: true }); ty += 10; }
    if (plain.length) {
      hline(ctx, x + 9, ty - 1, bw - 18, PAL.contour);
      ty += 3;
      plain.forEach((l, i) => {
        if (i === 0) drawText(ctx, '>', x + 8, ty, PAL.magenta, {});
        drawText(ctx, l, x + 16, ty, col, {});
        ty += 10;
      });
    }
  } else if (kind === 'artefact') {
    const { text, lines, spacing, subLines, bw, bh } = artefactLayout(msg, ui.messageSub);
    let left = Math.min(text.length, Math.floor(elapsed * 40) + 1);   // typewriter reveal across all lines
    // the title card takes the rule with it, and hangs from the top so the first roll is in clear view
    const name = st && st.world && st.world.level && String(st.world.level.name).toUpperCase();
    const title = !!name && text === name;
    const rule = title ? RULE_LINE[ruleOf(st)] : null;
    const rl = rule ? wrapText(rule, BANNER_BOX.artefactMax - 16, {}) : [];
    const w = rl.length ? Math.max(bw, Math.max(...rl.map((l) => measureText(l, {}))) + 16) : bw;
    const h = bh + (rl.length ? rl.length * 10 + 5 : 0);
    const x = Math.round(SCREEN_W / 2 - w / 2);
    let y0 = foot(h);
    if (title) {
      if (elapsed < 0.05 || R.titleAt == null) R.titleAt = 'top';
      const sy = R.stoneScreen ? R.stoneScreen.y : SCREEN_H / 2;
      if (R.titleAt === 'top' && sy < STRIP_H + h + 16) R.titleAt = 'foot';
      y0 = R.titleAt === 'top' ? STRIP_H + 3 : SCREEN_H - h - 3;
    }
    panel(ctx, x, y0, w, h, { fill: PAL.paper, inner: null });
    rect(ctx, x + 1, y0 + 1, w - 2, 2, fade ? PAL.rock : PAL.magenta);
    // end ticks
    rect(ctx, x + 5, y0 + 8, 3, 1, fade ? PAL.rock : PAL.magenta);
    rect(ctx, x + w - 8, y0 + 8, 3, 1, fade ? PAL.rock : PAL.magenta);
    if (rl.length) {
      hline(ctx, x + 8, y0 + bh, w - 16, PAL.magenta);
      rl.forEach((l, i) => drawText(ctx, l, SCREEN_W / 2, y0 + bh + 4 + i * 10, col, { align: 'center' }));
    }
    lines.forEach((l, i) => {
      const shown = l.slice(0, Math.max(0, left));
      left -= l.length + 1;
      if (!shown) return;
      const lx = Math.round(SCREEN_W / 2 - measureText(l, { spacing }) / 2);
      drawText(ctx, shown, lx, y0 + 5 + i * 10, col, { spacing });
    });
    subLines.forEach((l, i) => {
      drawText(ctx, l, SCREEN_W / 2, y0 + 17 + (lines.length - 1) * 10 + i * 7, fade ? PAL.rock : PAL.contourIdx, { font: 'small', align: 'center', spacing: 1 });
    });
  } else {
    const lines = noteLayout(msg).shown;
    const lw = Math.max(...lines.map((l) => measureText(l, {})));
    const bw = lw + 16, bh = lines.length * 10 + 7;
    const x = Math.round(SCREEN_W / 2 - bw / 2);
    const y0 = foot(bh);
    panel(ctx, x, y0, bw, bh, { fill: PAL.paper2 });
    rect(ctx, x + 1, y0 + 1, 3, bh - 2, fade ? PAL.rock : PAL.magenta);
    lines.forEach((l, i) => drawText(ctx, l, x + 9, y0 + 4 + i * 10, col, {}));
  }
}

export const RESTING_W = 98;
export const RESTING_LABEL_X = 50;

/** The resting (HARKENIN / TIME X8) box, bottom-centre; it steps right to stay clear of a long key box (chain of n). */
export function restingBox(n = 0) {
  const w = RESTING_W, h = 27;
  let x = Math.round(SCREEN_W / 2 - w / 2);
  if (n > 0) { const k = keyBoxLayout(n); x = Math.max(x, k.x + k.w + 4); }
  return { x, y: SCREEN_H - 3 - h, w, h };
}

/** Where the resting arc hands over from sun to moon (timeOfDay at the end of the day phase); 0.5 without a season. */
export function restingSplit(season) {
  if (!season) return 0.5;
  const b = phaseBounds(season)[1];
  return b > 0.02 && b < 0.98 ? b : 0.5;
}

function drawResting(ctx, st, R) {
  const p = st.player;
  if (!p || !p.resting) return;
  const clock = R.clock || 0;
  const { x, y, w, h } = restingBox((st.chainProgress || []).length);
  panel(ctx, x, y, w, h, {});
  // sun / moon arc
  const tod = ((st.timeOfDay || 0) % 1 + 1) % 1;
  const cx = x + 25, base = y + 20, rx = 19, ry = 11;
  hline(ctx, cx - rx - 1, base, rx * 2 + 3, PAL.rock);
  ctx.fillStyle = PAL.grid;
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * Math.PI;
    if (i % 2 === 0) ctx.fillRect(Math.round(cx - Math.cos(a) * rx), Math.round(base - Math.sin(a) * ry), 1, 1);
  }
  // the sun rides the arc through dawn and day, the moon through dusk and night: the season sets the split
  const season = st.season || (st.world && st.world.level) || st.level;
  const sunEnd = restingSplit(season);
  const day = tod < sunEnd;
  const f = day ? tod / sunEnd : (tod - sunEnd) / (1 - sunEnd);
  const a = clamp(f, 0.03, 0.97) * Math.PI;
  const sx = Math.round(cx - Math.cos(a) * rx), sy = Math.round(base - Math.sin(a) * ry);
  ctx.drawImage(timeSprite(day ? 'day' : 'night'), sx - 4, sy - 5);
  // label
  const dots = '.'.repeat(1 + (Math.floor(clock * 2) % 3));
  const labW = drawText(ctx, HUD.resting, x + RESTING_LABEL_X, y + 6, PAL.ink, { font: 'small', spacing: 0 });
  drawText(ctx, dots, x + RESTING_LABEL_X + labW + 1, y + 6, PAL.magenta, { font: 'small' });
  drawText(ctx, HUD.timeSpeed, x + RESTING_LABEL_X, y + 15, PAL.contourIdx, { font: 'small' });
  // small blinking ear tick
  if (Math.floor(clock * 3) % 2 === 0) px(ctx, x + w - 5, y + 5, PAL.magenta);
}

/** Virtual stick + buttons. Client-pixel input rects are mapped to framebuffer px via the canvas rect. */
function drawTouch(ctx, ui, R) {
  const t = ui && ui.touch;
  if (!t || !ui.touchVisible || !R.canvas || !R.canvas.getBoundingClientRect) return;
  const rc = R.canvas.getBoundingClientRect();
  if (!rc.width || !rc.height) return;
  const kx = SCREEN_W / rc.width, ky = SCREEN_H / rc.height;
  const fx = (v) => (v - rc.left) * kx, fy = (v) => (v - rc.top) * ky;
  const s = t.stick;
  if (s) {
    const rad = Math.max(10, Math.round(s.radius * kx));
    if (s.active) {
      const cx = Math.round(fx(s.cx)), cy = Math.round(fy(s.cy));
      pcircle(ctx, cx, cy, rad, PAL.ink);
      pcircle(ctx, cx, cy, rad - 1, PAL.paper);
      pcircleDotted(ctx, cx, cy, Math.round(rad * 0.55), PAL.grid);
      const kn = Math.max(4, Math.round(rad * 0.36));
      const kxp = Math.round(cx + s.x * rad), kyp = Math.round(cy + s.y * rad);
      pdisc(ctx, kxp, kyp, kn + 1, PAL.ink);
      pdisc(ctx, kxp, kyp, kn, PAL.magenta);
      px(ctx, kxp - 1, kyp - 2, PAL.snow);
      // N/E/S/W ticks
      ctx.fillStyle = PAL.ink;
      ctx.fillRect(cx, cy - rad - 3, 1, 2); ctx.fillRect(cx, cy + rad + 2, 1, 2); ctx.fillRect(cx - rad - 3, cy, 2, 1); ctx.fillRect(cx + rad + 2, cy, 2, 1);
    } else {
      // faint idle hint, bottom-left
      const cx = Math.round(rad + 18), cy = SCREEN_H - rad - 18;
      const ph = Math.floor((R.clock || 0) * 4);
      pcircleDotted(ctx, cx, cy, rad, PAL.rock, ph);
      pcircleDotted(ctx, cx, cy, Math.round(rad * 0.5), PAL.rock, -ph);
      pdisc(ctx, cx, cy, 2, PAL.rock);
      drawText(ctx, HUD.touchStick, cx, cy + rad + 4, PAL.rock, { font: 'small', align: 'center' });
    }
  }
  for (const b of t.buttons || []) {
    const x = Math.round(fx(b.x)), y = Math.round(fy(b.y)), w = Math.max(14, Math.round(b.w * kx)), h = Math.max(12, Math.round(b.h * ky));
    const held = !!b.held;
    rect(ctx, x + 1, y + 1, w, h, PAL.night);
    rect(ctx, x, y, w, h, held ? PAL.magenta : PAL.paper);
    frame(ctx, x, y, w, h, PAL.ink);
    const sc = Math.max(1, Math.min(3, Math.floor((Math.min(w, h) - 4) / 9)));
    const ic = touchIcon(b.id, held ? PAL.snow : PAL.ink);
    ctx.drawImage(ic, Math.round(x + (w - 9 * sc) / 2), Math.round(y + (h - 9 * sc) / 2), 9 * sc, 9 * sc);
    const cap = b.id === 'hop' ? HUD.touchHop : HUD.touchGrip;
    if (h >= 22 && (b.id === 'hop' || b.id === 'grip') && measureText(cap, { font: 'small' }) <= w - 4) drawText(ctx, cap, x + w / 2, y + h - 7, held ? PAL.snow : PAL.contourIdx, { font: 'small', align: 'center' });
  }
}

// ---------------------------------------------------------------- gesture prompt
export const GESTURE_BY_TYPE = Object.freeze({ trig: 'orbit', cairn: 'strike', lochan: 'skim', waterfall: 'fall', bothy: 'bide', stone: 'ring', crag: 'ricochet', summit: 'drop' });
export const GESTURE_FALLBACK = Object.freeze({ orbit: 'CIRCLE IT', strike: 'HIT IT HARD', skim: 'SKIM IT', fall: 'DROP OVER', bide: 'BIDE HERE', ring: 'KNOCK X3', ricochet: 'REBOUND', drop: 'TOP, THEN DOWN' });
export function gestureLabel(kind) {
  const table = TEXT.GESTURE_LABEL || TEXT.GESTURE_TAG;
  const v = table && table[kind];
  const s = typeof v === 'string' ? v : v && (v.label || v.short);
  return String(s || GESTURE_FALLBACK[kind] || kind || '').toUpperCase();
}
// 7x7 pictograms
const GESTURE_ICON = {
  orbit: ['..kkk..', '.k...k.', 'k..k...', 'k.kkk.k', 'k..k.kk', '.k...k.', '..kk...'],
  strike: ['k..k..k', '.k.k.k.', '.......', 'kk.k.kk', '.......', '.k.k.k.', 'k..k..k'],
  skim: ['.......', '.kk....', 'k..k...', '....k.k', '.....k.', 'kkkkkkk', '.......'],
  fall: ['kkk....', '...k...', '....k..', '....k..', '..k.k.k', '...kkk.', '....k..'],
  bide: ['...k...', '..kkk..', '.kkkkk.', 'kkkkkkk', '.k.k.k.', '.k.k.k.', '.kkkkk.'],
  ring: ['k.....k', '.k.k.k.', '..kkk..', '.kkkkk.', '..kkk..', '.k.k.k.', 'k.....k'],
  ricochet: ['......k', '.k....k', '..k...k', '...k..k', '....k.k', '..k..kk', '.kkk..k'],
  drop: ['...k...', '..k.k..', '.k...k.', '...k...', '.k.k.k.', '..kkk..', '...k...'],
};

/**
 * The gesture the stone is closest to performing: state.gesture, else the nearest un-sounding POI within
 * a few cells. Returns { poi, kind, progress, primed } or null.
 */
export function activeGesture(st) {
  const w = st.world, p = st.player;
  if (!w || !p) return null;
  const g = st.gesture;
  if (g) {
    const poi = (w.pois || []).find((q) => q.id === g.poiId);
    if (poi) return { poi, kind: g.kind || GESTURE_BY_TYPE[g.type || poi.type], progress: g.progress || 0, primed: !!g.primed };
  }
  let best = null, bd = 9;
  for (const q of w.pois || []) {
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd && !(st.resonance || []).some((r) => r.poiId === q.id)) { bd = d; best = q; }
  }
  return best ? { poi: best, kind: best.gesture || GESTURE_BY_TYPE[best.type], progress: 0, primed: false } : null;
}

/** Where the prompt goes: the bottom margin, beside the key bar (above it when there is no room). Screen px. */
export function promptBox(w, chain = 0) {
  const h = 24, key = chain ? keyBoxLayout(chain) : null;
  let x = SCREEN_W - w - 3, y = SCREEN_H - h - 3;
  if (key && x < key.x + key.w + 3) y = key.y - h - 2;
  return { x, y, w, h };
}

/** have / need of the gesture under way, 0..1 each against the dial */
export function needle(g) {
  if (!g) return null;
  if (Number.isFinite(g.need) && g.need > 0 && Number.isFinite(g.have)) return { have: clamp(g.have / (g.need * 1.25), 0, 1), need: 0.8, met: g.have >= g.need };
  return { have: clamp((g.progress || 0) * 0.8, 0, 1), need: 0.8, met: (g.progress || 0) >= 1 };
}

function drawPrompt(ctx, st, R, a) {
  const label = gestureLabel(a.kind);
  const w = Math.max(64, 22 + measureText(label, { font: 'small' }) + 6);
  const B = promptBox(w, (st.chainProgress || []).length);
  panel(ctx, B.x, B.y, B.w, B.h, {});
  const cx = B.x + 10, cy = B.y + 11;
  for (let i = 0; i < 24; i++) {
    const q = (i / 24) * Math.PI * 2 - Math.PI / 2;
    px(ctx, Math.round(cx + Math.cos(q) * 7), Math.round(cy + Math.sin(q) * 7), i < Math.round(a.progress * 24) ? PAL.magenta : PAL.paper2);
  }
  const art = GESTURE_ICON[a.kind] || GESTURE_ICON.strike;
  const blink = a.primed && Math.floor((R.clock || 0) * 4) % 2 === 0;
  ctx.fillStyle = blink ? PAL.magenta : PAL.ink;
  for (let j = 0; j < 7; j++) for (let i = 0; i < 7; i++) if (art[j][i] === 'k') ctx.fillRect(cx - 3 + i, cy - 3 + j, 1, 1);
  drawText(ctx, label, B.x + 21, B.y + 5, a.primed ? PAL.magenta : PAL.ink, { font: 'small' });
  // the dial: a rule, a tick at what the place needs, a needle at what you have
  const g = st.gesture && st.gesture.poiId === a.poi.id ? st.gesture : { progress: a.progress };
  const n = needle(g), x0 = B.x + 21, len = B.w - 27, y = B.y + 17;
  rect(ctx, x0, y, len, 1, PAL.rock);
  for (let k = 0; k <= 8; k++) rect(ctx, x0 + Math.round((len - 1) * k / 8), y + 1, 1, 1, PAL.rock);
  const tick = x0 + Math.round((len - 1) * n.need);
  rect(ctx, tick, y - 4, 1, 4, PAL.ink); rect(ctx, tick - 1, y - 5, 3, 1, PAL.ink);
  const nx = x0 + Math.round((len - 1) * n.have);
  rect(ctx, x0, y - 1, nx - x0, 1, n.met ? PAL.magenta : PAL.contourIdx);
  rect(ctx, nx, y - 3, 1, 5, PAL.magenta); px(ctx, nx - 1, y - 3, PAL.magenta); px(ctx, nx + 1, y - 3, PAL.magenta);
}

/** Full HUD. R = { mini, clock, cam, stoneScreen } from the renderer. */
export function drawHud(ctx, st, ui, R) {
  R.miniY = 0; R.touchLeft = 0;
  if (ui && ui.touchVisible && ui.touch && ui.touch.buttons && R.canvas && R.canvas.getBoundingClientRect) {
    const rc = R.canvas.getBoundingClientRect();
    if (rc.height) for (const b of ui.touch.buttons) {
      const bot = ((b.y + b.h) - rc.top) * (SCREEN_H / rc.height);
      if (bot < SCREEN_H * 0.4) {
        R.miniY = Math.max(R.miniY, Math.ceil(bot) + 4);
        const lx = (b.x - rc.left) * (SCREEN_W / rc.width);
        if (bot > 2 && (!R.touchLeft || lx < R.touchLeft)) R.touchLeft = Math.floor(lx);
      }
    }
  }
  drawStrip(ctx, st, ui, R);
  const rule = ruleOf(st);
  // at most two floating boxes: the key bar, plus one of banner / resting / gesture prompt / minimap
  // captions wait out the moment of contact: nothing is laid over a hit for a second and a half
  const held = R.contactT != null && R.clock - R.contactT >= 0 && R.clock - R.contactT < 1.5;
  const banner = !held && !!(ui && ui.message && ui.messageT > 0);
  const resting = !!(st.player && st.player.resting);
  const prompt = !banner && !resting && (!ui || ui.screen == null || ui.screen === 'play') ? activeGesture(st) : null;
  if (banner) drawMessage(ctx, st, ui, R);              // the banner takes the key bar's place while it speaks
  else {
    if (rule === 'blank') drawSurvey(ctx, st);
    else if (rule !== 'ear') drawChain(ctx, st, R);         // by ear there is no key box and no arrow
    if (resting) drawResting(ctx, st, R);
    else if (prompt) drawPrompt(ctx, st, R, prompt);
  }
  if (rule !== 'ear' && rule !== 'blank' && !banner && !resting && !prompt && (!ui || ui.showMinimap !== false)) drawMinimap(ctx, st, R);
  drawTouch(ctx, ui, R);
}
