// Plays the glens with shots only (no leaning, no hopping), to prove the slingshot can finish them.
//   node tools/slinger.mjs [level index ...]      prints shots and seconds for each
import { LEVELS } from '../src/world/levels/index.js'; import { buildWorld } from '../src/world/terrain.js'; import { Game } from '../src/game/sim.js';
import { slingPath } from '../src/game/player.js'; import { centre, gestureOf } from '../src/game/pois.js'; import { dice } from '../src/audio/rack/voices.js';
const ids = LEVELS.map((l) => l.id), DT = 1 / 60;
export function play(li, { limit = 900, seed = 5, watch = null } = {}) {
  const g = new Game({ levels: LEVELS, buildWorld, progress: { unlocked: ids, completed: [], fragments: [], notes: [] } }); g.loadLevel(li); const rnd = dice(seed + li * 77), p = g.state.player, W = g.world, S = g.state; let t = 0, shots = 0; const log = [];
  const step = (o) => { g.step({ x: 0, y: 0, hop: false, grip: false, ...o }, DT); t += DT; if (watch) watch(g, o); for (const e of g.state.events) if (e.type === 'poi') log.push(`${t.toFixed(0)}s ${e.poi.id} ${e.full ? 'WOKE' : 'miss'}`); };
  const rest = (max, quiet = 1.5) => { for (let q = 0; q < max * 60; q++) { step({}); if (!p.airborne && !p.sunk && p.speed < quiet) break; } };
  const shoot = (h, k, hold = 0.5) => { for (let q = 0; q < hold * 60; q++) step({ draw: { hx: h[0], hy: h[1], power: k } }); step({ fire: { hx: h[0], hy: h[1], power: k } }); shots++; };
  const wet = (x, y) => { const c = W.coverAt(x, y); return c === 5 || c === 6; }, grav = (W.level.physics && W.level.physics.gravity) || 1;
  /** the shot whose arc ends nearest to where we want to be */
  const best = (tx, ty, score = () => 0) => { const base = Math.atan2(tx - p.x, -(ty - p.y)); let b = null; for (let a = -1.2; a <= 1.2; a += 0.12) for (let k = 0.05; k <= 1; k += 0.06) { const h = [Math.sin(base + a), -Math.cos(base + a)], q = slingPath(p, W, h[0], h[1], k, grav), e = q[q.length - 1], s = Math.hypot(e.x - tx, e.y - ty) + (W.passable(e.x | 0, e.y | 0) ? 0 : 9) + score(e) + rnd() * 1.5; if (!b || s < b.s) b = { s, h, k }; } return b; };
  const near = () => Math.hypot(p.x - T.x, p.y - T.y); let T = null; const awake = () => (S.awake || []).map((a) => a.type), chain = W.gate.chain;
  while (t < limit && !S.levelComplete) {
    const missing = chain.filter((k) => !awake().includes(k)); let poi = null;
    if (missing.length && !S.gateOpen) { poi = W.pois.filter((q) => missing.includes(q.type)).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]; T = centre(poi); } else T = { x: W.gate.x + (W.gate.w || 1) / 2, y: W.gate.y + (W.gate.h || 1) / 2 };
    const kind = poi ? gestureOf(poi) : 'gate', d = near();
    if (kind === 'gate') { if (!S.gateOpen && d < 25) { step({ grip: true }); continue; } const far = d > 25, m = d || 1; if (far) { const b = best(T.x, T.y); shoot(b.h, b.k); } else { const u = [(T.x - p.x) / m, (T.y - p.y) / m]; if (rnd() < 0.7) shoot(u, 0.14 + rnd() * 0.1); else { const b = best(T.x - u[0] * 3 + rnd() * 6 - 3, T.y - u[1] * 3 + rnd() * 6 - 3); shoot(b.h, b.k); } } rest(6); continue; }
    if (d > 16) { const b = best(T.x, T.y, (e) => (wet(e.x, e.y) ? 5 : 0)); shoot(b.h, b.k); rest(6); continue; }
    const u = [(T.x - p.x) / (d || 1), (T.y - p.y) / (d || 1)], wob = (rnd() - 0.5) * 0.5, turn = (a) => [u[0] * Math.cos(a) - u[1] * Math.sin(a), u[0] * Math.sin(a) + u[1] * Math.cos(a)];
    if (kind === 'strike' || kind === 'ring') { shoot(turn(wob * 0.5), rnd() < 0.7 ? 0.14 : 0.1); rest(3, 1); }
    else if (kind === 'orbit') { if (d < 3 || d > 9) { const b = best(T.x + rnd() * 10 - 5, T.y + rnd() * 10 - 5); shoot(b.h, b.k); rest(3); } else { shoot(turn((rnd() < 0.5 ? 1 : -1) * (0.7 + rnd() * 0.7)), 0.13 + 0.02 * rnd()); rest(7, 0.6); } }
    else if (kind === 'bide') { if (d > 2.4) { const b = best(T.x, T.y); shoot(b.h, b.k); rest(2, 2); } for (let q = 0; q < 170; q++) step({ draw: { hx: 0, hy: -1, power: 0.3 } }); }
    else if (kind === 'drop') { if (d > 2.4) { if (d < 5) shoot(u, 0.04 + rnd() * 0.05); else { const b = best(T.x, T.y); shoot(b.h, b.k); } for (let q = 0; q < 120; q++) step({ grip: near() < 2.2 }); } else { let b = null; for (let a = 0; a < 6.28; a += 0.2) { const h = [Math.sin(a), -Math.cos(a)], q = slingPath(p, W, h[0], h[1], 0.7, grav), e = q[q.length - 1], s = W.elevationAt ? W.elevationAt(e.x, e.y) : W.heightAt(e.x, e.y); if (!b || s < b.s) b = { s, h }; } shoot(b.h, 0.7); rest(8); } }
    else if (kind === 'skim') { if (d < 6) { shoot(turn(3.14 + wob), 0.45); rest(5); } else { const w = best(T.x, T.y); shoot([w.h[0], w.h[1]], rnd() < 0.5 ? 0.14 : w.k); rest(5); } }
    else { const b = best(T.x + rnd() * 12 - 6, T.y + rnd() * 12 - 6); shoot(b.h, b.k); rest(5); }
  }
  return { id: LEVELS[li].id, done: !!S.levelComplete, t, shots, awake: awake(), chain, gestures: chain.map((c) => gestureOf(W.pois.find((q) => q.type === c))), log };
}
if (process.argv[1].endsWith('slinger.mjs')) for (const i of process.argv.slice(2).map(Number)) { const r = play(i); console.log(r.id.padEnd(14), r.done ? 'FINISHED' : 'no', r.t.toFixed(0) + 's', r.shots + ' shots', r.chain.join('>'), r.gestures.join('/'), r.done ? '' : r.log.slice(-8).join(' | ')); }
