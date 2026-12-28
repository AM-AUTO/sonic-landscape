/**
 * A wake is an event on the whole screen (round 4): a ring of colour runs out through the contour lines to well
 * past a third of the frame, and leaves the country round the place inked in its colour for good.
 */
import { PAL_U32 as U } from './palette.js';
import { SCREEN_W as SW, SCREEN_H as SH, CELL_PX } from '../world/codes.js';
import { ROLE } from './sheet.js';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const HUE = {
  trig: ['flame', 'rust'], cairn: ['ember', 'rust'], lochan: ['ice', 'deepblue'], waterfall: ['paleblue', 'blue'],
  bothy: ['lamp', 'ember'], stone: ['magenta', 'heather'], crag: ['bolt', 'magenta'], summit: ['flame', 'magenta'],
};
const LAST = 104, FRONT = 250, DUR = 3.2;

/** what a woken place leaves the lines printed in: [on dark ground, on light ground] */
const GLEN = {
  corryvreckan: ['paper', 'deepblue'],
  cruachan: ['ember', 'ember'], lyon: ['ice', 'dusk'], cuillin: ['flame', 'flame'], rannoch: ['ember', 'ember'],
  cairngorm: ['snow', 'blood'], coe: ['ember', 'ember'], nevis: ['snow', 'ink'],
};
export function createWakes() {
  const list = new Map();                              // poiId -> {x, y (sheet px), t0, type}
  let primed = false, state_ = null;
  function note(state, awake, clock) {
    state_ = state.world;
    const pois = state.world.pois || [];
    let fresh = false;
    for (const a of awake) {
      if (!a.poiId || list.has(a.poiId)) continue;
      const q = pois.find((p) => p.id === a.poiId);
      if (q && primed) fresh = true;
      if (q) list.set(a.poiId, { x: q.x * CELL_PX + 2, y: q.y * CELL_PX + 2, t0: primed ? clock : -1e9, type: q.type });
    }
    primed = true;
    return fresh;
  }
  /** lvl/kind are the baked contour planes; lut the print now showing */
  function paint(fb, baked, camX, camY, clock, night, still, lut) {
    const lvl = baked.lvl, kind = baked.lvlKind, W = baked.W, paper = lut[ROLE.BASE], dark = night > 0.45;
    for (const w of list.values()) {
      const age = clock - w.t0, cx = w.x - camX, cy = w.y - camY;
      const live = age < DUR && !still && !GLEN[state_ && state_.level && state_.level.id];      // elsewhere the glen's own plate is the event
      const reach = live ? FRONT : LAST;
      if (cx + reach < 0 || cy + reach < 0 || cx - reach > SW || cy - reach > SH) continue;
      const id = state_ && state_.level && state_.level.id, own = GLEN[id], hue = own || HUE[w.type] || HUE.stone;
      const ink = U[dark ? hue[0] : hue[1]], wash = own ? paper : U[dark ? hue[1] : hue[0]];
      const R = live ? FRONT * (1 - (1 - Math.min(1, age / 1.1)) ** 2) : 0;
      const back = live ? Math.max(0, age - 1) * 190 : 1e4;           // behind this the detail has come back
      const y0 = Math.max(0, cy - reach), y1 = Math.min(SH - 1, cy + reach);
      for (let y = y0; y < y1; y++) {
        const wy = camY + y;
        if (wy < 0 || wy >= W) continue;
        const dy = y - cy, half = Math.floor(Math.sqrt(reach * reach - dy * dy));
        const x0 = Math.max(0, cx - half, -camX), x1 = Math.min(SW, cx + half, W - camX);
        for (let x = x0; x < x1; x++) {
          const mo = wy * W + camX + x, dx = x - cx, d2 = dx * dx + dy * dy, o = y * SW + x;
          if (live) {
            if (d2 >= R * R) continue;
            const d = Math.sqrt(d2), edge = R - d;
            if (edge < 5 && R < FRONT - 1) { fb[o] = edge < 2 ? U.snow : ink; continue; }
            if (d > back) {                                       // the new print: index lines alone, heavy
              if (lvl[mo]) {
                if (kind[mo] === 2) { fb[o] = ink; fb[o + SW] = ink; }
                else fb[o] = paper;
              }
              continue;
            }
          }
          if (d2 >= LAST * LAST) continue;
          // what stays: the contours re-inked and the open ground tinted, unmistakable on white paper
          const b = BAYER[((wy & 3) << 2) | ((camX + x) & 3)], near = d2 < (LAST * 0.7) * (LAST * 0.7);
          if (lvl[mo]) {
            if (near || b < 7) { fb[o] = ink; if (kind[mo] === 2) fb[o + SW] = ink; }
          } else if (fb[o] === paper && b < (near ? 4 : 2)) fb[o] = wash;
        }
      }
    }
  }
  return { note, paint, reset: () => { list.clear(); primed = false; } };
}
