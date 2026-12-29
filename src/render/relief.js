/**
 * The relief: the glen seen from behind the stone, so that hills stand up, hide what is behind them and go into the
 * haze. A height-field cast one screen column at a time into four buffers (map x, map y, distance, height). Every line
 * is drawn afterwards from those buffers, which keeps it one pixel wide however far off the ground is.
 */
import { SCREEN_W as SW, SCREEN_H as SH, CELL_METERS } from '../world/codes.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** focal length (px), distance to the stone (cells), its row, least camera height, sight, height exaggeration */
export const VIEW = Object.freeze({ f: 180, z0: 46, y0: 134, camH: 25, far: 300, up: 1.7 });

/** past the sheet the land goes on, unsurveyed, and falls away over this many cells */
const EDGE = 90;

export function createRelief() {
  const n = SW * SH, mx = new Float32Array(n), my = new Float32Array(n), mz = new Float32Array(n), mh = new Float32Array(n);
  let H = null, N = 0, V = VIEW, k = VIEW.up / CELL_METERS, lift = 0, base = null, low = 0;
  const cam = { px: 0, py: 0, yaw: 0, fx: 0, fy: -1, rx: 1, ry: 0, hz: 0, horizon: 0, k: 0, V: VIEW };
  function reset(w, view) { H = w.height; N = w.size; low = w.minH; V = { ...VIEW, ...view }; k = V.up / CELL_METERS; lift = 0; base = null; cam.k = k; cam.V = V; }
  const at = (x, y) => { const fx = clamp(x - 0.5, 0, N - 1.001), fy = clamp(y - 0.5, 0, N - 1.001), i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, q = j * N + i; return (H[q] * (1 - u) + H[q + 1] * u) * (1 - v) + (H[q + N] * (1 - u) + H[q + N + 1] * u) * v; };

  /** px, py in cells; yaw 0 looks north and grows clockwise. The camera cranes up over ground that would hide the stone. */
  function cast(px, py, yaw = 0, ease = 1, raise = 1) {
    const fx = Math.sin(yaw), fy = -Math.cos(yaw), rx = -fy, ry = fx, g = at(px, py) * k; let need = V.camH * raise;
    base = base === null ? g : base + clamp(g - base, -60, 60) * Math.min(1, ease * 3);
    for (let z = 12; z < V.z0 - 3; z += 2) for (let s = -3; s <= 3; s += 3) { const t = at(px + fx * (z - V.z0) + rx * s, py + fy * (z - V.z0) + ry * s) * k - g + 1.5; need = Math.max(need, t / (1 - z / V.z0)); }
    need = Math.min(need, 90); lift = lift ? lift + (need - lift) * (need > lift ? Math.min(1, ease * 2.5) : ease * 0.6) : need;
    const hz = base + lift, horizon = V.y0 - V.f * lift / V.z0; Object.assign(cam, { px, py, yaw, fx, fy, rx, ry, hz, horizon });
    mz.fill(0);
    for (let x = 0; x < SW; x++) {
      const s = (x + 0.5 - SW / 2) / V.f, dx = fx + rx * s, dy = fy + ry * s, ox = px - fx * V.z0, oy = py - fy * V.z0; let top = SH, z = 13, pz = z, ph = 0, first = true;
      while (z < V.far && top > 0) {
        const wx = ox + dx * z, wy = oy + dy * z;
        const out = Math.max(0, 1 - wx, 1 - wy, wx - N + 1, wy - N + 1);
        if (out < EDGE) {
          const h = out ? low + (at(wx, wy) - low) * (1 - out / EDGE) ** 2 : at(wx, wy), yi = Math.max(0, Math.ceil(horizon + V.f * (hz - h * k) / z));
          if (yi < top) {
            const span = top - yi, near = first || z - pz > 6; for (let r = top - 1; r >= yi; r--) { const t = near ? 1 : (top - r) / span, q = r * SW + x, zz = pz + (z - pz) * t; mx[q] = ox + dx * zz; my[q] = oy + dy * zz; mz[q] = zz; mh[q] = near ? h : ph + (h - ph) * t; }
            top = yi;
          }
          first = false; ph = h; pz = z;
        }
        z += 0.22 + z * 0.0062;
      }
    }
    return cam;
  }
  /** a map point, up cells above the ground: writes { x, y, s (pixels a cell), z } and says whether it is in front of the camera */
  function project(x, y, up = 0, out = {}) {
    const ax = x - cam.px, ay = y - cam.py, z = V.z0 + ax * cam.fx + ay * cam.fy; out.z = z; if (z < 9) return null;
    out.s = V.f / z; out.x = SW / 2 + (ax * cam.rx + ay * cam.ry) * out.s; out.y = cam.horizon + (cam.hz - at(x, y) * k - up) * out.s; return out;
  }
  return { reset, cast, project, at, mx, my, mz, mh, cam };
}
