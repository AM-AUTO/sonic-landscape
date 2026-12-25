// Sim rules around the stone: contours, gestures' consequences (resonance, chain, gate), knowledge,
// guidance, pathfinding, seasons. Physics is in physics.test.js, the gestures in gestures.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COVER, MAP_SIZE, DAY_SECONDS, RESONANCE_SECONDS, resonanceSeconds, seasonOf, dayPhase } from '../src/world/codes.js';
import { Game } from '../src/game/sim.js';
import { createPlayer } from '../src/game/player.js';
import { PoiSystem, centre } from '../src/game/pois.js';
import { serialize, deserialize, createProgress } from '../src/game/progression.js';
import { findPath, Autopilot, pathLength, planChainRoute, LEG_LIMIT } from '../src/game/autopilot.js';
import { computeSlope, assignCover } from '../src/world/landcover.js';
import { createNoise } from '../src/core/noise.js';
import { HINT } from '../src/text.js';
import {
  DT, IDLE, GRIP, roll, makeTestWorld, mkLevel, mkGame, run, teleport, follow, wake, fumble, poiEvents, near as nearIn,
} from './helpers/simworld.js';

const near = (a, b, tol, msg) => nearIn(assert, a, b, tol, msg);
const P = (type, id, x, y, extra = {}) => ({ id, type, name: id.toUpperCase(), x, y, ...extra });
const quiet = (g, s, evs) => { teleport(g, 20, 60); run(g, IDLE, s, evs); };

// ------------------------------------------------------------------ contours & grid
test('contour events: indices, direction, major flag (up and down)', () => {
  // 5 m per cell, interval 10 -> a contour every 2 cells; index (major) lines every 10 cells
  const g = mkGame({ heightFn: (x) => 5 * x, coverFn: () => COVER.PATH, spawn: { x: 20, y: 128 } });
  const up = [];
  run(g, roll(1, 0, { grip: true }), 9, up);
  const ce = up.filter((e) => e.type === 'contour');
  assert.ok(ce.length > 6);
  ce.forEach((e, i) => {
    assert.equal(e.dir, 1);
    if (i) assert.equal(e.index, ce[i - 1].index + 1);
    assert.equal(e.major, e.index % 5 === 0);
    assert.ok(Number.isFinite(e.elevation) && e.speed > 0);
    assert.ok(e.elevation >= e.index * 10 - 1e-6, 'crossed up past the line');
  });
  assert.ok(ce.some((e) => e.major) && ce.some((e) => !e.major));
  const top = g.player.contourIndex;
  const down = [];
  run(g, roll(-1, 0, { grip: true }), 9, down);
  const de = down.filter((e) => e.type === 'contour');
  assert.ok(de.length > 6);
  de.forEach((e, i) => {
    assert.equal(e.dir, -1);
    if (i === 0) assert.equal(e.index, top); // going down from i to i-1 crosses line i
    else assert.equal(e.index, de[i - 1].index - 1);
    assert.equal(e.major, e.index % 5 === 0);
    assert.ok(e.elevation < e.index * 10 + 1e-6, 'crossed down below the line');
  });
});

test('player.climb counts upward index crossings and resets on a downward one', () => {
  const g = mkGame({ heightFn: (x) => 10 * x, coverFn: () => COVER.PATH, spawn: { x: 20, y: 128 } }); // index line every 5 cells
  run(g, roll(1, 0, { grip: true }), 6);
  const c1 = g.player.climb;
  assert.ok(c1 >= 2, 'climb ' + c1);
  run(g, roll(-1, 0, { grip: true }), 6);
  assert.equal(g.player.climb, 0);
});

test('grid events: crossing 25-cell lines, major at multiples of 5', () => {
  const g = mkGame({ spawn: { x: 20, y: 20 } });
  const ex = [];
  teleport(g, 20, 20, 12, 0);
  run(g, roll(1), 16, ex);
  const gx = ex.filter((e) => e.type === 'grid' && e.axis === 'x');
  assert.deepEqual(gx.slice(0, 5).map((e) => e.line), [1, 2, 3, 4, 5]);
  assert.deepEqual(gx.slice(0, 5).map((e) => e.major), [false, false, false, false, true]);
  assert.equal(gx[0].gx, 1);
  assert.equal(gx[0].gy, 0);
  teleport(g, 130, 20, -12, 0);
  const back = [];
  run(g, roll(-1), 1, back);
  const bx = back.filter((e) => e.type === 'grid');
  assert.equal(bx[0].line, 5);                       // crossing back west over line 5
  assert.equal(bx[0].major, true);
  const ey = [];
  teleport(g, 100, 20, 0, 8);
  run(g, roll(0, 1), 3, ey);
  const gy = ey.filter((e) => e.type === 'grid' && e.axis === 'y');
  assert.ok(gy.length >= 1 && gy[0].line === 1 && gy[0].gy === 1);
});

test('shallow water splashes and the cover event names both grounds', () => {
  const g = mkGame({ coverFn: (x) => (x > 28 ? COVER.SHALLOW : COVER.PATH) });
  const evs = [];
  run(g, roll(1, 0, { grip: true }), 6, evs);                 // crawling in; at pace it would skip
  assert.ok(evs.some((e) => e.type === 'splash'));
  assert.ok(evs.some((e) => e.type === 'cover' && e.to === COVER.SHALLOW && e.from === COVER.PATH));
});

test('time of day advances 1/DAY_SECONDS per s, x8 while gripping at rest', () => {
  const g = mkGame({});
  const t0 = g.state.timeOfDay;
  run(g, IDLE, 10);
  near(g.state.timeOfDay - t0, 10 / DAY_SECONDS, 1e-6, 'plain');
  const t1 = g.state.timeOfDay;
  run(g, GRIP, 10);
  near(g.state.timeOfDay - t1, 80 / DAY_SECONDS, 1e-3, 'resting');
  assert.equal(g.player.resting, true);
  run(g, roll(1), 1);
  assert.equal(g.player.resting, false);
});

test('day counter: starts at 1, +1 each time timeOfDay wraps past 1, resets with the level', () => {
  const g = mkGame({});
  assert.equal(g.state.day, 1);
  run(g, IDLE, 5);
  assert.equal(g.state.day, 1);
  g.state.timeOfDay = 0.9999;
  run(g, IDLE, 0.2);
  assert.equal(g.state.day, 2);
  g.loadLevel(0);
  assert.equal(g.state.day, 1);
});

// ------------------------------------------------------------------ resonance, chain, gate

test('resonance strength decays 1→0 over RESONANCE_SECONDS of stillness, then resonance-end; retrigger refreshes', () => {
  const g = mkGame({ pois: [P('cairn', 'c', 100, 128)], spawn: { x: 60, y: 128 } });
  const evs = [];
  wake(g, 'c', evs);
  near(g.state.resonance[0].strength, 1, 0.02);
  quiet(g, RESONANCE_SECONDS / 2, evs);
  near(g.state.resonance[0].strength, 0.5, 0.02);
  wake(g, 'c', evs);
  near(g.state.resonance[0].strength, 1, 0.02);
  assert.equal(g.state.resonance.length, 1);
  quiet(g, RESONANCE_SECONDS + 1, evs);
  assert.equal(g.state.resonance.length, 0);
  const end = evs.filter((e) => e.type === 'resonance-end');
  assert.equal(end.length, 1);
  assert.equal(end[0].poiId, 'c'); assert.equal(end[0].poiType, 'cairn');
});

const two = () => ({
  pois: [P('cairn', 'a', 60, 128), P('stone', 'b', 100, 128)],
  spawn: { x: 30, y: 128 },
});

test('chain event when a second distinct type joins; not for refresh of the same one', () => {
  const g = mkGame(two());
  const evs = [];
  wake(g, 'a', evs);
  assert.equal(evs.filter((e) => e.type === 'chain').length, 0);
  wake(g, 'b', evs);
  const ch = evs.filter((e) => e.type === 'chain');
  assert.equal(ch.length, 1);
  assert.deepEqual(ch[0].types, ['cairn', 'stone']);
  quiet(g, 21, evs);
  wake(g, 'a', evs);
  assert.equal(evs.filter((e) => e.type === 'chain').length, 1);
});

const gateWorld = (chain) => ({ ...two(), gate: { x: 200, y: 128, chain, name: 'Gate', side: 'E' } });

test('gate opens only when ALL chain types resonate at once; latches; gate-open once', () => {
  const g = mkGame(threadWorld(['cairn', 'stone', 'bothy']));
  const evs = [];
  const lit = () => g.state.chainProgress.map((c) => c.resonating);
  wake(g, 'a', evs); wake(g, 'b', evs);
  assert.deepEqual(lit(), [true, true, false]);
  assert.equal(g.state.gateOpen, false);
  quiet(g, RESONANCE_SECONDS + 5, evs);              // the cairn, woken first, dozes off
  assert.deepEqual(lit(), [false, true, false]);
  wake(g, 'c', evs);
  assert.equal(g.state.gateOpen, false);
  assert.equal(evs.filter((e) => e.type === 'gate-open').length, 0);
  wake(g, 'a', evs);                                 // cairn again while the others ring
  assert.equal(g.state.gate.phase, 'opening', 'the whole chain starts it opening');
  assert.equal(g.state.gateOpen, false);
  quiet(g, g.state.gate.seconds + 0.1, evs);
  assert.equal(g.state.gateOpen, true);
  assert.equal(evs.filter((e) => e.type === 'gate-open').length, 1);
  quiet(g, 3 * RESONANCE_SECONDS, evs);              // they doze off one at a time: gate stays open (latch)
  assert.equal(g.state.gateOpen, true);
  assert.equal(lit().filter(Boolean).length, 1);
  assert.equal(evs.filter((e) => e.type === 'gate-open').length, 1);
});

test('when the time runs out only the key woken longest ago dozes off, and the last one awake stays awake', () => {
  const g = mkGame(threadWorld(['cairn', 'stone', 'bothy']));
  const evs = [];
  const ends = () => evs.filter((e) => e.type === 'resonance-end').map((e) => e.poiId);
  wake(g, 'a', evs);
  quiet(g, 2 * RESONANCE_SECONDS, evs);              // alone, it bides
  assert.deepEqual(ends(), []);
  assert.equal(g.state.chainProgress[0].remaining, RESONANCE_SECONDS);
  assert.equal(g.state.chainProgress[0].held, true);
  wake(g, 'b', evs); wake(g, 'c', evs);
  quiet(g, RESONANCE_SECONDS + 1, evs);
  assert.deepEqual(ends(), ['a']);
  assert.ok(g.state.resonance.every((r) => r.strength > 0.95), 'the others start afresh');
  quiet(g, RESONANCE_SECONDS, evs);
  assert.deepEqual(ends(), ['a', 'b']);
  quiet(g, 3 * RESONANCE_SECONDS, evs);
  assert.deepEqual(ends(), ['a', 'b']);
  assert.deepEqual(g.state.chainProgress.map((c) => c.resonating), [false, false, true]);
});

test('the arrows leave a high place be while there is an easier one of its kind', () => {
  const pois = [P('cairn', 'near', 60, 128), P('cairn', 'easy', 200, 128), P('stone', 'st', 30, 200)];
  pois[0].high = true;
  const g = mkGame({ pois, gate: { x: 300, y: 128, chain: ['cairn', 'stone'], name: 'G', side: 'E' }, spawn: { x: 40, y: 128 } });
  run(g, IDLE, 0.3);
  assert.equal(g.state.chainProgress[0].nearest.poiId, 'easy');
  wake(g, 'near');                                           // but it still counts for the key
  assert.equal(g.state.chainProgress[0].resonating, true);
  const only = mkGame({ pois: [pois[0]], gate: { x: 300, y: 128, chain: ['cairn'], name: 'G', side: 'E' }, spawn: { x: 40, y: 128 } });
  run(only, IDLE, 0.3);
  assert.equal(only.state.chainProgress[0].nearest.poiId, 'near', 'the only one there is');
});

test('a level may ask for longer than the least', () => {
  assert.equal(resonanceSeconds({}), RESONANCE_SECONDS);
  assert.equal(resonanceSeconds({ resonance: 40 }), RESONANCE_SECONDS);
  assert.equal(resonanceSeconds({ resonance: 310 }), 310);
});

test('closed gate is a wall; open gate -> level-complete within 2 cells; progression unlocks next', () => {
  const g = mkGame(gateWorld(['cairn', 'stone']));
  const evs = [];
  teleport(g, 190, 128.5);                           // closed: roll into the gate cell from the west; stays out
  for (let i = 0; i < 400; i++) { g.step(roll(1), DT); assert.ok(g.player.x < 200 - 0.3 + 1e-6, 'x=' + g.player.x); }
  assert.equal(g.state.levelComplete, false);
  assert.deepEqual(g.progress.unlocked, ['L0']);
  wake(g, 'a', evs); wake(g, 'b', evs);
  assert.equal(g.state.gate.phase, 'opening');
  teleport(g, 190, 128.5);                           // still opening: the stone cannot get in
  for (let i = 0; i < 400; i++) { g.step(roll(1), DT); assert.ok(Math.floor(g.player.x) !== 200 || Math.floor(g.player.y) !== 128, 'in at ' + g.player.x); }
  assert.equal(g.state.levelComplete, false);
  quiet(g, g.state.gate.seconds, evs);
  assert.equal(g.state.gateOpen, true);
  assert.equal(g.state.levelComplete, false);
  teleport(g, 180, 128.5);
  follow(g, [{ x: 200.5, y: 128.5, radius: 1 }], 40, evs);
  assert.equal(g.state.levelComplete, true);
  const lc = evs.filter((e) => e.type === 'level-complete');
  assert.equal(lc.length, 1); assert.equal(lc[0].levelId, 'L0');
  assert.deepEqual(g.progress.completed, ['L0']);
  assert.deepEqual(g.progress.fragments, ['L0']);
  assert.deepEqual(g.progress.unlocked, ['L0', 'L1']);
  assert.deepEqual(g.state.fragments, ['L0']);
  run(g, IDLE, 2, evs);
  assert.equal(evs.filter((e) => e.type === 'level-complete').length, 1);
});

test('progress: defaults, serialize/deserialize round trip, tolerant of garbage', () => {
  const levels = [{ id: 'a' }, { id: 'b' }];
  const p = createProgress(levels);
  assert.deepEqual(p, { unlocked: ['a'], completed: [], fragments: [], notes: [] });
  p.completed.push('a'); p.unlocked.push('b'); p.notes.push('hello');
  const q = deserialize(serialize(p), levels);
  assert.deepEqual(q, { unlocked: ['a', 'b'], completed: ['a'], fragments: [], notes: ['hello'] });
  assert.deepEqual(deserialize('not json{', levels), createProgress(levels));
  assert.deepEqual(deserialize('{"unlocked":["zzz"],"completed":5}', levels).unlocked, ['a']);
  const g = new Game({ levels, buildWorld: () => makeTestWorld({}) });
  assert.deepEqual(g.progress.unlocked, ['a']);
});

// ------------------------------------------------------------------ pathfinding / autopilot

test('findPath: routes around walls, never cuts corners, returns null when sealed', () => {
  const w = makeTestWorld({ coverFn: (x, y) => (x === 100 && y < 200 ? COVER.CRAG : COVER.MOOR) });
  const path = findPath(w, { x: 90.5, y: 100.5 }, { x: 110.5, y: 100.5 });
  assert.ok(path && path.length >= 3);
  assert.ok(pathLength(path) > 20 + 40, 'must detour around the wall, len=' + pathLength(path));
  // every segment keeps clear of impassable cells
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.1);
    for (let k = 0; k <= n; k++) assert.ok(w.passable(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n));
  }
  // diagonal gap between two crag cells that touch only at a corner: no corner cutting
  const d = makeTestWorld({ coverFn: (x, y) => (x === 50 && y === 50) || (x === 51 && y === 51) ? COVER.CRAG : COVER.MOOR });
  const dp = findPath(d, { x: 50.5, y: 51.5 }, { x: 51.5, y: 50.5 }, { smooth: false });
  assert.ok(dp && dp.length > 2, 'must go around, not squeeze through the diagonal');
  const sealed = makeTestWorld({ coverFn: (x, y) => (x >= 100 && x <= 101 ? COVER.CRAG : COVER.MOOR) });
  assert.equal(findPath(sealed, { x: 50.5, y: 50.5 }, { x: 150.5, y: 50.5 }), null);
});

test('findPath prefers paths over bog', () => {
  const w = makeTestWorld({ coverFn: (x, y) => (y === 100 && x > 50 && x < 150 ? COVER.BOG : y === 108 ? COVER.PATH : COVER.MOOR) });
  const p = findPath(w, { x: 40.5, y: 100.5 }, { x: 160.5, y: 100.5 });
  let bog = 0, tot = 0;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.5);
    for (let k = 0; k < n; k++) { tot++; if (w.coverAt(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n) === COVER.BOG) bog++; }
  }
  assert.ok(bog / tot < 0.15, `bog fraction ${bog / tot}`);
});

test('Autopilot: rolls round walls to a waypoint; gives up on the unreachable', () => {
  const g = mkGame({ coverFn: (x, y) => (x === 100 && y < 130 ? COVER.CRAG : COVER.MOOR), spawn: { x: 80.5, y: 100.5 } });
  const ap = follow(g, [{ x: 120.5, y: 100.5 }], 60);
  assert.ok(ap.done && !ap.failed.length);
  assert.ok(Math.hypot(g.player.x - 120.5, g.player.y - 100.5) < 2.5);
  const h = mkGame({ coverFn: (x) => (x >= 100 && x <= 101 ? COVER.CRAG : COVER.MOOR), spawn: { x: 80.5, y: 100.5 } });
  const a2 = follow(h, [{ x: 140.5, y: 100.5, limit: 5 }], 10);
  assert.ok(a2.done);
  assert.deepEqual(a2.failed, [0]);
});

test('PoiSystem is usable standalone (direct API)', () => {
  const w = makeTestWorld({ pois: [P('bothy', 'b', 10, 10)] });
  const ps = new PoiSystem(w);
  const p = createPlayer(10.5, 10.5);
  p.elevation = 100;
  const evs = [];
  for (let t = 0; t < 2.2; t += DT) ps.update(t, DT, p, evs);
  assert.equal(poiEvents(evs).length, 1);
  assert.equal(ps.isResonating('bothy'), true);
});

// ------------------------------------------------------------------ input mapper (DOM-free smoke test)

test('createInput: keys -> normalised state, edge-triggered actions; touch stick', async () => {
  const { createInput } = await import('../src/game/input.js');
  const root = new EventTarget();
  root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 });
  const input = createInput(root);
  const key = (type, code, extra = {}) => { const e = new Event(type); Object.assign(e, { code, repeat: false, preventDefault() {}, ...extra }); root.dispatchEvent(e); };
  const still = { x: 0, y: 0, hop: false, grip: false };
  key('keydown', 'KeyD'); key('keydown', 'KeyS');
  let s = input.state();
  near(Math.hypot(s.x, s.y), 1, 1e-9, 'diagonal normalised');
  assert.ok(s.x > 0 && s.y > 0);
  key('keydown', 'ShiftLeft'); key('keydown', 'Space');
  s = input.state();
  assert.equal(s.hop, true); assert.equal(s.grip, true);
  key('keyup', 'KeyD'); key('keyup', 'KeyS'); key('keyup', 'ShiftLeft'); key('keyup', 'Space');
  input.state();                                                        // a tap is latched for one read
  assert.deepEqual(input.state(), still);
  key('keydown', 'Space'); key('keyup', 'Space');
  assert.equal(input.state().hop, true, 'a quick tap between frames still hops');
  assert.equal(input.state().hop, false);
  input.consume();
  key('keydown', 'KeyM'); key('keydown', 'KeyL'); key('keydown', 'Escape'); key('keydown', 'Enter');
  const acts = input.consume();
  assert.deepEqual(acts.filter((a) => ['map', 'notes', 'pause', 'confirm'].includes(a)), ['map', 'notes', 'pause', 'confirm']);
  assert.deepEqual(input.consume(), []);
  const ptr = (type, x, y, id = 1) => { const e = new Event(type); Object.assign(e, { pointerType: 'touch', pointerId: id, clientX: x, clientY: y }); root.dispatchEvent(e); };
  ptr('pointerdown', 100, 450); ptr('pointermove', 100 + 56, 450);
  s = input.state();
  near(s.x, 1, 1e-6); near(s.y, 0, 1e-6);
  ptr('pointerup', 156, 450);
  assert.deepEqual(input.state(), still);
  input.dispose();
});

// ------------------------------------------------------------------ knowledge, guidance, trail

const oneLochan = () => ({ pois: [P('cairn', 'p', 100, 128, { hint: 'poetic' })], spawn: { x: 60, y: 128 } });

test('knowledge: heard/woken counts; track 0 tells the gesture on the first partial', () => {
  const g = mkGame(oneLochan());
  const evs = [];
  fumble(g, 'p', evs);
  const e1 = poiEvents(evs)[0];
  assert.equal(e1.full, false);
  assert.deepEqual(e1.missing, ['gesture']);
  assert.deepEqual(e1.plain, [HINT.strike]);
  assert.deepEqual(e1.learnedNow, ['strike']);
  assert.equal(e1.inChain, false); assert.equal(e1.keysTotal, 0); assert.equal(e1.keysSounding, 0);
  assert.deepEqual(g.state.knowledge.p, { heard: 1, woken: false, learned: ['strike'] });
  assert.equal(g.state.knowledge, g.progress.knowledge.L0);
  quiet(g, 6.5);
  const e2 = [];
  fumble(g, 'p', e2);
  assert.deepEqual(poiEvents(e2)[0].learnedNow, []);
  assert.equal(g.state.knowledge.p.heard, 2);
});

test('knowledge: other tracks show poetic hint first, plain text from the second partial', () => {
  const g = mkGame(oneLochan(), { index: 2 });
  const evs = [];
  fumble(g, 'p', evs);
  const e1 = poiEvents(evs)[0];
  assert.equal(e1.hint, 'poetic');
  assert.deepEqual(e1.plain, []); assert.deepEqual(e1.learnedNow, []);
  assert.deepEqual(g.state.knowledge.p, { heard: 1, woken: false, learned: [] });
  quiet(g, 6.5);
  const e2 = [];
  fumble(g, 'p', e2);
  const p2 = poiEvents(e2)[0];
  assert.deepEqual(p2.learnedNow, ['strike']);
  assert.deepEqual(p2.plain, [HINT.strike]);
  assert.equal(g.state.knowledge.p.heard, 2);
});

test('knowledge: full trigger sets woken and carries inChain / keysSounding / keysTotal', () => {
  const g = mkGame({ pois: [P('cairn', 'a', 60, 128), P('stone', 'x', 100, 128)], spawn: { x: 30, y: 128 }, gate: { x: 240, y: 128, chain: ['cairn', 'trig'], name: 'G', side: 'E' } });
  const evs = [];
  wake(g, 'a', evs);
  const a = poiEvents(evs)[0];
  assert.equal(a.full, true); assert.equal(a.inChain, true);
  assert.equal(a.keysTotal, 2); assert.equal(a.keysSounding, 1);
  assert.deepEqual(a.plain, []); assert.deepEqual(a.learnedNow, []);
  assert.equal(g.state.knowledge.a.woken, true);
  const e2 = [];
  wake(g, 'x', e2);
  const x = poiEvents(e2)[0];
  assert.equal(x.inChain, false); assert.equal(x.keysSounding, 1); assert.equal(x.keysTotal, 2);
});

test('knowledge persists: round trip, old saves without it, garbage is sanitised', () => {
  const levels = [{ id: 'a' }, { id: 'b' }];
  const p = createProgress(levels);
  p.knowledge = { a: { q: { heard: 2, woken: true, learned: ['bide', 'skim'] } } };
  const q = deserialize(serialize(p), levels);
  assert.deepEqual(q.knowledge, p.knowledge);
  const old = deserialize(JSON.stringify({ v: 1, unlocked: ['a'], completed: [], fragments: [], notes: ['n'] }), levels);
  assert.deepEqual(old.notes, ['n']);
  assert.ok(!old.knowledge || Object.keys(old.knowledge).length === 0);
  const g = new Game({ levels: [mkLevel('a', 0, {}), mkLevel('b', 1, {})], progress: old, buildWorld: (lv) => makeTestWorld(lv.world) });
  g.loadLevel(0);
  assert.deepEqual(g.state.knowledge, {});
  // garbage, including the walking game's condition names in an old save
  const bad = deserialize(JSON.stringify({ unlocked: ['a'], knowledge: { zzz: { x: {} }, a: { q: { heard: -3, woken: 'yes', learned: [1, 'bide', 'dwell'] }, r: 5 }, b: 7 } }), levels);
  assert.deepEqual(bad.knowledge, { a: { q: { heard: 0, woken: false, learned: ['bide'] } } });
  assert.doesNotThrow(() => deserialize(JSON.stringify({ knowledge: 'oops' }), levels));
  assert.doesNotThrow(() => deserialize(JSON.stringify({ knowledge: [1, 2] }), levels));
  const g2 = mkGame(oneLochan());
  fumble(g2, 'p');
  const back = deserialize(serialize(g2.progress), g2.levels);
  assert.deepEqual(back.knowledge.L0.p, { heard: 1, woken: false, learned: ['strike'] });
  const g3 = new Game({ levels: g2.levels, progress: back, buildWorld: (lv) => makeTestWorld(lv.world) });
  g3.loadLevel(0);
  assert.equal(g3.state.knowledge.p.heard, 1);
});

const bothyGuideWorld = () => ({
  pois: [
    P('bothy', 'bo', 100, 128),
    P('lochan', 'la', 60, 128),
    P('lochan', 'lb', 150, 128),
    P('cairn', 'cr', 100, 200),
  ],
  gate: { x: 240, y: 128, chain: ['lochan', 'cairn'], name: 'G', side: 'E' },
  spawn: { x: 30, y: 128 },
});
const visit = (g, evs) => { quiet(g, 20.5); wake(g, 'bo', evs); };

test('bothy-guide: targets the nearest un-woken POI of the first silent chain type, then moves on', () => {
  const g = mkGame(bothyGuideWorld());
  const evs = [];
  wake(g, 'bo', evs);
  const note = poiEvents(evs)[0];
  assert.equal(note.full, true); assert.equal(note.note, 'note A');
  const gd = evs.filter((e) => e.type === 'bothy-guide');
  assert.equal(gd.length, 1);
  assert.equal(gd[0].poi.id, 'bo'); assert.equal(gd[0].target.id, 'la');
  assert.equal(gd[0].key, 'skim');
  assert.equal(gd[0].text, 'A note preened tae the door: LA — ' + HINT.skim.charAt(0).toLowerCase() + HINT.skim.slice(1));
  assert.deepEqual(g.state.knowledge.la.learned, ['skim']);
  assert.ok(evs.indexOf(note) < evs.indexOf(gd[0]), 'poi event, then guide');
  const e2 = [];
  visit(g, e2);
  assert.equal(e2.filter((e) => e.type === 'bothy-guide')[0].target.id, 'lb');
  const e3 = [];
  visit(g, e3);
  assert.equal(e3.filter((e) => e.type === 'bothy-guide')[0].target.id, 'cr');
  const e4 = [];
  visit(g, e4);
  assert.equal(e4.filter((e) => e.type === 'bothy-guide').length, 0, 'nothing left to teach');
  assert.equal(poiEvents(e4).length, 1);
});

test('bothy-guide: skips woken POIs and resonating types', () => {
  const w = bothyGuideWorld();
  w.pois[1] = P('cairn', 'la', 60, 128);                     // a second cairn, woken first
  w.gate.chain = ['cairn', 'lochan'];
  const g = mkGame(w);
  const evs = [];
  wake(g, 'la', evs);
  wake(g, 'bo', evs);
  const gd = evs.filter((e) => e.type === 'bothy-guide');
  assert.equal(gd.length, 1);
  assert.equal(gd[0].target.id, 'lb');                       // cairn is sounding, so the lochan is next
});

test('bothy-near: once per bothy within 14 cells, never after it has fired', () => {
  const pois = [P('bothy', 'bo', 120, 128)];
  const g = mkGame({ pois, spawn: { x: 20, y: 128 } });
  const evs = [];
  run(g, IDLE, 0.2, evs);
  teleport(g, 100, 128); run(g, IDLE, 0.2, evs);       // 20 cells away
  assert.equal(evs.filter((e) => e.type === 'bothy-near').length, 0);
  teleport(g, 108, 128); run(g, IDLE, 0.2, evs);       // 12 cells
  const bn = evs.filter((e) => e.type === 'bothy-near');
  assert.equal(bn.length, 1); assert.equal(bn[0].poi.id, 'bo');
  teleport(g, 20, 128); run(g, IDLE, 0.2, evs);
  teleport(g, 108, 128); run(g, IDLE, 0.2, evs);
  assert.equal(evs.filter((e) => e.type === 'bothy-near').length, 1);
  // a bothy already woken (from a saved knowledge entry) never announces itself
  const prog = { unlocked: ['L0'], completed: [], fragments: [], notes: [], knowledge: { L0: { bo: { heard: 0, woken: true, learned: [] } } } };
  const g3 = new Game({ levels: [mkLevel('L0', 0, { pois, spawn: { x: 110, y: 128 } })], progress: prog, buildWorld: (lv) => makeTestWorld(lv.world) });
  g3.loadLevel(0);
  const e3 = [];
  run(g3, IDLE, 0.2, e3);
  assert.equal(e3.filter((e) => e.type === 'bothy-near').length, 0);
});

test('gate-near: within 10 cells; re-arms only after >20 cells away and 30 s', () => {
  const gate = { x: 240, y: 128, chain: ['cairn', 'lochan'], name: 'G', side: 'E' };
  const g = mkGame({ gate, spawn: { x: 20, y: 128 } });
  const evs = [];
  const count = () => evs.filter((e) => e.type === 'gate-near').length;
  run(g, IDLE, 0.2, evs);
  assert.equal(count(), 0);
  teleport(g, 232, 128); run(g, IDLE, 0.2, evs);
  assert.equal(count(), 1);
  const ev = evs.find((e) => e.type === 'gate-near');
  assert.deepEqual(ev.chain, ['cairn', 'lochan']); assert.equal(ev.open, false);
  run(g, IDLE, 2, evs);
  assert.equal(count(), 1);                              // still inside: no repeat
  teleport(g, 232, 128 - 15); run(g, IDLE, 1, evs);      // 15..17 cells: inside the dead band, never re-arms
  teleport(g, 232, 128); run(g, IDLE, 0.2, evs);
  assert.equal(count(), 1);
  teleport(g, 150, 128); run(g, IDLE, 5, evs);           // >20 away but < 30 s since the event
  teleport(g, 232, 128); run(g, IDLE, 0.2, evs);
  assert.equal(count(), 1);
  teleport(g, 150, 128); run(g, IDLE, 31, evs);          // far and long enough
  teleport(g, 232, 128); run(g, IDLE, 0.2, evs);
  assert.equal(count(), 2);
});

test('gate-near reports open=true once the key sounds', () => {
  const g = mkGame({ pois: [P('cairn', 'a', 235, 100)], gate: { x: 240, y: 128, chain: ['cairn'], name: 'G', side: 'E' }, spawn: { x: 200, y: 100 } });
  const evs = [];
  wake(g, 'a', evs);
  run(g, IDLE, g.state.gate.seconds + 0.1, evs);
  assert.equal(g.state.gateOpen, true);
  teleport(g, 236, 128); run(g, IDLE, 0.2, evs);
  assert.equal(evs.find((e) => e.type === 'gate-near').open, true);
});

test('chainProgress: count, nearest (dist/bearing), remaining', () => {
  const pois = [P('lochan', 'la', 60, 128), P('lochan', 'lb', 150, 128), P('cairn', 'cr', 20, 160), P('stone', 'st', 20, 220)];
  const g = mkGame({ pois, gate: { x: 240, y: 128, chain: ['lochan', 'cairn', 'waterfall', 'stone'], name: 'G', side: 'E' }, spawn: { x: 20, y: 128 } });
  run(g, IDLE, 0.05);
  let [lo, ca, wf] = g.state.chainProgress;
  assert.equal(lo.count, 2); assert.equal(ca.count, 1); assert.equal(wf.count, 0);
  assert.equal(lo.nearest.poiId, 'la'); assert.equal(lo.nearest.name, 'LA');
  near(lo.nearest.dist, 40, 0.01, 'dist'); near(lo.nearest.bearing, 0, 1e-9, 'bearing');
  assert.equal(lo.remaining, 0); assert.equal(wf.nearest, null);
  near(ca.nearest.dist, 32, 0.01); near(ca.nearest.bearing, Math.PI / 2, 1e-9);   // south = +y
  teleport(g, 148, 128); run(g, IDLE, 0.3);                  // nearest follows the stone (within ~10 steps)
  assert.equal(g.state.chainProgress[0].nearest.poiId, 'lb');
  wake(g, 'cr');
  ca = g.state.chainProgress[1];
  assert.equal(ca.resonating, true);
  near(ca.remaining, RESONANCE_SECONDS, 0.8, 'remaining');
  assert.equal(g.state.resonance[0].poiId, 'cr');
  wake(g, 'st');                                            // a second key, so the first can run down
  teleport(g, 20, 100);
  const r0 = g.state.chainProgress[1].remaining;
  run(g, IDLE, 30);
  near(g.state.chainProgress[1].remaining, r0 - 30, 0.5, 'remaining after 30s');
  run(g, IDLE, RESONANCE_SECONDS - 20);
  assert.equal(g.state.chainProgress[1].remaining, 0);
  assert.equal(g.state.chainProgress[1].resonating, false);
});

test('trail: first point is the spawn, points >= 1.5 cells apart, capped at 4000, same array', () => {
  const g = mkGame({});
  const tr = g.state.trail;
  assert.equal(tr.length, 1);
  near(tr[0].x, g.player.x, 1e-9); near(tr[0].y, g.player.y, 1e-9);
  run(g, IDLE, 1);
  assert.equal(tr.length, 1);                            // standing still adds nothing
  run(g, roll(1, 0, { grip: true }), 9);
  assert.ok(tr.length > 10 && tr.length < 30, 'trail length ' + tr.length);
  for (let i = 1; i < tr.length; i++) assert.ok(Math.hypot(tr[i].x - tr[i - 1].x, tr[i].y - tr[i - 1].y) >= 1.5 - 1e-9, 'spacing at ' + i);
  const lastBefore = tr[tr.length - 1];
  assert.ok(Math.hypot(g.player.x - lastBefore.x, g.player.y - lastBefore.y) < 1.5 + 0.2);
  // cap
  while (tr.length < 4000) tr.push({ x: 0, y: 0 });
  teleport(g, 30, 60);
  run(g, roll(1), 3);
  assert.ok(g.state.trail === tr && tr.length <= 4000, 'length ' + tr.length);
  const last = tr[tr.length - 1];
  assert.ok(Math.hypot(g.player.x - last.x, g.player.y - last.y) < 1.7);
  // a reload gives a fresh trail
  g.loadLevel(0);
  assert.equal(g.state.trail.length, 1);
});

// ------------------------------------------------------------------ the held thread (docs/LEVELS.md §2)

const threadWorld = (chain) => ({
  pois: [P('cairn', 'a', 60, 128), P('stone', 'b', 100, 128), P('bothy', 'c', 140, 128), P('cairn', 's', 60, 168)],
  gate: { x: 300, y: 128, chain, name: 'Gate', side: 'E' },
  spawn: { x: 30, y: 128 },
});

test('held thread: a chain artefact renews every sounding chain resonance; the poi event lists them', () => {
  const g = mkGame(threadWorld(['cairn', 'stone', 'bothy']));
  const evs = [];
  wake(g, 'a', evs);
  wake(g, 's', evs);                                         // a second cairn: still the one key, which bides
  quiet(g, 60, evs);
  assert.equal(g.state.resonance.find((r) => r.poiId === 'a').strength, 1, 'the last key awake does not run down');
  wake(g, 'b', evs);                                         // stone wakes: the cairns are renewed with it
  assert.deepEqual(poiEvents(evs).find((e) => e.poi.id === 'b').renewed.sort(), ['a', 's']);
  const ra = g.state.resonance.find((r) => r.poiId === 'a'), rb = g.state.resonance.find((r) => r.poiId === 'b');
  assert.equal(ra.t0, rb.t0, 'renewed at the same instant');
  assert.ok(ra.strength > 0.97, 'cairn strength back to ~1: ' + ra.strength);
  assert.equal(g.state.gateOpen, false);
  quiet(g, RESONANCE_SECONDS - 20, evs);                     // the whole chain now spans longer than one wake
  wake(g, 'c', evs);
  assert.ok(g.state.t > RESONANCE_SECONDS + 30, 't=' + g.state.t.toFixed(1));
  assert.equal(g.state.gate.phase, 'opening', 'all chain types ring together: the gate starts to open');
  assert.deepEqual(poiEvents(evs).find((e) => e.poi.id === 'c').renewed.sort(), ['a', 'b', 's']);
});

test('held thread: non-chain artefacts do not renew it; an expired link is not revived', () => {
  const g = mkGame(threadWorld(['cairn', 'stone', 'summit']));
  const evs = [];
  wake(g, 'a', evs); wake(g, 'b', evs);
  quiet(g, 50, evs);
  wake(g, 'c', evs);                                         // bothy: not in the chain
  assert.deepEqual(poiEvents(evs).find((e) => e.poi.id === 'c').renewed, []);
  const ra = g.state.resonance.find((r) => r.poiId === 'a');
  assert.ok(ra.strength < 1 - 45 / RESONANCE_SECONDS, 'cairn keeps decaying: ' + ra.strength);
  quiet(g, RESONANCE_SECONDS, evs);
  assert.equal(g.state.resonance.some((r) => r.poiId === 'a'), false);
  evs.length = 0;
  wake(g, 's', evs);
  assert.deepEqual(poiEvents(evs).find((e) => e.poi.id === 's').renewed, ['b']);
  assert.equal(g.state.resonance.some((r) => r.poiId === 'a'), false);
  assert.equal(g.state.gateOpen, false);
});

test('planner: nearest of each chain type, legs reported; the autopilot performs them and leaves', () => {
  const pois = [P('cairn', 'a', 60, 128), P('stone', 'b', 100, 128), P('bothy', 'c', 140, 128), P('cairn', 'far', 60, 340)];
  const g = mkGame({ pois, gate: { x: 200, y: 128, chain: ['cairn', 'stone', 'bothy'], name: 'Gate', side: 'E' }, spawn: { x: 20, y: 128 } });
  const route = planChainRoute(g.world, g.level);
  assert.deepEqual(route.warnings, []);
  assert.deepEqual(route.order, ['a', 'b', 'c']);
  assert.deepEqual(route.map((w) => w.gesture), ['strike', 'ring', 'bide', undefined]);
  assert.ok(route.estimate.leg <= LEG_LIMIT, 'leg ' + route.estimate.leg);
  assert.deepEqual(route.legs.map((l) => l.to), ['a', 'b', 'c', 'gate']);
  for (const l of route.legs) assert.ok(l.dist > 30 && l.time > 0, JSON.stringify(l));
  const evs = [];
  follow(g, route, 240, evs);
  assert.equal(g.state.levelComplete, true, 'completed');
  assert.deepEqual(poiEvents(evs).filter((e) => e.full).map((e) => e.poi.id), ['a', 'b', 'c']);
});

// ------------------------------------------------------------------ seasons (docs/LEVELS.md, codes.js helpers)

const LONG_NIGHT = { night: 0.7, dawn: 0.08, dusk: 0.08 };

test('season: phase boundaries follow the level season; state.season is exposed; no season = quarters', () => {
  const g = mkGame({}, { season: { ...LONG_NIGHT } });
  assert.deepEqual(g.state.season, seasonOf(g.level));
  near(g.state.season.night, 0.7, 1e-9);
  near(g.state.season.day, 0.14, 1e-9);
  const at = (game, tod) => { game.state.timeOfDay = tod; game.step(IDLE, 1e-6); return game.state.phase; };
  // bounds: dawn [0, .08), day [.08, .22), dusk [.22, .30), night [.30, 1)
  assert.equal(at(g, 0.05), 'dawn');
  assert.equal(at(g, 0.079), 'dawn');
  assert.equal(at(g, 0.081), 'day');
  assert.equal(at(g, 0.219), 'day');
  assert.equal(at(g, 0.221), 'dusk');
  assert.equal(at(g, 0.299), 'dusk');
  assert.equal(at(g, 0.301), 'night');
  assert.equal(at(g, 0.6), 'night');
  assert.equal(at(g, 0.999), 'night');
  // the same clock with no season: quarters, exactly as before
  const q = mkGame({});
  assert.deepEqual(q.state.season, { dawn: 0.25, day: 0.25, dusk: 0.25, night: 0.25 });
  assert.equal(at(q, 0.24), 'dawn');
  assert.equal(at(q, 0.3), 'day');
  assert.equal(at(q, 0.6), 'dusk');
  assert.equal(at(q, 0.8), 'night');
  near(q.state.timeOfDay, 0.8, 1e-6);
});

test('season: start time from season.startTime, then level.startTime, then 0.05', () => {
  near(mkGame({}, { season: { ...LONG_NIGHT, startTime: 0.4 }, startTime: 0.6 }).state.timeOfDay, 0.4, 1e-9);
  const g = mkGame({}, { season: { ...LONG_NIGHT, startTime: 0.4 } });
  assert.equal(g.state.phase, 'night');
  near(mkGame({}, { season: { ...LONG_NIGHT }, startTime: 0.6 }).state.timeOfDay, 0.6, 1e-9);
  near(mkGame({}, { season: { ...LONG_NIGHT } }).state.timeOfDay, 0.05, 1e-9);
});

test('season: level.season.snowline overrides cover.snowline in land cover', () => {
  const S = MAP_SIZE, N = S * S;
  const h = new Float32Array(N);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] = 200 + x * 2;   // 200..966 m, gentle (0.05)
  const slope = computeSlope(h);
  const water = new Uint8Array(N), acc = new Float32Array(N);
  const noise = createNoise(7);
  const snow = (params, season) => assignCover({ h: h.slice(), slope, water, acc, noise, params, season }).reduce((n, c) => n + (c === COVER.SNOW), 0);
  const base = { treeline: 0, woodDensity: 0, bogAmount: 0, rockline: 5000 };
  assert.equal(snow({ ...base, snowline: null }, null), 0);
  assert.equal(snow({ ...base, snowline: null }, { night: 0.6 }), 0, 'a season without a snowline changes nothing');
  const high = snow({ ...base, snowline: 850 }, null);
  const low = snow({ ...base, snowline: 850 }, { night: 0.6, snowline: 450 });
  const only = snow({ ...base, snowline: null }, { snowline: 450 });
  assert.ok(high > 0 && low > high * 2, `override lowers the snow line: ${high} -> ${low}`);
  assert.equal(only, low, 'season snowline alone is enough');
});
