import test from 'node:test'; import assert from 'node:assert/strict';
import { LEVELS } from '../src/world/levels/index.js'; import { buildWorld } from '../src/world/terrain.js'; import { Game } from '../src/game/sim.js';
import { slingSpeed, SLING_SPEED } from '../src/game/player.js'; import { createInput } from '../src/game/input.js';
const ids = LEVELS.map((l) => l.id), fresh = (i = 0) => { const g = new Game({ levels: LEVELS, buildWorld, progress: { unlocked: ids, completed: [], fragments: [], notes: [] } }); g.loadLevel(i); for (let q = 0; q < 60; q++) g.step(null, 1 / 60); return g; };
const fire = (g, hx, hy, power) => g.step({ x: 0, y: 0, fire: { hx, hy, power } }, 1 / 60);

test('a push leaves along the ground, and goes where the line says', () => {
  for (const [x, y] of [[0, -1], [0.8, 0.6], [-0.6, 0.8]]) for (const k of [0.3, 1]) { const g = fresh(), p = g.state.player, path = g.foresee(x, y, k, 2.4); g.step({ x: 0, y: 0, fire: { hx: x, hy: y, power: k } }, 1 / 60); assert.ok(p.vzAir < 14, 'no kick upward'); for (let i = 1; i < Math.min(140, path.length * 3); i++) g.step(null, 1 / 60); const e = path[Math.min(46, path.length - 1)]; assert.ok(Math.hypot(p.x - e.x, p.y - e.y) < 3, `off by ${Math.hypot(p.x - e.x, p.y - e.y).toFixed(1)}`); }
});
test('looking ahead changes nothing', () => { const g = fresh(), a = JSON.stringify(g.state.player), s = JSON.stringify(g._env.solids); g.foresee(0.6, 0.8, 1, 8); assert.equal(JSON.stringify(g.state.player), a); assert.equal(JSON.stringify(g._env.solids), s); });
test('on the flat it never leaves the ground; off a drop it does', () => {
  const g = fresh(4), p = g.state.player; let flat = 0, lifted = 0; for (let a = 0; a < 6.28; a += 0.4) { const q = g.foresee(Math.sin(a), -Math.cos(a), 1, 1.5), climb = Math.max(...q.map((o) => g.world.heightAt(o.x, o.y))) - Math.min(...q.map((o) => g.world.heightAt(o.x, o.y))); if (climb < 12) { flat++; assert.ok(q.every((o) => o.z < 0.6)); } }
  const c = fresh(1); for (let a = 0; a < 6.28; a += 0.4) if (c.foresee(Math.sin(a), -Math.cos(a), 1, 6).some((o) => o.z > 1)) lifted++; assert.ok(flat && lifted, `${flat} ${lifted}`); assert.ok(p);
});
test('a harder pull is faster, up to a limit', () => { assert.ok(slingSpeed(0.2) < slingSpeed(0.6) && slingSpeed(0.6) < slingSpeed(1)); assert.equal(slingSpeed(3), SLING_SPEED); });
test('let go in the air, it waits for the ground', () => { const g = fresh(), p = g.state.player; g.step({ x: 0, y: 0, hop: true }, 1 / 60); for (let i = 0; i < 5; i++) g.step({ x: 0, y: 0, hop: true }, 1 / 60); assert.ok(p.airborne); fire(g, 0, -1, 0.5); assert.ok(!g.state.events.some((e) => e.type === 'sling')); let went = false; for (let i = 0; i < 80 && !went; i++) { g.step(null, 1 / 60); went = g.state.events.some((e) => e.type === 'sling'); } assert.ok(went); });
test('holding the draw digs the stone in', () => { const g = fresh(), p = g.state.player; fire(g, 0, -1, 0.14); assert.ok(p.speed > 1); for (let i = 0; i < 150; i++) g.step({ x: 0, y: 0, draw: { hx: 0, hy: -1, power: 0.5 } }, 1 / 60); assert.ok(g.state.sling && p.speed < 1, `still doing ${p.speed}`); });
test('mouse: pull and let go fires once, a tap is a click, the other button lets it down', () => {
  const on = {}, root = { addEventListener: (k, f) => { on[k] = f; }, removeEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 600 }) }, i = createInput(root), ev = (x, y, o) => ({ pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y, ...o });
  on.pointerdown(ev(500, 300)); assert.equal(i.sling().down, false); on.pointermove(ev(500, 395)); const s = i.sling(); assert.ok(s.down && Math.abs(s.y - 0.5) < 0.01); on.pointerup(ev(500, 395, { type: 'pointerup' })); assert.ok(i.sling().fired); assert.ok(!i.sling().fired); assert.deepEqual(i.consume(), []);
  on.pointerdown(ev(500, 300)); on.pointerup(ev(501, 300, { type: 'pointerup' })); assert.deepEqual([...i.consume()], ['click']);
  on.pointerdown(ev(500, 300)); on.pointermove(ev(500, 395)); on.pointermove(ev(500, 395, { buttons: 3 })); on.pointerup(ev(500, 395, { type: 'pointerup' })); assert.ok(!i.sling().fired);
});
test('Corryvreckan can be finished with shots alone', async () => { const { play } = await import('../tools/slinger.mjs'); const r = play(0); assert.ok(r.done, r.log.slice(-6).join(' | ')); });
