/**
 * The sheet as a tile plane with swappable palettes, the console way.
 *
 * The bake is turned once into a byte per pixel (a "role": paper, relief, rock, contour, water ...). Each level has
 * its own day / dusk / night palettes, so time of day, weather, the pool of light round the stone and THE RECORD are
 * all palette swaps: nothing is ever laid over the map as a checkerboard, and contour lines have their own entries
 * so no phase can swallow them.
 */
import { drain } from './slice.js';
import { PAL, PAL_U32 as U, PAL_U32_LIST, PAL_INDEX } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH } from '../world/codes.js';
import { COVER } from '../world/codes.js';
import { lookOf } from './look.js';

const I = PAL_INDEX;
const N_PAL = PAL_U32_LIST.length;
export const ROLE = Object.freeze({ BASE: N_PAL, SHADE: N_PAL + 1, DEEP: N_PAL + 2, ROCK: N_PAL + 3, LINE: N_PAL + 4, IDX: N_PAL + 5, CLIFF: N_PAL + 6 });
const N_ROLE = N_PAL + 7;

// base, shade, deep, rock, line, index line, water, waterDeep, waterInk, wood, woodDark, bog, ink, snow, cliff
const KEYS = ['base', 'shade', 'deep', 'rock', 'line', 'idx', 'water', 'waterDeep', 'waterInk', 'wood', 'woodDark', 'bog', 'ink', 'snow', 'cliff'];
const s = (str) => { const v = str.split(' '); return Object.fromEntries(KEYS.map((k, i) => [k, v[i]])); };

/** Eight unmistakable prints, one per sheet. */
export const SCHEMES = Object.freeze({
  // I: a sea chart. Cream land in a deep blue race.
  corryvreckan: {
    day: s('paper paper2 fog rock contour contourIdx blue steel deepblue wood woodDark bog ink snow ink'),
    dusk: s('contour contourIdx blood contourIdx blood ink steelD deepblue paper woodDark ink contourIdx ink paper ink'),
    night: s('deepblue night night char steel paleblue steelD steel paleblue night woodDark night fog blue char'),
  },
  // II: the works. Concrete grey, black bars, signal-orange index lines.
  cruachan: {
    day: s('fog rock ash ash slate ember ink ink ember ink ink rock ink snow ink'),
    dusk: s('ash slate char slate ink flame ink ink ember ink ink slate ink fog ink'),
    night: s('ink char slate char ash ember ink ink ember slate char ink fog ash slate'),
  },
  // III: rose ice, heather and blood lines.
  lyon: {
    day: s('bolt paleblue dusk dusk heather blood ice dusk night dusk night paleblue ink snow night'),
    dusk: s('dusk deepblue night steelD bolt paper steelD deepblue ice night ink deepblue ink bolt ink'),
    night: s('night ink ink char heather bolt steelD steel paleblue woodDark night night fog dusk char'),
  },
  // IV: white-blue moor, rust grass.
  rannoch: {
    day: s('frost paleblue blue rock rust blood steel steelD deepblue woodDark slate ember ink snow slate'),
    dusk: s('heather blood blood blood lamp flame dusk deepblue bolt blood ink rust ink bolt ink'),
    night: s('deepblue night ink char ember flame steelD steel paleblue night ink blood frost blue ink'),
  },
  // V: an etching, black on white.
  cairngorm: {
    day: s('snow fog ash slate ash ink ink ink snow fog char fog ink snow blood'),
    dusk: s('fog rock ash slate slate ink ink ink snow rock char rock ink snow blood'),
    night: s('ink char slate char slate snow char ink snow char slate char snow fog blood'),
  },
  // VI: the dark glen. Black, bone lines, and red.
  coe: {
    day: s('ink char char slate ash fog blood blood rust char ink char paper fog char'),
    dusk: s('blood ink ink char contour paper2 deepblue night paleblue ink ink char paper fog ink'),
    night: s('char ink ink night ash fog deepblue night blue ink night night fog paleblue ink'),
  },
  // the blank sheet's own print: an etching, black on white with one red
  survey: {
    day: s('snow fog ash slate ash ink ink ink snow fog char fog ink snow blood'),
    dusk: s('snow fog ash slate ash ink ink ink snow fog char fog ink snow blood'),
    night: s('snow fog ash slate ash ink ink ink snow fog char fog ink snow blood'),
  },
  // VII: near-black gabbro with bright contours.
  cuillin: {
    day: s('night deepblue ink char blue frost steelD steel paleblue woodDark ink night fog snow ink'),
    dusk: s('ink char char char rust ember heather dusk bolt blood ink char fog lamp ink'),
    night: s('ink ink night char steel ice deepblue steelD blue night ink ink rock paleblue night'),
  },
  // VIII: warm spring light, gold relief and red-brown lines.
  nevis: {
    day: s('flame lamp ember rust rust blood ink ink blood rust blood ember ink snow slate'),
    dusk: s('flame lamp ember contour rust blood steelD deepblue paper woodDark ink contourIdx ink paper ink'),
    night: s('blood night ink char ember flame deepblue steelD paleblue night ink night paper heather ink'),
  },
});
export const schemeOf = (id) => SCHEMES[id] || SCHEMES.corryvreckan;

/** lighter neighbour of each colour: a cloud bank or a squall lifts the palette, it does not speckle it */
const LIFT = { ink: 'char', char: 'slate', slate: 'ash', ash: 'rock', rock: 'fog', fog: 'snow', paper2: 'paper', paper: 'snow', night: 'steelD', deepblue: 'steelD', steelD: 'steel', steel: 'blue', blue: 'paleblue', paleblue: 'frost', frost: 'snow', flame: 'paper', lamp: 'flame', contour: 'paper2', contourIdx: 'contour', bolt: 'snow', ember: 'lamp', blood: 'heather', woodDark: 'wood', wood: 'paper2', dusk: 'blue', heather: 'rock', rust: 'ember' };

const DARK_GROUND = new Set(['ink', 'char', 'night', 'deepblue', 'steelD', 'slate', 'dusk', 'blood', 'heather']);

/** Uint32 role -> colour table for one variant. night-ish variants also darken the other printed colours. */
export function lutFor(variant, dark) {
  const t = new Uint32Array(N_ROLE);
  for (let i = 0; i < N_PAL; i++) t[i] = PAL_U32_LIST[i];
  const v = variant;
  const set = (name, to) => { t[I[name]] = U[to]; };
  set('water', v.water); set('waterDeep', v.waterDeep); set('waterInk', v.waterInk);
  set('wood', v.wood); set('woodDark', v.woodDark); set('bog', v.bog); set('ink', v.ink); set('snow', v.snow);
  set('paper', v.base); set('paper2', v.shade); set('fog', v.shade); set('frost', v.base);
  set('contour', v.line); set('contourIdx', v.idx);
  if (dark) { set('char', 'slate'); set('rock', v.rock); set('grid', 'steelD'); set('paleblue', 'steel'); }
  t[ROLE.BASE] = U[v.base]; t[ROLE.SHADE] = U[v.shade]; t[ROLE.DEEP] = U[v.deep]; t[ROLE.ROCK] = U[v.rock];
  t[ROLE.LINE] = U[v.line]; t[ROLE.IDX] = U[v.idx]; t[ROLE.CLIFF] = U[v.cliff];
  return t;
}
function liftLut(lut, keepFrom) {
  const out = lut.slice();
  const byU = new Map(Object.entries(PAL).map(([n]) => [U[n], n]));
  for (let i = 0; i < out.length; i++) {
    if (i === ROLE.LINE || i === ROLE.IDX) continue;            // contours are never veiled
    const n = byU.get(lut[i]);
    if (LIFT[n]) out[i] = U[LIFT[n]];
  }
  void keepFrom;
  return out;
}

/** day / dusk / night colour tables (plus their veiled forms) for a level */
export function palettesFor(id) {
  const sc = schemeOf(id);
  const out = {};
  for (const k of ['day', 'dusk', 'night']) {
    const lut = lutFor(sc[k], DARK_GROUND.has(sc[k].base));
    out[k] = lut;
    out[k + 'Veil'] = liftLut(lut);
  }
  return out;
}

/** which role a baked pixel plays */
function makeClassifier(look) {
  const pr = look.print;
  const map = new Map();
  for (let i = 0; i < N_PAL; i++) map.set(PAL_U32_LIST[i], i);
  const asRole = new Uint8Array(N_PAL);
  for (let i = 0; i < N_PAL; i++) asRole[i] = i;
  asRole[I[pr.rock]] = ROLE.ROCK; asRole[I[pr.deep]] = ROLE.DEEP; asRole[I[pr.shade]] = ROLE.SHADE; asRole[I[pr.base]] = ROLE.BASE;
  return { map, asRole };
}

/**
 * sheet = { W, role (Uint8 W*W), bare (the same without any lettering) }.
 * baked.under (mapbake) holds the sheet as it was before names were printed; where it differs, the pixel is a label.
 */
export function buildSheet(baked, world) { return drain(buildSheetSteps(baked, world)); }
export function* buildSheetSteps(baked, world) {
  const W = baked.W, px = baked.pixels, under = baked.under || baked.pixels, lk = baked.lvlKind;
  const { map, asRole } = makeClassifier(baked.look || lookOf(world.level));
  const role = new Uint8Array(W * W), bare = new Uint8Array(W * W);
  const N = world.size, P = W / N, cover = world.cover;
  const magenta = U.magenta, ink = U.ink;
  let lastC = -1, lastI = 0;
  const idxOf = (c) => { if (c !== lastC) { lastC = c; const i = map.get(c); lastI = i === undefined ? 0 : i; } return lastI; };
  for (let y = 0; y < W; y++) {
    if ((y & 31) === 31) yield;
    const cr = ((y / P) | 0) * N;
    for (let x = 0; x < W; x++) {
      const k = y * W + x;
      const c = under[k];
      const cl = cover[cr + ((x / P) | 0)];
      let r = asRole[idxOf(c)];
      if (lk[k] && c !== magenta && c !== ink) r = lk[k] === 2 ? ROLE.IDX : ROLE.LINE;
      else if (cl === COVER.CRAG && (c === ink || r === I.char)) r = ROLE.CLIFF;
      bare[k] = r;
      const t = px[k];
      role[k] = t === c ? r : asRole[idxOf(t)];
    }
  }
  // where lettering is (with a pixel of air): re-stamped over anything that redraws the ground
  const label = new Uint8Array(W * W);
  for (let y = 1; y < W - 1; y++) for (let x = 1; x < W - 1; x++) {
    const k = y * W + x;
    if (x === 1 && (y & 63) === 63) yield;
    if (role[k] === bare[k]) continue;
    for (let j = -W; j <= W; j += W) { label[k + j - 1] = 1; label[k + j] = 1; label[k + j + 1] = 1; }
  }
  return { W, role, bare, label };
}

/** print the names again on top, except within `hide` px of (hx, hy) where they have faded from the stone */
export function paintLabels(fb, sheet, camX, camY, lut, hx, hy, hide) {
  const W = sheet.W, label = sheet.label, role = sheet.role;
  if (!label) return;
  const h2 = hide * hide;
  for (let y = 0; y < SH; y++) {
    const wy = camY + y;
    if (wy < 0 || wy >= W) continue;
    const mo = wy * W + camX, out = y * SW, dy = y - hy;
    const x0 = camX < 0 ? -camX : 0, x1 = camX + SW > W ? W - camX : SW;
    for (let x = x0; x < x1; x++) {
      if (!label[mo + x]) continue;
      const dx = x - hx;
      if (dx * dx + dy * dy < h2) continue;
      fb[out + x] = lut[role[mo + x]];
    }
  }
}

// -------------------------------------------------------------------- weather
const NW = 256, NH = 128;
/** seamless value noise, 0..255: the shape of the cloud banks */
function bankNoise(seed) {
  const out = new Uint8Array(NW * NH);
  const h = (x, y, p) => { let v = Math.imul(x + 1 + seed * 7, 374761393) ^ Math.imul(y + 3 + p, 668265263); v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 4294967295; };
  const oct = (x, y, cx, cy, p) => {
    const nx = NW / cx, ny = NH / cy, fx = x / cx, fy = y / cy, x0 = fx | 0, y0 = fy | 0;
    let ax = fx - x0, ay = fy - y0; ax = ax * ax * (3 - 2 * ax); ay = ay * ay * (3 - 2 * ay);
    const a = h(x0 % nx, y0 % ny, p), b = h((x0 + 1) % nx, y0 % ny, p), c = h(x0 % nx, (y0 + 1) % ny, p), d = h((x0 + 1) % nx, (y0 + 1) % ny, p);
    return (a + (b - a) * ax) * (1 - ay) + (c + (d - c) * ax) * ay;
  };
  for (let y = 0; y < NH; y++) for (let x = 0; x < NW; x++) out[y * NW + x] = Math.round(255 * (oct(x, y, 64, 16, 1) * 0.72 + oct(x, y, 16, 8, 2) * 0.28));
  return out;
}

/** how much of the view a level's weather veils (noise threshold; 256 = none) */
export function bankThreshold(weather) {
  const m = weather ? Math.max(weather.mist || 0, (weather.rain || 0) * 0.35, (weather.snow || 0) * 0.3) : 0;
  return m <= 0.02 ? 256 : Math.round(214 - Math.min(1, m) * 40);
}

/**
 * Blit the visible window of the sheet through the palette.
 * o: { lut, lutB, sweep (screen x+y*0.6 below which lutB applies; <0 none), veil, veilB, bankT, drift, pool:{x,y,r,lut}, bareR }
 */
export function createBlitter() {
  const noise = bankNoise(5);
  const poolHalf = new Int16Array(SH), bareHalf = new Int16Array(SH);
  return function blit(fb, sheet, camX, camY, o) {
    const W = sheet.W, role = sheet.role, bare = sheet.bare;
    const lutA = o.lut, lutB = o.lutB || o.lut, veilA = o.veil || lutA, veilB = o.veilB || lutB;
    const sweep = o.sweep == null ? -1 : o.sweep;
    const bankT = o.bankT == null ? 256 : o.bankT;
    const drift = o.drift | 0;
    const pr = o.pool ? o.pool.r : 0, br = o.bareR || 0;
    const cx = o.pool ? o.pool.x : 0, cy = o.pool ? o.pool.y : 0;
    for (let y = 0; y < SH; y++) {
      const dy = y - cy;
      poolHalf[y] = dy * dy < pr * pr ? Math.sqrt(pr * pr - dy * dy) | 0 : -1;
      bareHalf[y] = dy * dy < br * br ? Math.sqrt(br * br - dy * dy) | 0 : -1;
    }
    for (let y = 0; y < SH; y++) {
      const wy = camY + y, out = y * SW;
      if (wy < 0 || wy >= W) continue;
      const x0 = camX < 0 ? -camX : 0, x1 = camX + SW > W ? W - camX : SW;
      const mo = wy * W + camX;
      const ph = poolHalf[y], bh = bareHalf[y];
      const p0 = ph < 0 ? 0 : cx - ph, p1 = ph < 0 ? -1 : cx + ph;
      const b0 = bh < 0 ? 0 : cx - bh, b1 = bh < 0 ? -1 : cx + bh;
      const edge = sweep < 0 ? -1 : sweep - ((y * 3) >> 2) - (y & 6);
      const nrow = (((wy >> 1) + (drift >> 3)) & (NH - 1)) * NW;
      for (let x = x0; x < x1; x++) {
        const r = (x >= b0 && x <= b1) ? bare[mo + x] : role[mo + x];
        if (x >= p0 && x <= p1) { fb[out + x] = o.pool.lut[r]; continue; }
        const b = x < edge;
        if (bankT < 256 && noise[nrow + (((camX + x + drift) >> 1) & (NW - 1))] > bankT) fb[out + x] = (b ? veilB : veilA)[r];
        else fb[out + x] = (b ? lutB : lutA)[r];
      }
    }
  };
}

// --------------------------------------------------------------------- collar
/** Past the neatline: the printed margin of the sheet (paper, double rule, grid ticks). Painted over everything ground-level. */
export function paintCollar(fb, sheet, camX, camY, lut, gridPx) {
  const W = sheet.W;
  if (camX >= 0 && camY >= 0 && camX + SW <= W && camY + SH <= W) return false;
  const paper = lut[ROLE.BASE], rule = lut[I.ink], soft = lut[ROLE.IDX];
  for (let y = 0; y < SH; y++) {
    const wy = camY + y, offY = wy < 0 ? -wy : wy >= W ? wy - W + 1 : 0;
    for (let x = 0; x < SW; x++) {
      const wx = camX + x, offX = wx < 0 ? -wx : wx >= W ? wx - W + 1 : 0;
      const d = offX > offY ? offX : offY;
      if (d === 0) { if (offY === 0 && camX + SW <= W && x > -camX) break; continue; }
      let c = paper;
      if (d <= 2 || d === 9) c = rule;
      else if (d < 9 && ((offX >= offY ? ((wy % gridPx) + gridPx) % gridPx : ((wx % gridPx) + gridPx) % gridPx) === 0)) c = rule;
      else if (d < 9 && d > 5 && (((offX >= offY ? wy : wx) >> 4) & 1)) c = soft;
      fb[y * SW + x] = c;
    }
  }
  return true;
}
