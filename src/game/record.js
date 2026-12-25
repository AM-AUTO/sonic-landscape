/**
 * THE RECORD. The route that is rolled is cut into the sheet: sampled at 10 Hz as it happens, kept as a short
 * polyline on the progress, and played back when the gate is crossed. Pure JS, deterministic.
 *
 *   Recorder            .push(state) every sim step -> .samples [{t,x,y,z,elev,speed,spin,slip,cover,vz,form}]
 *                                                      .marks   [{t,x,y,kind,type,power}]
 *   playback(rec, s)    .at(u 0..1) -> {x,y,z,elev,speed,spin,slip,cover,vz,rot,heading,form,t,marksPassed}
 *   compactRoute(rec)   {dur, pts:[[x,y,elev]] (ints, at most 300), marks:[{i,x,y,kind,type,power}]}
 *   fromRoute(route)    a playable rec from the compact form
 *   RecordShow          the screen's clock: one track, or after the last all of them in turn
 *
 * spin is the spin rate (rad/s). Mark kinds: poi (type = POI type), land, skim, hit, gate.
 */
import { BALL_RADIUS, rotate } from './player.js';

export const SAMPLE_HZ = 10;
export const PLAYBACK_SECONDS = 14;
export const PLAYBACK_MAX = 28;       // the music may ask for longer, to hear its peak out
export const ALBUM_SECONDS = 28;      // all the sheets, one after another
export const ALBUM_TAIL = 4;          // then the held note
export const ALBUM_CUE_MAX = 90;      // with a finale to follow the screen waits for it, but never past this
export const RECORD_HOLD = 1.6;       // the finished sheet sits
export const ROUTE_POINTS = 300;
export const ROUTE_MARKS = 64;
const MAX_SAMPLES = 36000;            // an hour

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r2 = (v) => Math.round(v * 100) / 100;

export class Recorder {
  constructor() { this.samples = []; this.marks = []; this._next = 0; this.closed = false; }

  get duration() { const s = this.samples; return s.length ? s[s.length - 1].t - s[0].t : 0; }

  mark(t, x, y, kind, type, power) {
    if (this.marks.length < 600) this.marks.push({ t, x, y, kind, type, power: r2(clamp(power || 0, 0, 1)) });
  }

  sample(state) {
    const p = state.player;
    if (this.samples.length >= MAX_SAMPLES) this.samples.splice(0, 100);
    this.samples.push({
      t: state.t, x: p.x, y: p.y, z: p.z, elev: p.elevation, speed: p.speed, spin: p.spin.rate,
      slip: p.slip, cover: p.cover, vz: p.vz, form: state.form || 0,
    });
  }

  /** Call once after every sim step. Stops by itself when the gate is crossed. */
  push(state) {
    if (this.closed) return;
    const p = state.player, t = state.t;
    let end = false;
    for (const e of state.events) {
      switch (e.type) {
        case 'poi': if (e.full) this.mark(t, p.x, p.y, 'poi', e.poi.type, e.power); break;
        case 'land': if (e.impact >= 0.4 || e.airTime >= 0.7) this.mark(t, p.x, p.y, 'land', 'air', e.impact); break;
        case 'skim': this.mark(t, p.x, p.y, 'skim', 'water', e.speed / 18); break;
        case 'hit': if (e.impact >= 0.2) this.mark(t, p.x, p.y, 'hit', e.kind, e.impact); break;
        case 'level-complete': this.mark(t, p.x, p.y, 'gate', 'gate', 1); end = true; break;
        default: break;
      }
    }
    if (end || t >= this._next - 1e-9) { this.sample(state); this._next = t + 1 / SAMPLE_HZ; }
    if (end) this.closed = true;
  }
}

/** Slow in, steady, slow out: 0..1 -> 0..1. */
function ease(u) {
  const a = 0.14, v = 1 / (1 - a);                       // cruise speed
  if (u < a) return (v * u * u) / (2 * a);
  if (u > 1 - a) return 1 - (v * (1 - u) * (1 - u)) / (2 * a);
  return v * (u - a / 2);
}

/** A rec played in `seconds`: time-warped so the running is heard and the waiting is short. */
export function playback(rec, seconds = PLAYBACK_SECONDS) {
  const s = (rec && rec.samples) || [];
  const marks = (rec && rec.marks) || [];
  const n = s.length;
  if (!n) return { seconds, at: () => null };
  const cum = new Float64Array(n), heading = new Float32Array(n), rots = new Array(n);
  let R = [1, 0, 0, 0, 1, 0, 0, 0, 1], h = Math.PI / 2;
  rots[0] = R.slice();
  for (let i = 1; i < n; i++) {
    const a = s[i - 1], b = s[i], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    const dt = clamp(b.t - a.t, 0, 2);
    cum[i] = cum[i - 1] + dt * (0.15 + Math.min(1, b.speed / 8));
    if (d > 0.02) { h = Math.atan2(dy, dx); rotate(R, -dy / d, dx / d, 0, d / BALL_RADIUS); }
    heading[i] = h;
    rots[i] = R.slice();
  }
  heading[0] = n > 1 ? heading[1] : h;
  const total = cum[n - 1] || 1;
  return {
    seconds,
    at(u) {
      const target = ease(clamp(u, 0, 1)) * total;
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= target) lo = m; else hi = m; }
      const a = s[lo], b = s[hi];
      const k = cum[hi] > cum[lo] ? clamp((target - cum[lo]) / (cum[hi] - cum[lo]), 0, 1) : 1;
      const mix = (f) => a[f] + (b[f] - a[f]) * k;
      const t = u >= 1 ? s[n - 1].t : mix('t');
      const near = k < 0.5 ? a : b;
      let j = 0;
      while (j < marks.length && marks[j].t <= t + 1e-9) j++;
      return {
        t, x: mix('x'), y: mix('y'), z: mix('z'), elev: mix('elev'), speed: mix('speed'), spin: mix('spin'),
        slip: mix('slip'), cover: near.cover, vz: mix('vz'), form: near.form, heading: heading[hi],
        rot: rots[k < 0.5 ? lo : hi], marksPassed: marks.slice(0, j),
      };
    },
  };
}

/** The keepable form of a run: an even-in-time polyline and its loudest marks. */
export function compactRoute(rec, maxPoints = ROUTE_POINTS) {
  const s = rec.samples;
  if (!s.length) return { dur: 0, pts: [], marks: [] };
  const n = Math.max(2, Math.min(maxPoints, s.length));
  const t0 = s[0].t, dur = s[s.length - 1].t - t0;
  const pts = [];
  for (let i = 0, j = 0; i < n; i++) {
    const t = t0 + (dur * i) / (n - 1);
    while (j < s.length - 2 && s[j + 1].t < t) j++;
    const a = s[j], b = s[Math.min(s.length - 1, j + 1)];
    const k = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
    pts.push([Math.round(a.x + (b.x - a.x) * k), Math.round(a.y + (b.y - a.y) * k), Math.round(a.elev + (b.elev - a.elev) * k)]);
  }
  // the places and the gate always; then the hardest of the rest
  const keep = rec.marks.filter((m) => m.kind === 'poi' || m.kind === 'gate').slice(-ROUTE_MARKS);
  const rest = rec.marks.filter((m) => m.kind !== 'poi' && m.kind !== 'gate').sort((a, b) => b.power - a.power);
  const marks = keep.concat(rest.slice(0, Math.max(0, ROUTE_MARKS - keep.length))).sort((a, b) => a.t - b.t).map((m) => ({
    i: dur > 0 ? Math.round(((m.t - t0) / dur) * (n - 1)) : 0,
    x: Math.round(m.x), y: Math.round(m.y), kind: m.kind, type: m.type, power: m.power,
  }));
  return { dur: Math.round(dur), pts, marks };
}

/** Rebuild enough of a run from the compact form to play it. */
export function fromRoute(route) {
  const pts = (route && route.pts) || [];
  const n = pts.length;
  const rec = { samples: [], marks: [] };
  if (!n) return rec;
  const step = (route.dur || n / SAMPLE_HZ) / Math.max(1, n - 1);
  for (let i = 0; i < n; i++) {
    const [x, y, elev = 0] = pts[i];
    const q = pts[Math.max(0, i - 1)];
    const speed = i ? Math.hypot(x - q[0], y - q[1]) / step : 0;
    rec.samples.push({
      t: i * step, x, y, z: 0, elev, speed, spin: speed / BALL_RADIUS, slip: 0, cover: 0,
      vz: i ? (elev - (q[2] || 0)) / step : 0, form: 0,
    });
  }
  rec.marks = (route.marks || []).map((m) => ({ ...m, t: clamp(m.i || 0, 0, n - 1) * step }));
  return rec;
}

/** Drop anything that is not a sound route (saves are only data). */
export function cleanRoute(route) {
  if (!route || typeof route !== 'object' || !Array.isArray(route.pts)) return null;
  const pts = route.pts.filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .slice(0, ROUTE_POINTS).map((p) => [Math.round(p[0]), Math.round(p[1]), Math.round(Number.isFinite(p[2]) ? p[2] : 0)]);
  if (pts.length < 2) return null;
  const marks = (Array.isArray(route.marks) ? route.marks : [])
    .filter((m) => m && Number.isFinite(m.x) && Number.isFinite(m.y) && typeof m.kind === 'string')
    .slice(0, ROUTE_MARKS)
    .map((m) => ({ i: Math.round(Number(m.i) || 0), x: m.x, y: m.y, kind: m.kind, type: String(m.type || ''), power: Number(m.power) || 0 }));
  return { dur: Number.isFinite(route.dur) && route.dur > 0 ? route.dur : pts.length / SAMPLE_HZ, pts, marks };
}

/**
 * The record screen's clock. For one track: new RecordShow({ rec }). After the last: new RecordShow({ album:
 * [{ levelId, route }] }) plays every sheet in turn and then holds while the last note sounds.
 *
 * update(dt, skip, cue) -> { done, ui: {u, seconds, sample, rec, album?}, playback: {u, seconds, sample, marksPassed} }
 * In the album the screen's u runs over the sheets alone; the sound's u also covers the held note after them.
 * `cue` is what the finale's music is playing right now (audio.finaleCue()), or null. Once one has been heard the
 * album stays up until it falls silent again; if none ever comes (muted, blocked) the usual length stands.
 */
export class RecordShow {
  constructor({ rec = null, album = null, seconds = PLAYBACK_SECONDS } = {}) {
    this.rec = rec;
    this.album = album;
    this.t = 0;
    this.done = false;
    if (album) {
      this.plays = album.map((a) => (a.route ? playback(fromRoute(a.route), ALBUM_SECONDS / album.length) : null));
      this.seconds = ALBUM_SECONDS + ALBUM_TAIL;
    } else {
      const long = Number.isFinite(seconds) ? Math.min(PLAYBACK_MAX, Math.max(PLAYBACK_SECONDS, seconds)) : PLAYBACK_SECONDS;
      this.play = playback(rec, long);
      this.seconds = long;
    }
  }

  update(dt, skip = false, cue = null) {
    this.t += dt;
    if (this.album && cue) this.cued = true;
    const over = this.cued ? !cue || this.t >= ALBUM_CUE_MAX : this.t >= this.seconds + RECORD_HOLD;
    if (skip || over) this.done = true;
    const u = clamp(this.t / this.seconds, 0, 1);
    let sample, screenU = u;
    if (this.album) {
      screenU = clamp(this.t / ALBUM_SECONDS, 0, 1);
      const pos = screenU * this.album.length, i = Math.min(this.album.length - 1, Math.floor(pos));
      const s = this.plays[i] && this.plays[i].at(screenU >= 1 ? 1 : pos - i);
      sample = s ? { ...s, track: i, levelId: this.album[i].levelId } : { x: 0, y: 0, z: 0, elev: 0, speed: 0, spin: 0, slip: 0, cover: 0, vz: 0, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], heading: 0, form: 0, marksPassed: [], track: i, levelId: this.album[i].levelId };
    } else sample = this.play.at(u);
    const ui = { u: screenU, seconds: this.album ? ALBUM_SECONDS : this.seconds, sample, rec: this.rec };
    if (this.album) ui.album = this.album;
    return { done: this.done, ui, playback: { u, seconds: this.seconds, sample, marksPassed: sample ? sample.marksPassed : [] } };
  }
}
