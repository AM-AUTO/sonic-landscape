/**
 * Round 4: the structures at play. Pure JS, deterministic. world.structures (world/structures.js) is fixed; what
 * the stone has done to them lives here and is saved.
 *
 *   const s = new Structures(world, saved)       saved: { [poiId]: {hits, broken, done} } (progress.structures[level])
 *   s.solids                                     colliders for stepPlayer (broken ones are marked down)
 *   s.state                                      state.structures: { [poiId]: {hits, broken, visit, done, inside} }
 *   s.update(t, dt, p, x0, y0, events, input) -> wakes   after the stone has moved; adds 'part' / 'structure' events
 *
 * Everything built can be broken. Cairns and dykes go at a touch; house walls and rock faces take a hard blow or a few; standing
 * stones, pillars and the one-offs stand until their place has been played, then they can come down as well (TOUGH).
 * Broken parts still sound when they are rolled over. blast() is the shock of a landing or a power.
 * Cairns are skittles: a struck one topples the way it was hit and throws stones that fell the ones behind it a
 * beat later. Every 'part' event says who did it (`by`: 'stone' | 'cairn'; a felled cairn also has `from`, and
 * `dx`,`dy` = the way it goes over). The stone circle is a pinball table: it aims each rebound at another stone.
 *   s.timeScale(p)                               < 1 inside a room: the stone's time runs slow
 */
import { popStone } from './player.js';
import { dykesOf } from './loose.js';
import { COVER, LEVEL_BPM } from '../world/codes.js';

export const SLOW_TIME = 0.6;        // inside a room
export const KICK_SPEED = 10;        // a played place throws the stone out at least this fast …
export const KICK_MAX = 5;           // … by adding no more than this
const LEAVE_PAD = 3;                 // cells beyond the radius before a visit is over
const AGAIN = 0.6;                   // s before the same part sounds again
// skittles
const THROW_REACH = 12;              // cells a toppling cairn can throw a stone
const THROW_CONE = Math.cos(0.72);   // … within this of the way it fell
const THROW_TWO = 9;                 // cells/s: a blow this hard sends stones two ways at once
// the pinball ring
const PIN_HITS = 6;                  // rebounds it will give a visit before it lets the stone be
const RING = 7.3;                    // cells: the ring's radius at full size (world/structures.js)
const GAP_OFF = Math.PI / 9;         // from a stone to the middle of the gap beside it
const PIN_PACE = 8;                  // cells/s: the least it sends the stone back at

/** cells/s that fells a part at one blow; guard = only once its place is done */
export function toughOf(s, q) {
  if (!q.solid || q.breakable || s.form === 'yew') return null;
  if (s.oneOff) return { tough: 17, guard: true };
  if (s.type === 'bothy') return { tough: 9, guard: false };
  if (s.type === 'crag') return { tough: 14, guard: false };
  return { tough: s.type === 'trig' ? 17 : 13, guard: true };
}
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
    this.list = (world.structures || []).concat(dykesOf(world));
    this.saved = saved;
    this.state = {};
    this.solids = [];
    this._by = new Map();
    this._beat = 60 / ((world.level && LEVEL_BPM[world.level.id]) || 90);
    this._later = [];                  // parts about to go down: {due, run, id, dir, left, speed, by}
    this._falls = [];                  // cairns about to throw: {due, run, from, dx, dy, speed, left}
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
        broken: Array.isArray(old.broken) ? old.broken.filter((i) => s.parts[i] && s.parts[i].solid) : [],
        visit: [], done: old.done === true, inside: false,
      };
      this.state[s.poiId] = st;
      const run = { s, st, woke: false, kicked: false, pins: 0, via: null, cool: new Float64Array(s.parts.length), in: new Uint8Array(s.parts.length) };
      this._by.set(s.poiId, run);
      for (const q of s.parts) {
        if (!q.solid) continue;
        const o = {
          x: q.x, y: q.y, r: q.r, e: q.e ?? 0.6, kick: q.kick || 0, h: q.z || 1.2,
          kind: q.face || q.standing || (q.kind === 'wall' ? 'wall' : s.type), poiId: s.poiId, part: q.id,
          breakable: !!q.breakable, down: st.broken.includes(q.id), st, ...toughOf(s, q),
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

  _part(run, q, speed, t, events, broke, more) {
    const { s, st } = run;
    if (t < run.cool[q.id]) return;
    run.cool[q.id] = t + AGAIN;
    if ((st.inside || (more && more.by !== 'blast' && more.by !== 'dyke')) && !st.visit.includes(q.id)) st.visit.push(q.id);
    if (!st.hits.includes(q.id)) { st.hits.push(q.id); this._save(run); }
    if (broke && !st.broken.includes(q.id)) { st.broken.push(q.id); this._save(run); }
    events.push({
      type: 'part', poiId: s.poiId, structure: s.type, form: s.form, part: q.id, kind: q.kind, note: q.note,
      power: clamp01(speed / 16), n: st.visit.length, x: q.x, y: q.y, broke: !!broke, by: 'stone', ...more,
    });
  }

  _down(run, id) { for (const o of this.solids) if (o.st === run.st && o.part === id) { if (o.down) return false; o.down = true; return true; } return false; }

  /** A dyke with a stone out of it goes down both ways from there, a stone to a sixteenth. */
  _unravel(run, id, speed, t) { for (const dir of [-1, 1]) this._later.push({ due: t + this._beat / 4, run, id: id + dir, dir, left: Math.floor(speed / 1.4), speed, by: 'dyke' }); }

  _settle(t, events) {
    for (let i = 0; i < this._later.length; i++) {
      const f = this._later[i]; if (t < f.due) continue; this._later.splice(i--, 1);
      const q = f.run.s.parts[f.id]; if (!q || f.left <= 0 || !this._down(f.run, f.id)) continue;
      this._part(f.run, q, f.speed, t, events, true, { by: f.by });
      if (f.dir) this._later.push({ ...f, due: f.due + this._beat / 4, id: f.id + f.dir, left: f.left - 1, speed: Math.max(4, f.speed * 0.96) });
      else if (f.run.s.form === 'dyke') this._unravel(f.run, f.id, f.speed, t);
    }
  }

  /** A shock: everything breakable within r comes down, nearest first, in time with the track. */
  blast(x, y, r, force, t, events) {
    const near = [];
    for (const o of this.solids) {
      if (o.down || !(o.breakable || (o.tough && (!o.guard || o.st.done)))) continue;
      const d = Math.hypot((o.x2 === undefined ? o.x : (o.x + o.x2) / 2) - x, (o.y2 === undefined ? o.y : (o.y + o.y2) / 2) - y); if (d < r) near.push({ o, d });
    }
    near.sort((a, b) => a.d - b.d);
    near.forEach(({ o }, i) => { const run = this._by.get(o.poiId); if (run && !this._later.some((f) => f.run === run && f.id === o.part)) this._later.push({ due: t + (i * this._beat) / 4, run, id: o.part, dir: 0, left: 1, speed: 6 + 10 * force, by: 'blast' }); });
    this._settle(t, events); return near.length;
  }

  /** A cairn has been knocked over towards (dx, dy): it will throw its stones a beat from now. */
  _topple(run, q, dx, dy, speed, left, t) {
    const n = Math.hypot(dx, dy) || 1;
    if (left > 0) this._falls.push({ due: t + this._beat, run, from: q.id, dx: dx / n, dy: dy / n, speed, left });
  }

  /** The stones thrown this step, and what they fell. */
  _throw(t, events) {
    for (let i = 0; i < this._falls.length; i++) {
      const f = this._falls[i];
      if (t < f.due) continue;
      this._falls.splice(i--, 1);
      const { s, st } = f.run, a = s.parts[f.from];
      const reach = [];
      for (const q of s.parts) {
        if (!q.breakable || q.id === f.from || st.broken.includes(q.id)) continue;
        const dx = q.x - a.x, dy = q.y - a.y, d = Math.hypot(dx, dy);
        if (d > THROW_REACH * (s.scale || 1) || d < 0.1) continue;
        const along = (dx * f.dx + dy * f.dy) / d;
        if (along >= THROW_CONE) reach.push({ q, dx, dy, d, along });
      }
      reach.sort((p, q) => q.along - p.along || p.d - q.d);
      for (const hit of reach.slice(0, f.speed >= THROW_TWO ? 2 : 1)) {
        for (const o of this.solids) if (o.poiId === s.poiId && o.part === hit.q.id) o.down = true;
        const speed = f.speed * 0.85;
        this._part(f.run, hit.q, speed, t, events, true, { by: 'cairn', from: f.from, dx: +(hit.dx / hit.d).toFixed(3), dy: +(hit.dy / hit.d).toFixed(3) });
        this._topple(f.run, hit.q, hit.dx, hit.dy, speed, f.left - 1, t);
      }
    }
  }

  _falling(run) { return this._falls.some((f) => f.run === run); }

  _glance(run, p, q, pace, t) {
    const { s } = run;
    const at = Math.atan2(q.y - s.y, q.x - s.x);
    let off = Math.atan2(p.y - s.y, p.x - s.x) - at;
    if (off > Math.PI) off -= 2 * Math.PI; else if (off < -Math.PI) off += 2 * Math.PI;
    // out round the shoulder of the stone to the middle of the gap, then in (the turn is taken in update)
    const g = at + (off < 0 ? -1 : 1) * GAP_OFF, R = RING * (s.scale || 1) + 2.6;
    const via = { x: s.x + Math.cos(g) * R, y: s.y + Math.sin(g) * R, pace: Math.max(PIN_PACE, pace * 0.9), until: t + 0.9 };
    this._send(p, via.x - p.x, via.y - p.y, via.pace);
    run.via = via;
    run.pins++;
  }

  _send(p, dx, dy, speed) {
    const d = Math.hypot(dx, dy) || 1;
    p.vx = p._sx = (dx / d) * speed; p.vy = p._sy = (dy / d) * speed; p.speed = speed; p._asleep = false;
  }

  /** The ring sends the stone on to another stone: the next one it has not sounded, nearest its own line. */
  _aim(run, p, pace) {
    const { s, st } = run;
    const sp = Math.hypot(p.vx, p.vy) || 1, rx = p.x - s.x, ry = p.y - s.y, rd = Math.hypot(rx, ry) || 1;
    let best = null, bs = -Infinity;
    for (const q of s.parts) {
      const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy);
      if (d < 3 || (rd > 2 && -(dx * rx + dy * ry) / (d * rd) < 0.25)) continue;        // across the ring, not along it
      const score = (dx * p.vx + dy * p.vy) / (d * sp) + (st.visit.includes(q.id) ? 0 : 1.6);
      if (score > bs) { bs = score; best = { x: dx / d, y: dy / d }; }
    }
    if (!best) return;
    this._send(p, best.x, best.y, Math.max(PIN_PACE, Math.min(16, Math.max(sp, pace * 0.95))));
    run.pins++;
  }

  _save(run) {
    const { st } = run;
    this.saved[run.s.poiId] = { hits: st.hits, broken: st.broken, done: st.done };
  }

  /** Enough of a place played this visit: it is done (once, for good) and it wakes its landmark. */
  _finish(run, t, p, events, wakes) {
    const { s, st } = run;
    if (st.visit.length < s.need) return;
    if (!st.done) { st.done = true; this._save(run); events.push({ type: 'structure', poiId: s.poiId, structure: s.type, form: s.form, phase: 'done', n: st.visit.length }); }
    if (!run.woke) { run.woke = true; wakes.push({ poiId: s.poiId, power: clamp01(0.45 + p.speed / 25) }); }
  }

  update(t, dt, p, x0, y0, events, input) {
    const wakes = [];
    this._throw(t, events); this._settle(t, events);
    // what was struck this step
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type !== 'hit' || e.part === undefined) continue;
      const run = this._by.get(e.poiId);
      if (!run) continue;
      const q = run.s.parts[e.part];
      this._part(run, q, e.speed, t, events, e.broke, run.st.inside ? undefined : { by: 'stone' });
      if (e.broke && run.s.form === 'dyke') this._unravel(run, q.id, Math.max(e.speed, 4), t);
      if (e.broke && run.s.form === 'skittles') {
        // it goes over the way it was struck: away from where the stone came at it
        this._topple(run, q, q.x - x0, q.y - y0, e.speed, e.speed >= 12 ? 4 : e.speed >= 7 ? 3 : e.speed >= 4 ? 2 : 0, t);
      }
      if (run.s.form === 'circle' && e.speed > 3 && run.pins < PIN_HITS && !p.grip && !p.airborne) {
        // struck on an outer face: it glances in through the gap beside that stone instead of bouncing away
        if (Math.hypot(p.x - run.s.x, p.y - run.s.y) > RING * (run.s.scale || 1) + 0.3) this._glance(run, p, q, e.speed, t);
        else this._aim(run, p, e.speed);
      }
    }
    for (const run of this._run) {
      const { s, st } = run;
      const dx = p.x - s.x, dy = p.y - s.y, d = Math.hypot(dx, dy);
      if (d > s.r + LEAVE_PAD) {
        // a run of falling cairns is still this visit's, though the stone has gone on
        if (st.inside && this._falling(run)) { this._finish(run, t, p, events, wakes); continue; }
        if (st.inside) {
          events.push({ type: 'structure', poiId: s.poiId, structure: s.type, form: s.form, phase: 'leave', n: st.visit.length });
          st.inside = false; st.visit = []; run.woke = false; run.kicked = false; run.spun = 0; run.flung = false; run.lifted = false; run.pins = 0; run.via = null;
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
          if (q.solid && !st.broken.includes(q.id)) continue;
          if (q.x2 !== undefined) {
            if (crosses(x0, y0, p.x, p.y, q.x, q.y, q.x2, q.y2)) this._part(run, q, speed, t, events, false);
          } else {
            const inside = Math.hypot(p.x - q.x, p.y - q.y) < (q.solid ? 1.1 : q.r) && p.z < 5;
            if (inside && !run.in[q.id]) this._part(run, q, speed, t, events, false);
            run.in[q.id] = inside ? 1 : 0;
          }
        }
      }
      this._finish(run, t, p, events, wakes);
      if (run.via && (Math.hypot(p.x - run.via.x, p.y - run.via.y) < 1 || t > run.via.until)) {
        if (t <= run.via.until && !p.grip) this._send(p, s.x - p.x, s.y - p.y, run.via.pace);   // and in, for the middle stone
        run.via = null;
      }
      // the ring's rubber: a gap throws the stone back in, unless it is leaning out on purpose or has had its run
      if (s.form === 'circle' && run.pins > 0 && run.pins < PIN_HITS && !p.grip && !p.airborne) {
        const R = RING * (s.scale || 1), out = (dx * p.vx + dy * p.vy) / (d || 1);
        const lean = input ? (input.x * dx + input.y * dy) / (d || 1) : 0;
        if (d > R - 0.7 && d < R + 0.8 && out > 1 && !(lean > 0.5)) {
          const k = (1.9 * out) / (d || 1);
          p.vx -= k * dx; p.vy -= k * dy; p._sx = p.vx; p._sy = p.vy;
          this._aim(run, p, p.speed);
        }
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
