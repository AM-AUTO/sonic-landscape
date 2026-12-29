import test from 'node:test'; import assert from 'node:assert/strict';
import { LEVELS } from '../src/world/levels/index.js'; import { buildWorld } from '../src/world/terrain.js'; import { Game } from '../src/game/sim.js';
import { slingPath, slingShot, SLING_SPEED } from '../src/game/player.js'; import { createInput } from '../src/game/input.js';
const ids = LEVELS.map((l) => l.id), fresh = (i = 0) => { const g = new Game({ levels: LEVELS, buildWorld, progress: { unlocked: ids, completed: [], fragments: [], notes: [] } }); g.loadLevel(i); for (let q = 0; q < 60; q++) g.step(null, 1 / 60); return g; };
const fire = (g, hx, hy, power) => g.step({ x: 0, y: 0, fire: { hx, hy, power } }, 1 / 60);
const open = (g, power) => { let best = null; for (let a = 0; a < 6.28; a += 0.4) { const h = [Math.sin(a), -Math.cos(a)], path = slingPath(g.state.player, g.world, h[0], h[1], power), e = path[path.length - 1], c = g.world.coverAt(e.x, e.y); if (e.x > 20 && e.y > 20 && e.x < 364 && e.y < 364 && c < 3 && !best) best = { h, e }; } return best; };

test('a throw goes the way it is aimed and comes down where the arc says', () => {
  const g = fresh(), a = open(g, 0.6), p = g.state.player; assert.ok(a, 'somewhere to throw to'); fire(g, a.h[0], a.h[1], 0.6); assert.ok(p.airborne); assert.ok(p.vx * a.h[0] + p.vy * a.h[1] > 8);
  let n = 0; while (p.airborne && n++ < 400) g.step(null, 1 / 60); assert.ok(Math.hypot(p.x - a.e.x, p.y - a.e.y) < 5, `off by ${Math.hypot(p.x - a.e.x, p.y - a.e.y).toFixed(1)}`);
});
test('a harder pull goes further, a wee one stays on the ground', () => {
  const g = fresh(), p = g.state.player, r = (k) => slingShot(p, g.world, 0, -1, k); assert.equal(r(0.1).vz, 0); assert.ok(r(0.5).vz > 0 && -r(1).vy > -r(0.5).vy && r(1).vz > r(0.5).vz); assert.ok(-r(3).vy <= SLING_SPEED + 1e-9);
});
test('one more shot in the air, and no third until it has landed', () => {
  const g = fresh(), a = open(g, 1), p = g.state.player; fire(g, a.h[0], a.h[1], 1); for (let i = 0; i < 20; i++) g.step(null, 1 / 60); assert.ok(p.airborne);
  fire(g, a.h[0], a.h[1], 0.5); assert.ok(g.state.events.some((e) => e.type === 'sling' && e.air)); fire(g, -a.h[0], -a.h[1], 1); assert.ok(!g.state.events.some((e) => e.type === 'sling'));
});
test('holding the draw digs the stone in', () => { const g = fresh(), p = g.state.player; fire(g, 0, -1, 0.14); assert.ok(p.speed > 1); for (let i = 0; i < 150; i++) g.step({ x: 0, y: 0, draw: { hx: 0, hy: -1, power: 0.5 } }, 1 / 60); assert.ok(g.state.sling && p.speed < 1, `still doing ${p.speed}`); });
test('mouse: pull and let go fires once, a tap is a click, the other button lets it down', () => {
  const on = {}, root = { addEventListener: (k, f) => { on[k] = f; }, removeEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 600 }) }, i = createInput(root), ev = (x, y, o) => ({ pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y, ...o });
  on.pointerdown(ev(500, 300)); assert.equal(i.sling().down, false); on.pointermove(ev(500, 395)); const s = i.sling(); assert.ok(s.down && Math.abs(s.y - 0.5) < 0.01); on.pointerup(ev(500, 395, { type: 'pointerup' })); assert.ok(i.sling().fired); assert.ok(!i.sling().fired); assert.deepEqual(i.consume(), []);
  on.pointerdown(ev(500, 300)); on.pointerup(ev(501, 300, { type: 'pointerup' })); assert.deepEqual([...i.consume()], ['click']);
  on.pointerdown(ev(500, 300)); on.pointermove(ev(500, 395)); on.pointermove(ev(500, 395, { buttons: 3 })); on.pointerup(ev(500, 395, { type: 'pointerup' })); assert.ok(!i.sling().fired);
});
test('Corryvreckan can be finished with shots alone', async () => { const { play } = await import('../tools/slinger.mjs'); const r = play(0); assert.ok(r.done, r.log.slice(-6).join(' | ')); });
