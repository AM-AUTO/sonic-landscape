// The eight gestures on synthetic ground, plus partials, cooldowns and resonance drain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COVER, RESONANCE_SECONDS, POI_TYPES, CELL_METERS } from '../src/world/codes.js';
import { GESTURES, NEED, FULL_COOLDOWN, DRAIN_MIN, centre } from '../src/game/pois.js';
import { DT, IDLE, GRIP, roll, mkGame, run, teleport, teleport2, wake, fumble, poiEvents, near, follow } from './helpers/simworld.js';

const P = (type, x, y, extra = {}) => ({ id: type, type, name: type, x, y, hint: 'a hint', ...extra });
const full = (evs, id) => poiEvents(evs).find((e) => e.full && e.poi.id === id);
const partial = (evs) => poiEvents(evs).filter((e) => !e.full);
const gestures = (evs, kind) => evs.filter((e) => e.type === 'gesture' && e.kind === kind);

test('every POI type has its own gesture', () => {
  assert.equal(new Set(POI_TYPES.map((t) => GESTURES[t])).size, 8);
  for (const t of POI_TYPES) assert.ok(NEED[GESTURES[t]], t);
});

test('arriving is not enough: parked beside them, nothing fires (bothy aside)', () => {
  const pois = ['cairn', 'trig', 'lochan', 'waterfall', 'stone', 'crag', 'summit'].map((t, i) => P(t, 40 + i * 25, 128));
  const g = mkGame({ pois, spawn: { x: 20, y: 128 } });
  const evs = [];
  for (const p of pois) { teleport(g, p.x + 2.5, p.y + 0.5); run(g, GRIP, 3, evs); }
  assert.equal(poiEvents(evs).filter((e) => e.full).length, 0);
});

test('strike: hit the cairn at pace (power grows with speed); a soft bump is a partial with a hint', () => {
  const mk = () => mkGame({ pois: [P('cairn', 100, 128)], spawn: { x: 60, y: 128 } });
  const hit = (v) => { const g = mk(); const evs = []; teleport(g, 96.5, 128.5, v, 0); run(g, IDLE, 0.9, evs); return { g, evs }; };
  const { g, evs } = hit(12);
  const e = full(evs, 'cairn');
  assert.ok(e, 'fired');
  assert.equal(e.gesture, 'strike');
  assert.ok(evs.some((q) => q.type === 'hit' && q.kind === 'cairn'));
  assert.ok(g.player.vx < 0 && g.player.x < 100, 'the cairn is solid: the stone comes off it');
  assert.ok(full(hit(19).evs, 'cairn').power > e.power);
  const soft = hit(5).evs;
  assert.equal(full(soft, 'cairn'), undefined);
  const pe = partial(soft)[0];
  assert.ok(pe.quality > 0.4 && pe.quality < 1);
  assert.equal(pe.hint, 'a hint');
  assert.deepEqual(pe.missing, ['gesture']);
});

test('bide: at rest within three cells for two seconds; progress is reported on the way', () => {
  const g = mkGame({ pois: [P('bothy', 100, 128)], spawn: { x: 60, y: 128 } });
  const evs = [];
  teleport(g, 98, 128.5);
  run(g, GRIP, 1, evs);
  assert.equal(full(evs, 'bothy'), undefined);
  assert.equal(g.state.gesture.kind, 'bide');
  assert.ok(g.state.gesture.progress > 0.4);
  run(g, GRIP, 1.3, evs);
  assert.ok(full(evs, 'bothy'));
  assert.ok(gestures(evs, 'bide').length >= 2);
  assert.equal(full(evs, 'bothy').note, 'note A');
});

test('ring: three bumps inside twelve seconds; the stane knocks you back', () => {
  const g = mkGame({ pois: [P('stone', 100, 128)], spawn: { x: 60, y: 128 } });
  const evs = [];
  teleport(g, 97.5, 128.5, 4, 0); run(g, IDLE, 0.8, evs);
  assert.ok(g.player.x < 99.5 && g.player.vx <= 0, 'knocked back');
  teleport2(g, 97.5, 128.5, 4, 0); run(g, IDLE, 0.8, evs);
  assert.equal(full(evs, 'stone'), undefined);
  assert.deepEqual(gestures(evs, 'ring').map((e) => e.n), [1, 2]);
  teleport2(g, 97.5, 128.5, 4, 0); run(g, IDLE, 0.8, evs);
  assert.ok(full(evs, 'stone'));
  // too slow about it: the count runs out
  const h = mkGame({ pois: [P('stone', 100, 128)], spawn: { x: 60, y: 128 } });
  const e2 = [];
  teleport(h, 97.5, 128.5, 4, 0); run(h, IDLE, 0.8, e2);
  run(h, GRIP, 13, e2);
  assert.equal(full(e2, 'stone'), undefined);
  assert.equal(partial(e2).length, 1);
});

test('orbit: once round the pillar; half way and away is a partial', () => {
  const g = mkGame({ pois: [P('trig', 100, 128)], spawn: { x: 60, y: 128 } });
  const evs = [];
  wake(g, 'trig', evs);
  assert.ok(full(evs, 'trig'), 'circled');
  const ns = gestures(evs, 'orbit').map((e) => e.n);
  assert.ok(ns.length >= 6 && ns.every((n, i) => !i || n >= ns[i - 1]), 'a note every 45°: ' + ns);
  // half a turn, then off
  const h = mkGame({ pois: [P('trig', 100, 128)], spawn: { x: 60, y: 128 } });
  const e2 = [];
  const c = centre({ x: 100, y: 128 });
  const half = [];
  for (let a = 1; a <= 5; a++) half.push({ x: c.x + Math.cos(Math.PI - a * 0.6) * 3.5, y: c.y - Math.sin(Math.PI - a * 0.6) * 3.5, radius: 1 });
  teleport(h, c.x - 3.5, c.y);
  follow(h, [...half, { x: 130, y: 100 }], 30, e2);
  assert.equal(full(e2, 'trig'), undefined);
  assert.equal(partial(e2).length, 1);
});

test('skim: two skips off the watter; one plop is a partial; on ice, slide across', () => {
  const water = (x) => (x >= 100 && x < 140 ? COVER.DEEP : COVER.PATH);
  // past the first track: its water alone throws slow stones across (tests/round2)
  const mk = (level = {}) => mkGame({ coverFn: water, pois: [P('lochan', 104, 128)], spawn: { x: 60, y: 128 } }, { index: 2, ...level });
  const g = mk(), evs = [];
  teleport(g, 95, 128.5, 15, 0); run(g, IDLE, 1.5, evs);
  assert.ok(full(evs, 'lochan'), 'skipped');
  assert.equal(full(evs, 'lochan').gesture, 'skim');
  const s = mk(), e2 = [];
  teleport(s, 99, 128.5, 3, 0); run(s, IDLE, 4, e2);
  assert.equal(full(e2, 'lochan'), undefined);
  assert.equal(partial(e2).length, 1);
  const i = mk({ physics: { ice: true } }), e3 = [];
  teleport(i, 97, 128.5, 9, 0); run(i, IDLE, 1.5, e3);
  assert.ok(full(e3, 'lochan'), 'crossed the ice');
  assert.ok(!e3.some((e) => e.type === 'sink'));
});

test('fall: air over the lip beside the linn; rolling by on the flat is not it', () => {
  const heightFn = (x) => (x < 100 ? 900 : Math.max(500, 900 - 45 * (x - 100)));
  const g = mkGame({ heightFn, pois: [P('waterfall', 102, 131)], spawn: { x: 60, y: 128 } });
  const evs = [];
  teleport(g, 96, 128.5, 14, 0);
  run(g, (s) => roll(1, 0, { hop: s.player.x > 98.5 && s.player.x < 104 }), 2, evs);
  assert.ok(evs.some((e) => e.type === 'land' && e.airTime >= NEED.fall.air), 'real air');
  assert.ok(full(evs, 'waterfall'), 'fell');
  const flat = mkGame({ pois: [P('waterfall', 102, 131)], spawn: { x: 60, y: 128 } });
  const e2 = [];
  teleport(flat, 96, 128.5, 12, 0); run(flat, roll(1), 2, e2);
  assert.equal(full(e2, 'waterfall'), undefined);
});

test('ricochet: come off the rock at a lick', () => {
  const coverFn = (x) => (x >= 104 && x < 108 ? COVER.CRAG : COVER.PATH);
  const mk = () => mkGame({ coverFn, pois: [P('crag', 102, 128)], spawn: { x: 60, y: 128 } });
  const g = mk(), evs = [];
  teleport(g, 99, 128.5, 13, 0); run(g, IDLE, 1, evs);
  assert.ok(full(evs, 'crag'));
  assert.ok(g.player.vx < 0);
  const s = mk(), e2 = [];
  teleport(s, 101, 128.5, 5, 0); run(s, IDLE, 1.5, e2);
  assert.equal(full(e2, 'crag'), undefined);
  assert.equal(partial(e2).length, 1);
});

test('drop: touch the top, then lose 120 m inside fourteen seconds', () => {
  const heightFn = (x, y) => Math.max(200, 800 - 0.45 * CELL_METERS * Math.abs(x - 100));
  const mk = () => mkGame({ heightFn, pois: [P('summit', 100, 128)], spawn: { x: 100, y: 128 }, contourInterval: 20 });
  const g = mk(), evs = [];
  run(g, IDLE, 0.3, evs);
  assert.ok(evs.some((e) => e.type === 'gesture' && e.kind === 'drop'), 'primed: the riser starts');
  assert.equal(g.state.gesture.primed, true);
  assert.equal(full(evs, 'summit'), undefined);
  run(g, roll(1), 8, evs);
  assert.ok(full(evs, 'summit'), 'dropped');
  // dawdle and it lapses
  const s = mk(), e2 = [];
  run(s, IDLE, 0.3, e2);
  run(s, roll(1, 0, { grip: true }), 1.5, e2);        // creep a little way off the top
  run(s, GRIP, 14, e2);
  assert.equal(full(e2, 'summit'), undefined);
  assert.equal(partial(e2).length, 1);
});

test('cooldowns: 20 s after a full, 6 s after a partial', () => {
  const g = mkGame({ pois: [P('cairn', 100, 128)], spawn: { x: 60, y: 128 } });
  const evs = [];
  wake(g, 'cairn', evs);
  assert.equal(poiEvents(evs).length, 1);
  wake(g, 'cairn', evs);
  assert.equal(poiEvents(evs).length, 1, 'still cooling');
  run(g, IDLE, FULL_COOLDOWN, evs);
  wake(g, 'cairn', evs);
  assert.equal(poiEvents(evs).length, 2);
  run(g, IDLE, FULL_COOLDOWN, evs);
  const e2 = [];
  fumble(g, 'cairn', e2);
  fumble(g, 'cairn', e2);
  assert.equal(partial(e2).length, 1);
  run(g, IDLE, 6, e2);
  fumble(g, 'cairn', e2);
  assert.equal(partial(e2).length, 2);
});

test('resonance drains at full rate at rest and a quarter rate rolling fast', () => {
  const g = mkGame({ pois: [P('cairn', 100, 128)], spawn: { x: 60, y: 128 } });
  const evs = [];
  wake(g, 'cairn', evs);
  teleport(g, 60, 100);
  const s0 = g.state.resonance[0].strength;
  run(g, IDLE, 9, evs);
  near(assert, (s0 - g.state.resonance[0].strength) * RESONANCE_SECONDS, 9, 0.2, 'at rest');
  const s1 = g.state.resonance[0].strength;
  for (let i = 0; i < 8; i++) { teleport(g, 20, 100, 14, 0); run(g, roll(1), 1, evs); assert.ok(g.player.speed > 8); }
  near(assert, (s1 - g.state.resonance[0].strength) * RESONANCE_SECONDS, 8 * DRAIN_MIN, 0.7, 'rolling');
});

test('state.form counts chain types woken and never goes down', () => {
  const g = mkGame({ pois: [P('cairn', 100, 128), P('stone', 140, 128), P('bothy', 180, 128)], spawn: { x: 60, y: 128 }, gate: { x: 300, y: 128, chain: ['cairn', 'stone'], name: 'G' } });
  assert.equal(g.state.form, 0);
  wake(g, 'cairn');
  assert.equal(g.state.form, 1);
  wake(g, 'bothy');
  assert.equal(g.state.form, 1, 'not in the chain');
  wake(g, 'stone');
  assert.equal(g.state.form, 2);
  assert.equal(g.state.gate.phase, 'opening');
  run(g, IDLE, RESONANCE_SECONDS + 5);
  assert.equal(g.state.form, 2);
  assert.equal(g.state.resonance.length, 1, 'one has dozed off, the other bides');
});
