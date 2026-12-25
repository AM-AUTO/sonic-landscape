/**
 * Round 4: the structures at play. Pure JS, deterministic. world.structures (world/structures.js) is fixed; what
 * the stone has done to them lives here and is saved.
 *
 *   const s = new Structures(world, saved)       saved: { [poiId]: {hits, broken, done} } (progress.structures[level])
 *   s.solids                                     colliders for stepPlayer (broken ones are marked down)
 *   s.state                                      state.structures: { [poiId]: {hits, broken, visit, done, inside} }
 *   s.update(t, dt, p, x0, y0, events) -> wakes  after the stone has moved; adds 'part' / 'structure' events
 *   s.timeScale(p)                               < 1 inside a room: the stone's time runs slow
 */
import { popStone } from './player.js';
import { COVER } from '../world/codes.js';

export const SLOW_TIME = 0.6;        // inside a room
export const KICK_SPEED = 10;        // a played place throws the stone out at least this fast …
export const KICK_MAX = 5;           // … by adding no more than this
const LEAVE_PAD = 3;                 // cells beyond the radius before a visit is over
const AGAIN = 0.6;                   // s before the same part sounds again

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Do the segments p0-p1 and q0-q1 cross? */
function crosses(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return false;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den, u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1;
}

export class Structures {
  constructor(world, saved = {}) {
    this.list = world.structures || [];
    this.saved = saved;
    this.state = {};
    this.solids = [];
    this._by = new Map();
    this._rails = [];
    this._skims = [];
    for (const s of this.list) {
      if (s.fx && s.fx.rails) this._rails.push(...s.fx.rails);
      if (s.fx && s.fx.skim) this._skims.push({ poiId: s.poiId, lift: 0, ...s.fx.skim });
    }
    this._run = this.list.map((s) => {
      const old = saved[s.poiId] || {};
      const st = {
        hits: Array.isArray(old.hits) ? old.hits.filter((i) => s.parts[i]) : [],
        broken: Array.isArray(old.broken) ? old.broken.filter((i) => s.parts[i] && s.parts[i].breakable) : [],
        visit: [], done: old.done === true, inside: false,
      };
      this.state[s.poiId] = st;
      const run = { s, st, woke: false, kicked: false, cool: new Float64Array(s.parts.length), in: new Uint8Array(s.parts.length) };
      this._by.set(s.poiId, run);
      for (const q of s.parts) {
        if (!q.solid) continue;
        const o = {
          x: q.x, y: q.y, r: q.r, e: q.e ?? 0.6, kick: q.kick || 0, h: q.z || 1.2,
          kind: q.face || q.standing || (q.kind === 'wall' ? 'wall' : s.type), poiId: s.poiId, part: q.id,
          breakable: !!q.breakable, down: st.broken.includes(q.id),
        };
        if (q.x2 !== undefined) { o.x2 = q.x2; o.y2 = q.y2; }
        this.solids.push(o);
      }
      return run;
    });
  }

  has(poiId) { return this._by.has(poiId); }

  /** Extra rail segments (the wire, the fin) for stepPlayer. */
  rails() { return this._rails; }

  /** Waters that throw a skipping stone their own way. */
  skims() { return this._skims; }

  /** What a place does to the stone besides standing in its way: swirl it, fling it, lift it. */
  _act(run, t, dt, p, events) {
    const fx = run.s.fx;
    if (!fx || p.sunk) return;
    const push = (ax, ay) => { p.vx += ax; p.vy += ay; p._sx += ax; p._sy += ay; p._asleep = false; p.speed = Math.hypot(p.vx, p.vy); };
    const w = fx.swirl;
    if (w) {
      const dx = p.x - w.x, dy = p.y - w.y, d = Math.hypot(dx, dy);
      if (d < w.r && d > 0.4 && !p.grip) {
        run.spun = (run.spun || 0) + dt;
        if (w.spiral) {
          // water that has hold of the stone: its way is bent round and steadily in, never braked
          const sp = Math.hypot(p.vx, p.vy);
          if (!run.flung && sp > 2 && (p.cover === COVER.DEEP || p.cover === COVER.SHALLOW)) {
            const tight = w.spiral + 0.5 * (1 - d / w.r);                 // the nearer the eye, the steeper in
            const ux = dx / d, uy = dy / d, cs = Math.cos(tight), sn = Math.sin(tight);
            const tx = -uy * w.dir * cs - ux * sn, ty = ux * w.dir * cs - uy * sn;
            const k = 1 - Math.exp(-14 * dt);
            let nx = p.vx / sp + (tx - p.vx / sp) * k, ny = p.vy / sp + (ty - p.vy / sp) * k;
            const n = Math.hypot(nx, ny) || 1, want = sp + (w.pace - sp) * (1 - Math.exp(-2 * dt));
            push((nx / n) * want - p.vx, (ny / n) * want - p.vy);
          }
        } else if (!(w.seconds && run.spun > w.seconds) && !run.flung) {
          const ux = dx / d, uy = dy / d, vt = (-uy * p.vx + ux * p.vy) * w.dir;
          const spin = vt < 14 ? w.tangent * dt * w.dir : 0;
          push(-uy * spin - ux * w.inward * dt, ux * spin - uy * w.inward * dt);
        }
      } else if (d > w.r + 2) { run.spun = 0; run.flung = false; }
    }
    const f = fx.fling;
    // no water keeps a stone for ever
    const fd = f ? Math.hypot(p.x - f.x, p.y - f.y) : Infinity;
    if (f && !run.flung && (fd < f.r || run.spun > f.after)) {
      run.flung = true;                                     // and thrown for the nearest shore
      const ux = Math.cos(f.dir), uy = Math.sin(f.dir);
      push(ux * f.speed - p.vx, uy * f.speed - p.vy);
      events.push({ type: 'structure', poiId: run.s.poiId, structure: run.s.type, form: run.s.form, phase: 'fling', n: run.st.visit.length });
    }
    const l = fx.lift;
    if (l) {
      const d = Math.hypot(p.x - l.x, p.y - l.y);
      if (d < l.r && !run.lifted && !p.airborne && p.speed > 2) {
        run.lifted = true;
        const k = l.boost / p.speed;
        push(p.vx * k, p.vy * k);
        popStone(p, l.vz, events);
        events.push({ type: 'structure', poiId: run.s.poiId, structure: run.s.type, form: run.s.form, phase: 'lift', n: run.st.visit.length });
      } else if (d > l.r + 3) run.lifted = false;
    }
  }

  timeScale(p) {
    for (const { s } of this._run) {
      if (s.form !== 'room' && s.form !== 'yew') continue;
      const dx = p.x - s.x, dy = p.y - s.y, c = Math.cos(s.heading), n = Math.sin(s.heading);
      if (Math.abs(dx * c + dy * n) < (s.w || 0) && Math.abs(-dx * n + dy * c) < (s.h || 0)) return SLOW_TIME;
    }
    return 1;
  }

  _part(run, q, speed, t, events, broke) {
    const { s, st } = run;
    if (t < run.cool[q.id]) return;
    run.cool[q.id] = t + AGAIN;
    if (!st.visit.includes(q.id)) st.visit.push(q.id);
    if (!st.hits.includes(q.id)) { st.hits.push(q.id); this._save(run); }
    if (broke && !st.broken.includes(q.id)) { st.broken.push(q.id); this._save(run); }
    events.push({
      type: 'part', poiId: s.poiId, structure: s.type, form: s.form, part: q.id, kind: q.kind, note: q.note,
      power: clamp01(speed / 16), n: st.visit.length, x: q.x, y: q.y, broke: !!broke,
    });
  }

  _save(run) {
    const { st } = run;
    this.saved[run.s.poiId] = { hits: st.hits, broken: st.broken, done: st.done };
  }

  update(t, dt, p, x0, y0, events) {
    const wakes = [];
    // what was struck this step
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type !== 'hit' || e.part === undefined) continue;
      const run = this._by.get(e.poiId);
      if (!run) continue;
      this._part(run, run.s.parts[e.part], e.speed, t, events, e.broke);
    }
    for (const run of this._run) {
      const { s, st } = run;
      const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy);
      if (d > s.r + LEAVE_PAD) {
        if (st.inside) {
          events.push({ type: 'structure', poiId: s.poiId, structure: s.type, form: s.form, phase: 'leave', n: st.visit.length });
          st.inside = false; st.visit = []; run.woke = false; run.kicked = false; run.spun = 0; run.flung = false; run.lifted = false;
        }
        continue;
      }
      if (!st.inside) {
        if (d > s.r && !st.visit.length) continue;
        st.inside = true;
        events.push({ type: 'structure', poiId: s.poiId, structure: s.type, form: s.form, phase: 'enter', n: 0 });
      }
      this._act(run, t, dt, p, events);
      // lines crossed, rings passed over: the parts that are not walls, and the pins already down
      const speed = p.speed;
      if (speed > 1.2) {
        for (const q of s.parts) {
          if (q.solid && !(q.breakable && st.broken.includes(q.id))) continue;
          if (q.x2 !== undefined) {
            if (crosses(x0, y0, p.x, p.y, q.x, q.y, q.x2, q.y2)) this._part(run, q, speed, t, events, false);
          } else {
            const inside = Math.hypot(p.x - q.x, p.y - q.y) < (q.solid ? 1.1 : q.r) && p.z < 5;
            if (inside && !run.in[q.id]) this._part(run, q, speed, t, events, false);
            run.in[q.id] = inside ? 1 : 0;
          }
        }
      }
      if (st.visit.length >= s.need) {
        if (!st.done) { st.done = true; this._save(run); events.push({ type: 'structure', poiId: s.poiId, structure: s.type, form: s.form, phase: 'done', n: st.visit.length }); }
        if (!run.woke) { run.woke = true; wakes.push({ poiId: s.poiId, power: clamp01(0.45 + speed / 25) }); }
      }
      // the way out throws: a played place does not let the stone dribble away
      if (!run.kicked && st.visit.length >= 2 && d > s.r * 0.85 && speed > 2.5 && speed < KICK_SPEED && !p.airborne && !p.grip && dx * p.vx + dy * p.vy > 0.5 * d * speed) {
        run.kicked = true;
        const k = Math.min(KICK_SPEED, speed + KICK_MAX) / speed;
        p.vx *= k; p.vy *= k; p._sx *= k; p._sy *= k; p.speed *= k;
      }
    }
    return wakes;
  }
}
