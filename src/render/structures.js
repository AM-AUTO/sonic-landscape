/**
 * The landmarks as places (CONTRACTS-V3 round 4): world.structures drawn in map language, 64-120 px across.
 * Three layers so the stone can pass in front of, behind and inside them: 'ground' (floors, water, banks; before the
 * groove), 'back' (standing parts north of the stone) and 'front' (parts south of it, roofs, canopies, decks).
 * Parts that have been hit light and stay lit; broken ones stay broken. Everything is read from state.structures,
 * so no event wiring is needed. All coordinates from the sim are cells.
 */
import { PAL_U32 as U } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH, CELL_PX } from '../world/codes.js';

const P = CELL_PX;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bay = (x, y) => (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16;
const hash = (a, b) => { let v = Math.imul(a + 7, 374761393) ^ Math.imul(b + 13, 668265263); v = Math.imul(v ^ (v >>> 13), 1274126177); return (v ^ (v >>> 16)) >>> 0; };
const ACCENT = { trig: 'flame', cairn: 'ember', lochan: 'ice', waterfall: 'paleblue', bothy: 'lamp', stone: 'magenta', crag: 'bolt', summit: 'flame' };
const FORMS = [['whirl', /whirl|spiral/], ['dam', /dam|spill|turbine/], ['yew', /yew/], ['pinnacle', /pinnacle|fin/], ['viaduct', /viaduct|arch/], ['scoop', /scoop|bowl-?snow/], ['stair', /stair|switchback/], ['wire', /wire/]];
const formOf = (s) => { const f = String(s.form || '').toLowerCase(); const hit = f && FORMS.find(([, re]) => re.test(f)); return hit ? hit[0] : null; };

export function createStructures() {
  let fb = null;
  const seen = new Map();                       // poiId -> {n, at: Map(partId -> clock first seen hit)}
  const px = (x, y, c) => { if (x >= 0 && y >= 0 && x < SW && y < SH) fb[y * SW + x] = c; };
  const dot = (x, y, c, dens = 1) => { if (bay(x, y) < dens) px(x, y, c); };

  /** filled ellipse; dens < 1 dithers it; keep(dx,dy) can cut sectors out */
  function disc(cx, cy, rx, ry, c, dens = 1, keep = null) {
    for (let y = -ry | 0; y <= ry; y++) {
      const w = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry || 1))));
      for (let x = -w; x <= w; x++) if (!keep || keep(x, y)) { const X = cx + x, Y = cy + y; if (bay(X, Y) < dens) px(X, Y, c); }
    }
  }
  function ring(cx, cy, rx, ry, c, gap = null, dash = 0) {
    const n = Math.max(12, Math.ceil((rx + ry) * 3.4));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      if (gap && gap(a)) continue;
      if (dash && ((i / dash) | 0) & 1) continue;
      px(Math.round(cx + Math.cos(a) * rx), Math.round(cy + Math.sin(a) * ry), c);
    }
  }
  function line(x0, y0, x1, y1, c, w = 1) {
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) {
      const x = Math.round(x0 + (x1 - x0) * i / n), y = Math.round(y0 + (y1 - y0) * i / n);
      for (let j = 0; j < w; j++) for (let k = 0; k < w; k++) px(x + k, y + j, c);
    }
  }
  /** fill every pixel of a box turned to (ux,uy): paint(u, v, x, y) returns a colour or 0 */
  function turned(cx, cy, ux, uy, hu, hv, paint) {
    const r = Math.ceil(Math.hypot(hu, hv));
    for (let y = Math.max(cy - r, 0); y <= Math.min(cy + r, SH - 1); y++) for (let x = Math.max(cx - r, 0); x <= Math.min(cx + r, SW - 1); x++) {
      const dx = x - cx, dy = y - cy, u = dx * ux + dy * uy, v = dy * ux - dx * uy;
      if (u < -hu || u > hu || v < -hv || v > hv) continue;
      const c = paint(u, v, x, y);
      if (c) fb[y * SW + x] = c;
    }
  }
  /**
   * Anything that stands up is cut in the glen's own hand; the footprint is the same everywhere, so it plays the same.
   * MARK[glen](v 0 foot..1 top, x, z, w, c, h) -> colour, or 0 for nothing there. lean and width are set in SHAPE.
   */
  let glen = '', now = 0;
  const SHAPE = {                                                                       // [half width at v, sideways lean at v]
    corryvreckan: (v, w, h) => [w * (1 - v * 0.55), v * v * 7],                         // blades, all blown the one way
    cruachan: (v, w) => [w, 0],                                                         // rams in a row
    lyon: (v, w, h) => [w * (v < 0.3 ? 0.7 + v : 1 - (v - 0.3) * 1.35), (h & 1 ? 1 : -1) * v * 4],
    cuillin: (v, w, h) => [w * (1 - v) * (0.75 + ((h >>> ((v * 6) | 0)) & 1) * 0.6) + 0.5, ((h >>> 5) & 3) * v * 2 - 3 * v],
    rannoch: (v, w) => [w * (0.8 - 0.25 * v), 0],
    cairngorm: (v, w) => [w * (1 - 0.2 * v), 0],
    coe: (v, w, h) => [w * (1 - 0.25 * v), Math.sin(v * 2 + (h & 3)) * 2],
    nevis: (v, w) => [w * (1.1 - 0.5 * v), 0],
  };
  const MARK = {
    corryvreckan: (v, x, z, w, c) => (x > w - 2 ? c.light : (z + x) % 5 === 0 ? c.dark : U.ink),
    cruachan: (v, x, z, w, c) => (z % 6 < 2 ? U.ink : v > 0.82 ? c.top : x < 0 ? c.light : c.dark),
    lyon: (v, x, z, w, c) => (x < (z % 11) - 5 ? c.top : c.mid),
    cuillin: (v, x, z, w, c) => (x < -w + 1.6 ? c.light : U.ink),
    rannoch: (v, x, z, w, c) => (Math.abs(x) < 1 && v > 0.3 && v < 0.85 ? (c.top === U.snow ? U.flame : U.blood) : U.ink),
    cairngorm: (v, x, z, w, c) => (c.top === U.snow ? U.ink : (z & 7) === 7 ? U.fog : U.snow),
    coe: (v, x, z, w, c, h) => ((h >>> ((x + 16) & 15)) & 1 && v < 0.95 ? (c.top === U.snow ? U.ember : U.blood) : x < 0 ? c.mid : c.dark),
    nevis: (v, x, z, w, c) => (((x + z) & 3) === 0 && ((x - z) & 3) === 0 && v > 0.2 ? c.light : U.ink),
  };
  function standing(cx, cy, rx, ry, h, c) {
    const seed = Math.imul((cx + camAt[0]) * 73 + (cy + camAt[1]) * 151 + 7, 2654435761) >>> 0, tall = glen === 'cruachan' ? h - 3 + Math.round(3 * Math.sin(now * 3 + (seed & 7))) : h + (seed >>> 20) % 5;
    for (let i = 2; i < 9; i++) for (let x = -rx; x <= rx; x++) if ((x + i) & 1) px(cx + x + i, cy + (i >> 1), U.ink);      // a hard slanted shadow
    disc(cx, cy, rx + 1, ry + 1, U.ink);
    for (let z = 0; z <= tall; z++) {
      const v = z / tall, [w, lean] = SHAPE[glen](v, rx, seed), a = Math.round(cx + lean - w), b = Math.round(cx + lean + w);
      for (let X = a; X <= b; X++) px(X, cy - z, X === a || X === b || z === tall ? (glen === 'nevis' || glen === 'rannoch' ? (c.top === U.snow ? U.flame : U.rust) : U.ink) : MARK[glen](v, X - cx - lean, z, w, c, seed));
    }
    if (glen === 'coe') for (let x = -rx + 1; x < rx; x++) if ((seed >>> ((x + 16) & 15)) & 1) for (let d = 1, n = 3 + ((seed >>> (x + 9 & 15)) & 7); d <= n; d++) px(cx + x, cy + ry + d, U.blood);
  }
  const camAt = [0, 0];

  /** the bothy's lid: no slates, a plate in the glen's own hand */
  const LID = {
    corryvreckan: (u, v) => ((Math.hypot(u, v) + 64) % 5 < 1.4 ? U.steel : U.ink),
    cruachan: (u, v) => (((u + 128) | 0) % 6 < 2 ? U.ember : U.ink),
    lyon: (u, v) => (u * 0.6 + v > 0 ? U.dusk : u > v * 2 ? U.ice : U.night),
    cuillin: (u, v) => (Math.abs(v) < 1 ? U.flame : U.ink),
    rannoch: (u, v) => (Math.hypot(u, v * 1.6) < 4 ? U.ember : U.ink),
    cairngorm: (u, v) => (v < 0 ? U.snow : ((u - v + 128) | 0) % 3 === 0 ? U.ink : U.fog),
    coe: (u, v) => (((u + 128) | 0) % 5 === 0 ? U.blood : U.ink),
    nevis: (u, v) => (((u + 128) | 0) % 5 < 2 && ((v + 128) | 0) % 5 < 2 ? U.rust : U.ink),
  };

  /** a standing lump: footprint ellipse rx x ry raised h px; lit from the north-west, inked round */
  function pillar(cx, cy, rx, ry, h, c, taper = 0) {
    if (h >= 10 && MARK[glen]) return standing(cx, cy, rx, ry, h, c);
    disc(cx + 3, cy + 2, rx + 2, ry + 1, U.ink, 0.5);                                  // cast shadow to the south-east
    for (let z = 0; z <= h; z++) {
      const k = 1 - taper * (z / (h || 1)), w = Math.max(1, Math.round(rx * k));
      const y = cy - z;
      const lip = Math.round(ry * k * Math.sqrt(Math.max(0, 0.5)));
      for (let x = -w; x <= w; x++) {
        const col = Math.abs(x) === w ? U.ink : x < -w * 0.35 ? c.light : x > w * 0.45 ? c.dark : c.mid;
        px(cx + x, y, col);
        if (z === 0) { for (let j = 1; j <= lip; j++) px(cx + x, y + j, j === lip || Math.abs(x) === w ? U.ink : col); }
      }
    }
    const top = Math.max(1, Math.round(rx * (1 - taper))), ty = Math.max(1, Math.round(ry * (1 - taper)));
    disc(cx, cy - h, top, ty, c.top);
    ring(cx, cy - h, top + 1, ty + 1, U.ink);
  }
  /** a wall from (x0,y0) to (x1,y1) raised h px, th thick */
  function wall(x0, y0, x1, y1, h, th, c) {
    const len = Math.hypot(x1 - x0, y1 - y0) || 1, n = Math.ceil(len);
    const nx = -(y1 - y0) / len, ny = (x1 - x0) / len, half = th / 2;
    const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
    // columns back to front so nearer courses overlap farther ones
    const order = y1 >= y0;
    for (let s = 0; s <= n; s++) {
      const i = order ? s : n - s, t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
      const course = (i % 7) === 0, jag = th >= 8 ? (hash(i >> 2, x0 + y0) % 7) - 3 : 0, top = h + jag;
      for (let d = -half; d <= half; d++) {
        const X = Math.round(x + nx * d), Y = Math.round(y + ny * d * 0.8);
        px(X + 3, Y + 2, U.ink);
        for (let z = 0; z <= top; z++) {
          const face = steep ? (d * nx > 0 ? c.dark : c.mid) : c.mid;
          px(X, Y - z, z === 0 ? U.ink : z === top ? (Math.abs(d) >= half - 0.5 || i === 0 || i === n ? U.ink : c.top) : course && z % 4 < 2 ? c.dark : i === 0 || i === n ? U.ink : face);
          if (z < top) px(X + 1, Y - z, z === 0 ? U.ink : face);
        }
      }
    }
  }

  /** one step of the flume: a rock shelf across the race, white water pouring off its downhill edge */
  function ledge(x0, y0, x1, y1, ux, uy, lit, acc, clock) {
    const len = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0)));
    for (let i = 0; i <= len; i++) {
      const t = i / len, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, bow = Math.sin(t * Math.PI) * 3;
      const bx = x + ux * bow, by = y + uy * bow;
      const fall = 2 + (hash(i, x0 & 63) + Math.floor(clock * 14 + i)) % 3;
      for (let d = 1; d <= fall; d++) px(Math.round(bx + ux * d), Math.round(by + uy * d), d < 3 ? U.snow : (d + i) & 1 ? (lit ? U[acc] : U.paleblue) : U.snow);
      px(Math.round(bx), Math.round(by), U.ink);
      px(Math.round(bx - ux), Math.round(by - uy), lit ? U.snow : U.fog);
      px(Math.round(bx - ux * 2), Math.round(by - uy * 2), lit ? U[acc] : U.ash);
    }
  }
  function pebble(x, y, rx, ry, c) {
    disc(x, y, rx, ry, U.ink);
    disc(x, y - 1, rx - 1, ry - 1, c.mid);
    disc(x - 1, y - 2, rx - 2, Math.max(0, ry - 2), c.top);
  }
  const tone = (night, lit, acc) => {
    if (lit) return { top: U.snow, light: U[acc], mid: U[acc], dark: acc === 'ice' || acc === 'paleblue' ? U.steel : U.rust };
    return night > 0.45 ? { top: U.slate, light: U.slate, mid: U.char, dark: U.night } : { top: U.fog, light: U.rock, mid: U.ash, dark: U.slate };
  };

  function hitState(id, hits, clock) {
    let s = seen.get(id);
    if (!s) { s = { at: new Map(), first: true }; seen.set(id, s); }
    for (const h of hits) if (!s.at.has(h)) s.at.set(h, s.first ? -1e9 : clock);
    s.first = false;
    return s.at;
  }

  // ------------------------------------------------------------ ground
  function ground(S, o) {
    const { cx, cy, R, ux, uy, night, clock, done, form, u0, u1 } = o;
    const floor = night > 0.45 ? U.char : U.paper2, edge = night > 0.45 ? U.slate : U.contourIdx;
    const water = night > 0.45 ? U.deepblue : U.water, wink = night > 0.45 ? U.steel : U.waterInk;
    // the precinct: trodden ground inside a dashed antiquity boundary, so it reads as a place before anything is touched
    if (!form && S.form !== 'room' && S.form !== 'flume' && S.form !== 'skerries' && S.type !== 'summit') disc(cx, cy, R, (R * 0.72) | 0, floor, 0.55);
    if (S.type !== 'summit') ring(cx, cy, R + 1, ((R + 1) * 0.72) | 0, edge, null, 4);
    if (done) { ring(cx, cy, R + 4, ((R + 4) * 0.72) | 0, U[ACCENT[S.type] || 'magenta']); ring(cx, cy, R + 6, ((R + 6) * 0.72) | 0, U[ACCENT[S.type] || 'magenta'], null, 3); }
    if (form === 'whirl') {
      disc(cx, cy, R - 4, ((R - 4) * 0.72) | 0, water);
      for (let arm = 0; arm < 3; arm++) for (let k = 0; k < 120; k++) {
        const f = k / 120, a = arm * 2.094 + f * 7.5 - clock * 1.1, r = (R - 5) * (1 - f);
        const x = Math.round(cx + Math.cos(a) * r), y = Math.round(cy + Math.sin(a) * r * 0.72);
        px(x, y, f > 0.7 ? U.snow : wink); px(x + 1, y, wink); if (f < 0.4) px(x, y + 1, U.paleblue);
      }
      disc(cx, cy, 6, 4, U.ink); ring(cx, cy, 8, 6, U.snow);
      return;
    }
    switch (form ? '' : S.type) {
      case 'trig': {                                                   // the banked bowl: hachures run down to the pillar
        const gap = (a) => { const q = Math.atan2(Math.sin(a), Math.cos(a)) - Math.atan2(uy, ux); for (let k = 0; k < 3; k++) if (Math.abs(Math.atan2(Math.sin(q - k * 2.0944), Math.cos(q - k * 2.0944))) < 0.4) return true; return false; };
        const foot = R * 0.4, crest = R * 0.73, out = R * 0.98;
        for (let i = 0; i < 120; i++) {
          const a = (i / 120) * Math.PI * 2;
          if (gap(a)) continue;
          const c = Math.cos(a), s = Math.sin(a), shaded = c + s < 0;              // under a NW light the near-side bank is dark
          line(cx + c * foot, cy + s * foot, cx + c * (crest - 2), cy + s * (crest - 2), shaded ? U.ink : edge, shaded && (i & 1) ? 2 : 1);
          if (i & 1) line(cx + c * (crest + 2), cy + s * (crest + 2), cx + c * out, cy + s * out, shaded ? edge : U.ink);
        }
        ring(cx, cy, crest, crest, U.ink, gap); ring(cx, cy, crest - 1, crest - 1, night > 0.45 ? U.steel : U.snow, gap); ring(cx, cy, foot, foot, U.ink, gap);
        break;
      }
      case 'lochan': {                                                 // a long pool lying along the line of the skips
        const k = R / 52, a = 49 * k, hv = 25 * k, ph = (clock * 0.25) % 1;
        turned(cx, cy, ux, uy, a + 4, hv + 6, (u, v, x, y) => {
          const q = Math.hypot(u / a, v / hv) + Math.sin(u / 7 + S.x) * 0.05 + Math.sin(v / 4 + u / 13) * 0.05;
          if (q > 1.1) return 0;
          if (q > 1.05) return bay(x, y) < 0.5 ? (night > 0.45 ? U.woodDark : U.bog) : 0;
          if (q > 0.98) return U.ink;
          if (q > 0.9) return wink;
          return Math.abs(q - ph * 0.85) < 0.025 ? (night > 0.45 ? U.steel : U.paleblue) : water;
        });
        break;
      }
      case 'waterfall': {
        const nx = -uy, ny = ux;
        const flow = Math.floor(clock * 40);
        for (let t = u0 - 8; t <= u1 + 8; t++) {
          const wob = Math.sin(t / 17) * 4, half = Math.round(9 + Math.sin(t / 9) * 2 + (t > u1 - 14 ? (t - u1 + 14) * 0.7 : 0));
          for (let d = -half - 4; d <= half + 4; d++) {
            const x = Math.round(cx + ux * t + nx * (d + wob)), y = Math.round(cy + uy * t + ny * (d + wob));
            const a = Math.abs(d), h = hash(t >> 2, d >> 2);
            if (a > half) { if (a < half + 2 + (h & 3)) px(x, y, a === half + 1 ? U.ink : h & 4 ? U.ash : U.rock); }
            else px(x, y, (((t - flow + (hash(d, 3) % 14)) % 19) + 19) % 19 < 4 && (hash(d, 7) & 3) === 0 ? U.snow : a > half - 2 ? wink : water);
          }
        }
        break;
      }
      case 'crag': {
        const nx = -uy, ny = ux;
        for (let t = u0 - 6; t <= u1 + 6; t++) for (let d = -17; d <= 17; d++) { const x = Math.round(cx + ux * t + nx * d), y = Math.round(cy + uy * t + ny * d); dot(x, y, U.ink, 0.1 + Math.abs(d) * 0.018); }
        break;
      }
      case 'summit': {                                                 // a banked chute cut off the top
        const hw = o.half, ou = (u0 + u1) / 2, hu = (u1 - u0) / 2 + 12, bx = cx + ux * ou, by = cy + uy * ou;
        const lee = night > 0.45 ? U.ink : U.contour, sun = night > 0.45 ? U.slate : U.snow, bed = night > 0.45 ? U.char : U.paper;
        const run = done ? clock * 46 : clock * 14, leftLit = (uy - ux) > 0;
        turned(Math.round(bx), Math.round(by), ux, uy, hu, hw + 22, (u, v, x, y) => {
          const a = Math.abs(v), flare = hw + Math.max(0, -u - hu + 26) * 0.5;
          const bend = 15 * Math.max(0, 1 - (a / (flare + 14)) ** 2);             // the contours lean down into the cut
          const contour = ((((u - bend) % 11) + 11) % 11) < 1.15;
          if (a > flare + 8) return contour && a < flare + 22 - ((x + y) & 3) ? U.contourIdx : 0;
          if (a > flare + 6.8) return U.ink;                                       // the crest of the bank
          if (a > flare) {                                                         // the bank itself, one side lit
            const lit = (v < 0) === leftLit, k = (a - flare) / 7;
            if (contour) return lit ? U.contourIdx : U.ink;
            return bay(x, y) < (lit ? 0.15 + k * 0.2 : 0.75 - k * 0.4) ? lee : sun;
          }
          if (a > flare - 1.2) return U.ink;
          const w = u + a * 0.75 - run, m = ((w % 17) + 17) % 17;                  // speed chevrons run down the floor
          if (a < flare * 0.62 && m < 3) return m < 2 ? (done ? U.flame : U.rust) : U.ember;
          return contour && a > flare * 0.7 ? U.contourIdx : bed;
        });
        break;
      }
      case 'bothy': {                                                  // flagged floor, turned with the walls
        const hu = o.hw, hv = o.hh;
        turned(cx, cy, ux, uy, hu + 3, hv + 3, (u, v) => {
          if (Math.abs(u) > hu || Math.abs(v) > hv) return U.ink;
          const i = Math.floor((v + 64) / 8), a = Math.round(v + 64) % 8, b = Math.round(u + 128 + i * 5) % 12;
          return a === 0 || b === 0 ? U.slate : night > 0.45 ? U.woodDark : U.rock;
        });
        break;
      }
      case 'stone': ring(cx, cy, R * 0.76, R * 0.76, edge); ring(cx, cy, R * 0.76 - 2, R * 0.76 - 2, edge, null, 2); break;
      case 'cairn': disc(cx, cy, (R * 0.8) | 0, (R * 0.8) | 0, night > 0.45 ? U.night : U.rock, 0.3); break;
      default: break;
    }
    if (form) setground(S, o);
  }

  // ------------------------------------------------------------ one part
  function part(S, p, o) {
    const { camX, camY, night, litAt, broken, clock, form } = o;
    const x0 = Math.round(p.x * P) - camX, y0 = Math.round(p.y * P) - camY;
    const seg = p.x2 != null;
    const x1 = seg ? Math.round(p.x2 * P) - camX : x0, y1 = seg ? Math.round(p.y2 * P) - camY : y0;
    const t = litAt.get(p.id), lit = t != null, age = lit ? clock - t : 1e9;
    const acc = ACCENT[S.type] || 'magenta';
    const r = Math.max(p.kind === 'islet' ? 6 : 3, Math.round((p.r || 1.2) * P) + (p.kind === 'stone' ? 2 : 0));
    const c = S.type === 'cairn' && !lit && night <= 0.45 ? { top: U.snow, light: U.fog, mid: U.rock, dark: U.ash } : tone(night, lit, acc);
    const jump = age < 0.4 ? Math.round(Math.sin((age / 0.4) * Math.PI) * 4) : 0;
    if (broken.has(p.id)) {                                               // down, and it stays down
      for (let k = 0; k < 9; k++) { const h = hash(k, x0 + camX); const x = x0 + (h % (r * 3)) - ((r * 3) >> 1), y = y0 + ((h >>> 8) % (r * 2)) - r; pillar(x, y, 2, 1, 1, c); }
      ring(x0, y0, r + 3, (r + 3) * 0.6, U[acc], null, 2);
    } else switch (p.kind) {
      case 'stone':
        if (p.standing === 'cairn' || (!p.standing && S.type === 'cairn')) {       // three pale stones, one on another
          const kind = (p.id | 0) % 3, h = c.mid;
          disc(x0, y0, 4, 3, night > 0.45 ? U.night : U.paper);                      // a clear margin, so each counts
          disc(x0 + 3, y0 + 1, 3, 1, U.ink);                                          // and its own shadow
          const st = (dx, dy, w, cap) => {                                             // one stone: shadowed foot, lit crown
            const X = x0 + dx, Y = y0 - dy;
            for (let i = -w - 1; i <= w + 1; i++) { const side = Math.abs(i) > w; px(X + i, Y, side ? U.ink : c.dark); px(X + i, Y - 1, side ? U.ink : i > w - 2 ? c.mid : c.light); px(X + i, Y - 2, side ? U.ink : c.top); if (cap && !side) px(X + i, Y - 3, U.ink); }
          };
          line(x0 - 3, y0 + 1, x0 + 3, y0 + 1, U.ink);
          if (kind === 0) { st(0, 0, 3); st(0, 3 + jump, 2); st(0, 6 + jump * 2, 1, true); }
          else if (kind === 1) { st(0, 0, 2); st(0, 3 + jump, 2); st(0, 6 + jump, 1); st(0, 9 + jump * 2, 0, true); }
          else { st(0, 0, 3); st(0, 3 + jump, 1, true); }
        }
        else if (p.standing === 'trig' || (!p.standing && S.type === 'trig')) { pillar(x0, y0, r + 2, r * 0.6 + 1, 17, c, 0.45); px(x0, y0 - 19 - jump, U.ink); disc(x0, y0 - 20 - jump, 3, 2, lit ? U.snow : U.fog); }
        else { pillar(x0, y0, r, r * 0.55, 12 + (hash(x0 + camX, y0 + camY) % 8) + jump, c, 0.35); if (lit) { line(x0 - 1, y0 - 4, x0 + 1, y0 - 8, U.ink); px(x0, y0 - 10, U.ink); } }
        break;
      case 'wall':
        if (form === 'viaduct') { wall(x0, y0, x1, y1, 20, 5, c); break; }
        wall(x0, y0 - jump, x1, y1 - jump, S.type === 'crag' || form === 'pinnacle' ? 15 : 10, S.type === 'crag' ? 8 : 5, c);
        break;
      case 'bank':
        if (seg && S.type === 'summit') { line(x0, y0 + 4, x1, y1 + 4, U.ink, 4); line(x0, y0, x1, y1, lit ? U.flame : U.lamp, 4); line(x0, y0 - 3, x1, y1 - 3, U.snow, 2); break; }
        if (seg) { wall(x0, y0, x1, y1, 4, 7, c); for (let k = 0; k <= 8; k++) { const x = x0 + (x1 - x0) * k / 8, y = y0 + (y1 - y0) * k / 8; line(x, y + 4, x + 2, y + 9, U.ink); } }
        else if (lit) {                                               // the stretch of banking you rode, painted
          const a = Math.atan2(y0 - (Math.round(S.y * P) - camY), x0 - (Math.round(S.x * P) - camX)), rr = Math.round(S.r * P) * 0.73;
          const cx = Math.round(S.x * P) - camX, cy = Math.round(S.y * P) - camY;
          for (let k = -16; k <= 16; k++) { const q = a + k * 0.0125; for (let d = -4; d <= 0; d++) px(Math.round(cx + Math.cos(q) * (rr + d)), Math.round(cy + Math.sin(q) * (rr + d)), d === -4 ? U.ink : d > -2 ? U.snow : U[acc]); }
        }
        break;
      case 'islet': {                                                                    // a broken plate lying in the water, not a stepping stone
        const seed = Math.imul((x0 + camX) * 31 + (y0 + camY) * 17, 2654435761) >>> 0, cut = 0.25 + (seed & 3) * 0.12, rr = r + 2, ink = lit ? U[acc] : night > 0.45 ? U.char : U.slate;
        for (let y = -rr; y <= rr; y++) for (let x = -rr; x <= rr; x++) {
          const yy = y * 1.4, e = Math.max(Math.abs(x) + Math.abs(yy) * 0.5, Math.abs(yy) * 0.95 + (seed & 4 ? x : -x) * cut) / rr;
          if (e < 1) px(x0 + x, y0 + y, e > 0.78 ? U.ink : (x + (seed & 8 ? y : -y) * 2) % 7 === 0 ? (lit ? U.snow : U.ash) : ink);
        }
        if (lit) ring(x0, y0, r + 7, (r + 7) * 0.66, U[acc], null, 2);
        break;
      }
      case 'step':
        if (S.type === 'waterfall' && seg) { ledge(x0, y0 - jump, x1, y1 - jump, o.ux, o.uy, lit, acc, clock); break; }
        if (S.type === 'summit') {                                       // a gate across the chute: a broad chevron
          const mx = (x0 + x1) >> 1, my = (y0 + y1) >> 1, hw = o.half;
          for (let k = -hw + 1; k < hw; k++) for (let d = -1; d < (lit ? 4 : 1); d++) { const x = Math.round(mx - o.ux * (Math.abs(k) * 0.75 + d - hw * 0.4) - o.uy * k), y = Math.round(my - o.uy * (Math.abs(k) * 0.75 + d - hw * 0.4) + o.ux * k) - jump; if (lit) px(x, y, d < 0 ? U.ink : d < 2 ? U.snow : U.flame); else if (d < 0 || (k & 1)) px(x, y, U.ink); }
          break;
        }
        line(x0, y0 + 2, x1, y1 + 2, U.ink, 3); line(x0, y0 - jump, x1, y1 - jump, lit ? U.snow : night > 0.45 ? U.steel : U.fog, 2); if (lit) line(x0, y0 + 4, x1, y1 + 4, U[acc], 2); break;
      case 'lip':
        if (S.type === 'summit') {                                       // the bright edge you leave from
          line(x0, y0 + 3, x1, y1 + 3, U.ink, 3); line(x0, y0, x1, y1, lit ? U.flame : U.lamp, 3); line(x0, y0 - 2, x1, y1 - 2, U.snow, 2); line(x0, y0 - 3, x1, y1 - 3, U.ink);
          break;
        }
        line(x0, y0 + 3, x1, y1 + 3, U.ink, 4); line(x0, y0 - 1, x1, y1 - 1, lit ? U.flame : U.snow, 4); break;
      case 'door':
        line(x0, y0, x1, y1, lit ? U.lamp : night > 0.45 ? U.wood : U.woodDark, 2);
        pillar(x0, y0, 2, 1, 13, c); pillar(x1, y1, 2, 1, 13, c);
        break;
      default: pillar(x0, y0, r, r * 0.6, 6, c);
    }
    if (age < 0.9) {                                                      // the note leaves the part
      const mx = (x0 + x1) >> 1, my = (y0 + y1) >> 1, k = age / 0.9;
      ring(mx, my - 4, 6 + k * 30, (6 + k * 30) * 0.7, k < 0.5 ? U.snow : U[acc]);
      ring(mx, my - 4, 3 + k * 20, (3 + k * 20) * 0.7, U[acc], null, 3);
    }
  }

  // ------------------------------------------------------------ overhead things
  function overhead(S, o) {
    const { cx, cy, R, ux, uy, night, inside, done, form, clock } = o;
    if (S.type === 'bothy' && !form && !inside) {                                  // the roof, on only while you are outside
      const hu = o.hw + 3, hv = o.hh + 3;
      turned(cx, cy - 11, ux, uy, hu, hv, (u, v) => {
        if (Math.abs(u) > hu - 1 || Math.abs(v) > hv - 1) return U.ink;
        return (LID[glen] || LID.cuillin)(u, v);
      });
      if (done || night > 0.45) { const x = Math.round(cx - uy * hv), y = Math.round(cy - 11 + ux * hv); for (let i = -3; i <= 2; i++) for (let j = 0; j < 6; j++) px(x + i, y - j + 4, U.lamp); }
    }
    if (form === 'wire') {
      const x0 = cx - ux * R, y0 = cy - uy * R, x1 = cx + ux * R, y1 = cy + uy * R;
      pillar(Math.round(x0), Math.round(y0), 4, 2, 18, tone(night, done, 'ice')); pillar(Math.round(x1), Math.round(y1), 4, 2, 18, tone(night, done, 'ice'));
      for (let k = 0; k < 3; k++) { let lx = x0, ly = y0 - 18 + k * 6; for (let i = 1; i <= 24; i++) { const f = i / 24, x = x0 + (x1 - x0) * f, y = y0 + (y1 - y0) * f - 18 + k * 6 + Math.sin(f * Math.PI) * (11 + Math.sin(clock * 9) * (done ? 2 : 0)); line(lx, ly + 1, x, y + 1, U.ink); line(lx, ly, x, y, done ? U.snow : U.fog); lx = x; ly = y; } }
    }
  }

  /** a column of a tall thing: drawn behind the stone or in front of it according to where it stands */
  const column = (x, y, o) => (y > o.sy + 2) === o.front;
  /** a face standing on a footing line, h px high and th thick; look(i, z, len, d) gives each pixel (0 = open) */
  function face(x0, y0, x1, y1, h, o, look, th = 3) {
    const len = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0))), down = y1 >= y0;
    for (let n = 0; n <= len; n++) {
      const i = down ? n : len - n, x = Math.round(x0 + (x1 - x0) * i / len), y = Math.round(y0 + (y1 - y0) * i / len);
      if (!column(x, y, o)) continue;
      for (let d = 0; d < th; d++) for (let z = 0; z <= h; z++) { const c = look(i, z, len, d); if (c) px(x + d, y - z, c); }
    }
  }
  const sx0 = (p, o) => Math.round(p.x * P) - o.camX, sy0 = (p, o) => Math.round(p.y * P) - o.camY;
  const sx1 = (p, o) => Math.round(p.x2 * P) - o.camX, sy1 = (p, o) => Math.round(p.y2 * P) - o.camY;
  /** how far along / across the line of play a part stands, cells from the structure's centre */
  const along = (S, p) => (((p.x + (p.x2 ?? p.x)) / 2 - S.x) * Math.cos(S.heading || 0) + ((p.y + (p.y2 ?? p.y)) / 2 - S.y) * Math.sin(S.heading || 0));
  const across = (S, p) => (-(p.x - S.x) * Math.sin(S.heading || 0) + (p.y - S.y) * Math.cos(S.heading || 0));
  const SIZE = { dam: 15, yew: 11, pinnacle: 14, viaduct: 14, scoop: 13, stair: 17, wire: 13 };
  /** the turbine's middle and reach, from its vanes */
  function drum(S, o) {
    const v = (S.parts || []).filter((p) => p.standing === 'vane');
    if (!v.length) return null;
    const x = v.reduce((a, p) => a + p.x, 0) / v.length, y = v.reduce((a, p) => a + p.y, 0) / v.length;
    return { x: Math.round(x * P) - o.camX, y: Math.round(y * P) - o.camY, r: Math.round((Math.hypot(v[0].x - x, v[0].y - y) / 0.52) * P) };
  }

  // ---- what lies flat under each one-off
  function setground(S, o) {
    const { cx, cy, ux, uy, night, done, form, clock } = o;
    const k = SIZE[form] ? S.r / SIZE[form] : 1;
    const water = night > 0.45 ? U.deepblue : U.water, run = Math.floor(clock * 40);
    if (form === 'dam') {                                                // the held water, the spillway, the pool in the drum
      const D = drum(S, o);
      const walls = (S.parts || []).filter((p) => p.kind === 'wall' && along(S, p) < -5 * k);
      if (walls.length) {
        const u = along(S, walls[0]) * P, mx = cx + ux * u, my = cy + uy * u;
        turned(Math.round(mx - ux * 18), Math.round(my - uy * 18), ux, uy, 18, 46 * k, (a, v, x, y) => (Math.abs(v) > 46 * k - 2 - bay(x, y) * 6 ? 0 : (((a * 2 + v - run / 4) % 23) + 23) % 23 < 2 ? U.paleblue : water));
        turned(Math.round(mx + ux * 20 * k), Math.round(my + uy * 20 * k), ux, uy, 21 * k, 12 * k, (a, v) => (Math.abs(v) > 12 * k - 2 ? U.ink : (((a - run + Math.abs(v) * 0.6) % 11) + 11) % 11 < 3 ? U.snow : Math.abs(v) > 8 * k ? U.steel : U.paleblue));
      }
      if (D) {
        disc(D.x + 3, D.y + 3, D.r + 3, D.r + 3, U.ink, 0.5); disc(D.x, D.y, D.r + 2, D.r + 2, U.ink); disc(D.x, D.y, D.r, D.r, night > 0.45 ? U.char : U.slate);
        for (let i = 0; i < 200; i++) { const f = (i % 50) / 50, q = ((i / 50) | 0) * 1.5708 + f * 2.6 + clock * (done ? 4 : 1.2), r = 3 + f * (D.r - 4), x = Math.round(D.x + Math.cos(q) * r), y = Math.round(D.y + Math.sin(q) * r); px(x, y, done ? U.lamp : U.paleblue); px(x + 1, y, U.steel); }
      }
    }
    if (form === 'yew') { disc(cx, cy, Math.round(40 * k), Math.round(30 * k), U.ink, 0.35); disc(cx, cy, Math.round(32 * k), Math.round(19 * k), night > 0.45 ? U.night : U.woodDark, 0.8); }
    if (form === 'pinnacle') {                                           // one blade: rock flank, hard lit crest, black drop
      const hu = 52 * k, flip = ux - uy > 0 ? -1 : 1;                   // w < 0 is the flank, w > 0 the drop
      const gs = (S.parts || []).filter((p) => p.kind === 'wall').map((p) => along(S, p) * P);
      // every broken-rock mark round it is wiped to one quiet tone, so nothing competes with the blade
      turned(cx, cy, ux, uy, hu + 22, 42, (a, v, x, y) => {
        const d = Math.hypot(a / (hu + 22), v / 42);
        return d < 0.82 || bay(x, y) < (1 - d) * 5.5 ? (night > 0.45 ? U.night : U.deepblue) : 0;
      });
      turned(cx, cy, ux, uy, hu, 36, (a, v, x, y) => {
        const end = 1 - (a / hu) ** 2, w = v * flip;
        let tooth = 0;                                                   // gendarmes on the skyline, one to each rib
        for (let i = 0; i < gs.length; i++) { const q = 1 - Math.abs(a - gs[i]) / 6; if (q > tooth) tooth = q; }
        const crest = (tooth * 7 - 1) * Math.min(1, end * 3), foot = -13 * Math.sqrt(end);
        if (w < foot - 1.5) return 0;
        if (w < foot) return U.ink;
        if (w < crest - 3) return Math.round(a * 0.9 + w * 1.6 + 512) % 7 < 2 ? U.slate : w < foot + 4 ? U.ash : U.rock;
        if (w < crest - 1.6) return U.fog;
        if (w <= crest + 1.2) return done ? U.flame : U.snow;            // the edge
        const out = w - crest, reach = 20 * Math.sqrt(end) + tooth * 8;  // the drop, and the teeth's shadows thrown into it
        return out < reach || bay(x, y) < (reach + 9 - out) / 10 ? U.ink : 0;
      });
    }
    if (form === 'viaduct') turned(cx, cy, ux, uy, 56 * k, 11 * k, (a, v, x, y) => (Math.abs(v) > 9.5 * k ? U.ink : bay(x, y) < 0.3 ? U.slate : 0));
    if (form === 'scoop') {                                              // a bowl seen from just south: bright far wall, dark near lip
      const r = 45 * k, ry = r * 0.82, fy = r * 0.26, frx = r * 0.3, fry = r * 0.18;
      turned(cx, cy, 1, 0, r + 8, r + 8, (x0, y0, X, Y) => {
        const out = Math.hypot(x0 / r, y0 / ry);
        if (out > 1) {                                                   // the far cornice, and the near lip's black brow
          const e = (out - 1) * r;
          if (y0 > ry * 0.15) return e < 3 + 3 * Math.min(1, y0 / ry) ? U.ink : 0;
          return e < 2.5 ? U.snow : e < 3.8 ? U.ink : 0;
        }
        // t: 0 at the rim, 1 at the floor. Rings between an outer ellipse and a low-set inner one, so they crowd downhill
        let lo = 0, hi = 1;
        for (let i = 0; i < 7; i++) { const m = (lo + hi) / 2; if (Math.hypot(x0 / (r + (frx - r) * m), (y0 - fy * m) / (ry + (fry - ry) * m)) < 1) lo = m; else hi = m; }
        const t = lo, near = (y0 - fy * t) / (ry + (fry - ry) * t);      // -1 far side .. 1 near side
        if (t >= 0.99) {
          const curl = (Math.atan2((y0 - fy) * 1.6, x0) * 2 + Math.hypot(x0, (y0 - fy) * 1.6) * 0.55 - clock * 3 + 62.83) % 6.283;
          return curl < 1.1 ? (done ? U.snow : U.paleblue) : U.blue;     // the wind that lifts
        }
        const ring_ = Math.floor(Math.pow(t, 1.7) * 7), edge = Math.floor(Math.pow(Math.min(1, t + 1.4 / (r * (near < 0 ? 0.8 : 0.4))), 1.7) * 7) !== ring_;
        if (near > 0.3) return bay(X, Y) < (near - 0.3) * 2.2 ? (edge ? U.ink : U.deepblue) : edge ? U.deepblue : U.blue;   // the near wall, in its own shade
        if (edge) return U.blue;
        const shade = t * 1.1 + Math.max(0, near + 0.45) * 0.9;
        return shade > 0.85 ? (bay(X, Y) < (shade - 0.85) * 2 ? U.blue : U.paleblue) : bay(X, Y) < shade - 0.25 ? U.paleblue : U.snow;
      });
    }
    if (form === 'stair') {                                              // the road itself, back and forth down the face
      const ox = cx - ux * 60 * k, oy = cy - uy * 60 * k;
      const pt = [[0, 0], [6, 3.6], [12, -3.6], [18, 3.6], [24, -3.6], [30, 0]].map(([u, v]) => [ox + (ux * u - uy * v) * P * k, oy + (uy * u + ux * v) * P * k]);
      for (const [rad, col, dy] of [[7, U.ink, 6], [6, night > 0.45 ? U.slate : U.ash, 4], [7, U.ink, 0], [5, night > 0.45 ? U.steel : U.snow, -1]]) for (let i = 0; i + 1 < pt.length; i++) {
        const [x0, y0] = pt[i], [x1, y1] = pt[i + 1], n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2);
        for (let j = 0; j <= n; j++) disc(Math.round(x0 + (x1 - x0) * j / n), Math.round(y0 + (y1 - y0) * j / n) + dy, rad, rad, col);
      }
      for (let i = 0; i + 1 < pt.length; i++) for (let t = 0.15; t < 0.9; t += 0.18) { const x = Math.round(pt[i][0] + (pt[i + 1][0] - pt[i][0]) * t), y = Math.round(pt[i][1] + (pt[i + 1][1] - pt[i][1]) * t); line(x, y - 1, x + 1, y - 1, done ? U.flame : U.rust, 2); }
    }
    if (form === 'wire') turned(cx, cy, -uy, ux, 56 * k, 30 * k, (a, v, x, y) => {        // the gorge, the water far down in it
      const lip = 24 * k + Math.sin(a / 9) * 3 + Math.sin(a / 4) * 1.5, d = Math.abs(v);
      if (d > lip || Math.abs(a) > 54 * k - bay(x, y) * 8) return 0;
      if (d > lip - 1.4) return U.ink;
      if (d > lip - 3.5) return U.rock;
      if (d < 5) return (((a - run) % 13) + 13) % 13 < 3 ? U.snow : U.paleblue;
      return bay(x, y) < (lip - d) / lip ? U.ink : d < 14 * k ? U.deepblue : U.slate;
    });
  }

  // ---- what stands up, drawn from the sim's own parts so that hits light it
  function setpiece(S, o) {
    const { cx, cy, ux, uy, done, form, clock, night, litAt } = o;
    const parts = S.parts || [];
    const lit = (p) => litAt.has(p.id);
    if (form === 'dam') {
      const D = drum(S, o);
      for (const p of parts) {
        if (p.kind !== 'wall') continue;
        const l = lit(p);
        if (along(S, p) < -5) {                                           // the dam itself: tall, buttressed, with a walkway
          face(sx0(p, o), sy0(p, o), sx1(p, o), sy1(p, o), 22, o, (i, z, len, d) => (z === 22 ? U.snow : z === 0 || z === 21 || (i === 0 && d === 0) || (i === len && d === 7) ? U.ink : i % 9 < 2 ? U.slate : z === 15 ? (l ? U.flame : U.ink) : z < 6 ? U.ash : U.fog), 8);
          for (let i = 0; i <= 1; i += 0.2) { const x = Math.round(sx0(p, o) + (sx1(p, o) - sx0(p, o)) * i), y = Math.round(sy0(p, o) + (sy1(p, o) - sy0(p, o)) * i); if (column(x, y, o)) line(x, y - 22, x, y - 27, U.ink); }
        } else face(sx0(p, o), sy0(p, o), sx1(p, o), sy1(p, o), 9, o, (i, z, len) => (z === 0 || z === 9 || i === 0 || i === len ? U.ink : z > 6 ? (l || done ? U.flame : U.fog) : (i & 3) === 0 ? U.ink : U.rust), 3);   // a stave of the drum
      }
      if (D && !o.front) {                                                // the runner: blades out to each vane
        for (const p of parts) {
          if (p.standing !== 'vane') continue;
          const x = sx0(p, o), y = sy0(p, o);
          line(D.x, D.y, x, y, U.ink, 4); line(D.x, D.y - 1, x, y - 1, lit(p) ? U.lamp : U.fog, 2);
          disc(x, y, 5, 5, U.ink); disc(x, y - 1, 3, 3, lit(p) ? U.flame : U.rock); px(x - 1, y - 2, U.snow);
        }
        disc(D.x, D.y, 6, 6, U.ink); disc(D.x, D.y - 1, 4, 4, done ? U.flame : U.ash); px(D.x - 1, D.y - 2, U.snow);
      }
    }
    if (form === 'yew') {
      for (const p of parts) {
        if (p.kind === 'wall') {
          const H = 15 + (p.id % 3) * 5;
          face(sx0(p, o), sy0(p, o), sx1(p, o), sy1(p, o), H, o, (i, z, len, d) => {
            const top = H - (hash(i >> 1, p.id) % 6), g = (i + (z >> 3)) % 4;
            return z > top ? 0 : z === 0 || z === top || (i === 0 && d === 0) || (i === len && d === 6) ? U.ink : lit(p) && z > top - 4 ? U.lamp : g === 0 ? U.ink : g === 1 ? U.contourIdx : z < 4 ? U.blood : U.contour;
          }, 7);
        } else if (p.standing === 'knot') { const x = sx0(p, o), y = sy0(p, o); if (column(x, y, o)) { disc(x, y, 5, 4, U.ink); disc(x, y - 3, 4, 3, U.blood); disc(x, y - 4, 2, 2, lit(p) ? U.lamp : U.contour); } }
      }
      if (o.front) {                                                      // the crown, open over the way through
        const k = S.r / 11;
        for (let i = 0; i < 22; i++) {
          const h = hash(i, 7), a = 3.14 + (i / 21) * 3.142, rr = 0.85 + (h % 35) / 100;
          const x = Math.round(cx + Math.cos(a) * 44 * k * rr), y = Math.round(cy - 30 + Math.sin(a) * 24 * k * rr);
          if (Math.hypot(x - o.sx, y - o.sy) < 26 || Math.abs((x - cx) * -uy + (y - cy) * ux) < 9) continue;
          disc(x + 2, y + 2, 9, 6, U.ink, 0.5); disc(x, y, 9, 6, U.ink); disc(x, y - 1, 8, 5, night > 0.45 ? U.night : U.woodDark); disc(x - 2, y - 2, 4, 2, done ? U.flame : U.bog, 0.6);
        }
      }
    }
    if (form === 'viaduct') {                                             // two arcades; you go under and between them
      for (const side of [-1, 1]) {
        const row = parts.filter((p) => p.standing === 'pier' && across(S, p) * side > 0).sort((a, b) => along(S, a) - along(S, b));
        for (let i = 0; i + 1 < row.length; i++) {
          const a = row[i], b = row[i + 1], l = lit(a) || lit(b);
          face(sx0(a, o), sy0(a, o), sx0(b, o), sy0(b, o), 27, o, (j, z, len) => {
            const t = (j / len) * 2 - 1, open = Math.abs(t) < 0.74 ? 7 + Math.round(12 * Math.sqrt(1 - (t / 0.74) ** 2)) : -1;
            if (z <= open) return z === open ? U.ink : 0;
            if (z === open + 1) return l ? U.lamp : U.snow;
            return z >= 27 || z === 23 ? U.ink : z > 23 ? (done ? U.flame : U.fog) : z % 4 === 0 || (j + (z >> 2) * 3) % 8 === 0 ? U.slate : side < 0 ? U.ash : U.rock;
          }, 3);
        }
        for (const p of row) face(sx0(p, o) - 3, sy0(p, o), sx0(p, o) + 4, sy0(p, o), 30, o, (j, z, len) => (z === 30 || z === 0 || j === 0 || j === len ? U.ink : z > 27 ? U.fog : j > len - 3 ? U.slate : lit(p) && z > 20 && z < 24 ? U.lamp : U.ash), 1);
      }
    }
    if (form === 'pinnacle') for (const p of parts) if (p.kind === 'wall' && lit(p)) {   // a struck rib flashes its tooth
      const x = Math.round((sx0(p, o) + sx1(p, o)) / 2), y = Math.round((sy0(p, o) + sy1(p, o)) / 2);
      disc(x, y, 4, 4, U.ink); disc(x, y, 3, 3, U.flame); px(x, y, U.snow);
    }
    if (form === 'whirl') for (const p of parts) {                        // the skerries the water turns about
      if (p.kind !== 'islet') continue;
      const x = sx0(p, o), y = sy0(p, o);
      if (!column(x, y, o)) continue;
      ring(x, y, 9, 6, U.snow, null, 3); disc(x, y, 7, 4, U.ink); disc(x, y - 2, 5, 3, U.char); disc(x - 1, y - 4, 2, 2, lit(p) ? U.lamp : U.rock); px(x - 2, y - 5, lit(p) ? U.snow : U.fog);
      if (lit(p)) ring(x, y, 11, 8, U.lamp);
    }
    if (form === 'wire') {
      const posts = parts.filter((p) => p.standing === 'post');
      for (const side of [-1, 1]) {
        const row = posts.filter((p) => across(S, p) * side > 0).sort((a, b) => along(S, a) - along(S, b));
        if (row.length < 2) continue;
        const x0 = sx0(row[0], o), y0 = sy0(row[0], o), x1 = sx0(row[1], o), y1 = sy0(row[1], o);
        let ax = x0, ay = y0 - 15;
        for (let i = 1; i <= 30; i++) {
          const f = i / 30, x = x0 + (x1 - x0) * f, g = y0 + (y1 - y0) * f, y = g - 15 + Math.sin(f * Math.PI) * (10 + (done ? Math.sin(clock * 9) * 2 : 0));
          if (column(x, g, o)) { line(ax, ay + 1, x, y + 1, U.ink, 2); line(ax, ay, x, y, done ? U.lamp : U.snow); if (i % 5 === 0) line(x, y + 2, x, y + 7, U.ink); }
          ax = x; ay = y;
        }
        for (const p of row) { const x = sx0(p, o), y = sy0(p, o); if (column(x, y, o)) pillar(x, y, 4, 2, 19, tone(night, lit(p), 'ice')); }
      }
    }
  }

  const OWN = {                                  // parts the set pieces have already drawn
    dam: (p) => p.kind === 'wall' || p.kind === 'door' || p.standing === 'vane',
    yew: (p) => p.kind === 'wall' || p.kind === 'door' || p.standing === 'knot',
    viaduct: (p) => p.kind === 'door' || p.standing === 'pier',
    wire: (p) => p.standing === 'post',
    scoop: (p) => p.kind === 'bank' || p.kind === 'lip',
    pinnacle: (p) => p.kind === 'wall',
    whirl: (p) => p.kind === 'islet',
  };
  /**
   * layer: 'ground' | 'back' | 'front'. o: {fb, world, camX, camY, sstate, sx, sy (stone, screen px), clock, night, lut}
   */
  function paint(layer, o) {
    fb = o.fb; glen = (o.world && o.world.level && o.world.level.id) || ''; now = o.still ? 0 : o.clock; camAt[0] = o.camX; camAt[1] = o.camY;
    const list = o.world && o.world.structures;
    if (!list || !list.length) return;
    for (const S of list) {
      const R = Math.round(Math.max(6, Math.min(16, S.r || 10)) * P);
      const cx = Math.round(S.x * P) - o.camX, cy = Math.round(S.y * P) - o.camY;
      if (cx + R < -40 || cy + R < -40 || cx - R > SW + 40 || cy - R > SH + 60) continue;
      if (o.shown && !o.shown(Math.round(S.x), Math.round(S.y))) continue;
      const st = (o.sstate && o.sstate[S.poiId]) || null;
      const h = S.heading || 0;
      let u0 = 0, u1 = 0;                                                // how far the parts run along the line of play
      for (const p of S.parts || []) { const u = ((p.x - S.x) * Math.cos(h) + (p.y - S.y) * Math.sin(h)) * P; if (u < u0) u0 = u; if (u > u1) u1 = u; }
      const env = {
        half: Math.round(((S.parts || []).reduce((m, q) => q.kind === 'lip' && q.x2 != null ? Math.hypot(q.x2 - q.x, q.y2 - q.y) / 2 : m, 3)) * P), u0: Math.round(u0), u1: Math.round(u1), hw: Math.round((S.w || R / P * 0.62) * P), hh: Math.round((S.h || R / P * 0.53) * P),
        st, cx, cy, R, ux: Math.cos(h), uy: Math.sin(h), camX: o.camX, camY: o.camY, night: o.night, lut: o.lut, clock: o.clock,
        done: !!(st && st.done), form: formOf(S), broken: new Set((st && st.broken) || []),
        litAt: hitState(S.poiId, (st && st.hits) || [], o.clock),
        inside: st && st.inside != null ? !!st.inside : Math.abs(o.sx - cx) < R * 0.6 && Math.abs(o.sy - cy) < R * 0.55,
      };
      if (layer === 'ground') { ground(S, env); continue; }
      const front = layer === 'front';
      env.front = front; env.sy = o.sy;
      if (env.form) setpiece(S, env);
      const parts = S.parts || [];
      // south to the fore: nearer parts are drawn later and, south of the stone, over it
      const order = parts.map((p, i) => i).sort((a, b) => (parts[a].y + (parts[a].y2 ?? parts[a].y)) - (parts[b].y + (parts[b].y2 ?? parts[b].y)));
      for (const i of order) {
        const p = parts[i];
        const py = ((p.y + (p.y2 ?? p.y)) / 2) * P - o.camY;
        const low = p.kind === 'step' || p.kind === 'lip' || p.kind === 'islet';       // flat things never hide the stone
        if (front !== (!low && py > o.sy + 2)) continue;
        if (OWN[env.form] && OWN[env.form](p)) continue;
        part(S, p, env);
      }
      if (front) overhead(S, env);
    }
  }

  return { paint, reset: () => seen.clear() };
}

/** Where a landmark's one name goes: above the structure, or below it when the stone is up there. */
export function nameAnchor(S, camX, camY, sx, sy) {
  const R = Math.max(6, Math.min(16, S.r || 10)) * P;
  let top = S.y * P - R * 0.8, bot = S.y * P + R * 0.8;
  for (const p of S.parts || []) { const a = p.y * P - (p.r || 0) * P, b = (p.y2 ?? p.y) * P; top = Math.min(top, a, b); bot = Math.max(bot, a + 2 * (p.r || 0) * P, b); }
  const tall = S.form === 'room' || S.form === 'gully' ? 30 : 24;           // roofs and standing things rise above their footing
  const x = Math.round(S.x * P) - camX;
  let ny = Math.round(top - tall - 6) - camY;
  const under = Math.round(bot + 9) - camY;
  if (ny < 22 || (Math.abs(sx - x) < 60 && Math.abs(sy - ny) < 18)) ny = under;
  return [x, ny];
}
