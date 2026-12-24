// The rolling stone: rigid sphere on a heightfield.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COVER, MAP_SIZE, CELL_METERS } from '../src/world/codes.js';
import { Rng } from '../src/core/rng.js';
import { createPlayer, stepPlayer, settlePlayer, GRAVITY, VEX, MAX_SPEED } from '../src/game/player.js';
import { DT, IDLE, GRIP, roll, makeTestWorld, mkGame, run, teleport } from './helpers/simworld.js';

/** Step a bare stone over a world. */
function sim(world, x, y, { v = [0, 0], env = {}, input = IDLE, seconds = 1, each } = {}) {
  const p = createPlayer(x, y);
  settlePlayer(p, world);
  if (v[0] || v[1]) { p.vx = v[0]; p.vy = v[1]; p._sx = v[0]; p._sy = v[1]; p._asleep = false; }
  const events = [];
  const pass = (cx, cy) => world.coverAt(cx + 0.5, cy + 0.5) !== COVER.CRAG;
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    const out = [];
    stepPlayer(p, world, typeof input === 'function' ? input(t, p) : input, DT, pass, out, { ...env, t });
    for (const e of out) events.push({ ...e, t, x: p.x, y: p.y });
    if (each) each(p, t);
  }
  return { p, events };
}

const incline = (slope, cover = COVER.ROCK) => makeTestWorld({ heightFn: (x) => 9000 - CELL_METERS * slope * x, coverFn: () => cover });

test('a sphere rolling down an incline takes 5/7 of gravity along the slope', () => {
  const s = 0.2;
  const world = incline(s);
  let v1 = 0, v2 = 0;
  const { p } = sim(world, 40, 128, { v: [2, 0], seconds: 1.0, each: (q, t) => { if (Math.abs(t - 0.3) < DT / 2) v1 = q.vx; if (Math.abs(t - 0.8) < DT / 2) v2 = q.vx; } });
  const measured = (v2 - v1) / 0.5;
  const ideal = (5 / 7) * GRAVITY * VEX * s / (1 + s * s);
  // rolling resistance and drag take a little off the ideal; never more than ideal
  assert.ok(measured < ideal + 1e-6 && measured > ideal - 2.2, `acceleration ${measured.toFixed(2)}, analytic ${ideal.toFixed(2)}`);
  assert.ok(p.slip < 0.05, 'rolls without slipping, slip=' + p.slip);
});

test('leaning hard down a steep scree slope breaks the grip: it slips and the spin runs ahead', () => {
  let worst = 0, spun = false;
  sim(incline(2.2, COVER.SCREE), 40, 128, { v: [1, 0], input: roll(1), seconds: 0.6, each: (p) => {
    worst = Math.max(worst, p.slip);
    if (p.slip > 0.2 && Math.abs(p.spin.y * p.radius - p.vx) > 0.4) spun = true;
  } });
  assert.ok(worst > 0.35 && spun, 'slip=' + worst);
});

test('spin and rotation matrix follow the roll', () => {
  const { p, events } = sim(makeTestWorld({}), 40, 128, { input: roll(1), seconds: 2 });
  assert.ok(Math.abs(p.spin.y * p.radius - p.vx) < 0.5, `rolling: ω·R=${p.spin.y * p.radius} v=${p.vx}`);
  const R = p.rot;
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(Math.hypot(R[i * 3], R[i * 3 + 1], R[i * 3 + 2]) - 1) < 1e-3, 'orthonormal row ' + i);
  assert.ok(events.filter((e) => e.type === 'roll').length > 5);
});

test('energy never grows without input in a smooth bowl', () => {
  const world = makeTestWorld({ heightFn: (x, y) => 0.5 * ((x - 128) ** 2 + (y - 128) ** 2) * 0.4, coverFn: () => COVER.ROCK });
  const G = GRAVITY;
  // rolling solid sphere: KE = 7/10 v², PE = g·h (h in cells)
  const energy = (p) => 0.7 * (p.vx * p.vx + p.vy * p.vy) + G * (world.heightAt(p.x, p.y) * VEX / CELL_METERS);
  let e0 = null, worst = 0, last = null;
  sim(world, 100, 128, { v: [0, 3], seconds: 12, each: (p) => {
    const e = energy(p);
    if (e0 === null) e0 = e;
    worst = Math.max(worst, e - e0); last = e;
  } });
  assert.ok(worst < e0 * 0.02 + 1, `energy rose by ${worst.toFixed(2)} of ${e0.toFixed(1)}`);
  assert.ok(last < e0, 'and friction takes some');
});

test('lean on flat heather reaches ~7 cells/s in about two seconds and coasts for a few', () => {
  const world = makeTestWorld({ coverFn: () => COVER.MOOR });
  let at7 = null;
  sim(world, 20, 128, { input: roll(1), seconds: 4, each: (p, t) => { if (at7 === null && p.speed >= 7) at7 = t; } });
  assert.ok(at7 !== null && at7 > 1 && at7 < 2.6, 't to 7 = ' + at7);
  let stop = null;
  sim(world, 20, 128, { v: [7, 0], seconds: 8, each: (p, t) => { if (stop === null && p.speed < 0.3) stop = t; } });
  assert.ok(stop > 2.5 && stop < 5.5, 'coast ' + stop);
});

test('ground: path is fastest, bog drags, ice hardly grips', () => {
  const top = (c, physics) => sim(makeTestWorld({ coverFn: () => c }), 20, 128, { input: roll(1), seconds: 4, env: { physics } }).p.speed;
  const path = top(COVER.PATH), moor = top(COVER.MOOR), bog = top(COVER.BOG), snow = top(COVER.SNOW);
  assert.ok(path >= moor && moor > snow && snow > bog, JSON.stringify({ path, moor, snow, bog }));
  const ice = sim(makeTestWorld({ coverFn: () => COVER.DEEP }), 20, 128, { input: roll(1), seconds: 1.5, env: { physics: { ice: true } } }).p;
  assert.ok(!ice.sunk && ice.slip > 0.6 && ice.speed < 3, `ice: spins to get going, v=${ice.speed} slip=${ice.slip}`);
});

test('a long steep descent reaches 16–24 cells/s', () => {
  const { p } = sim(incline(0.6, COVER.MOOR), 20, 128, { input: roll(1), seconds: 6 });
  assert.ok(p.speed > 16 && p.speed < 24.5, 'v=' + p.speed);
  assert.ok(p.speed <= MAX_SPEED);
});

test('momentum is real: leaning sideways carves, it does not turn on a sixpence', () => {
  const world = makeTestWorld({ coverFn: () => COVER.PATH });
  const { p } = sim(world, 40, 128, { v: [10, 0], input: roll(0, 1), seconds: 0.5 });
  assert.ok(p.vx > 7, 'keeps going east: ' + p.vx);
  assert.ok(p.vy > 1 && p.vy < 7, 'bends south: ' + p.vy);
});

test('grip climbs any passable slope at about 2.2 cells/s and brakes hard', () => {
  for (const [slope, cover] of [[0.3, COVER.MOOR], [1.0, COVER.SCREE], [2.4, COVER.BOG], [1.5, COVER.SNOW]]) {
    const up = makeTestWorld({ heightFn: (x) => 100 + CELL_METERS * slope * x, coverFn: () => cover });
    const { p } = sim(up, 40, 128, { input: roll(1, 0, { grip: true }), seconds: 2 });
    assert.ok(p.vx > 2 && p.vx < 2.6, `slope ${slope}: ${p.vx}`);
  }
  const { p } = sim(makeTestWorld({}), 40, 128, { v: [14, 0], input: GRIP, seconds: 0.8 });
  assert.ok(p.speed < 0.1 && p.x - 40 < 5, `brake: v=${p.speed} d=${p.x - 40}`);
});

test('hop: ~0.4 s of air on a tap, more when held; a landing on the beat kicks', () => {
  const world = makeTestWorld({});
  const air = (held, beat) => {
    const { events, p } = sim(world, 40, 128, { v: [6, 0], seconds: 1.5, input: (t) => ({ x: 0, y: 0, grip: false, hop: t < held, beat }) });
    return { land: events.find((e) => e.type === 'land'), events, p };
  };
  const tap = air(0.02, 0.5), long = air(0.5, 0.5), beat = air(0.02, 0.03);
  assert.ok(tap.events.some((e) => e.type === 'hop') && tap.events.some((e) => e.type === 'air'));
  assert.ok(tap.land.airTime > 0.3 && tap.land.airTime < 0.5, 'tap ' + tap.land.airTime);
  assert.ok(long.land.airTime > tap.land.airTime + 0.1 && long.land.airTime < 0.8, 'held ' + long.land.airTime);
  assert.equal(tap.land.onBeat, false);
  assert.equal(beat.land.onBeat, true);
  assert.ok(beat.p.speed > tap.p.speed + 0.5, 'on-beat landing is faster');
});

test('a crest taken at speed launches the stone; taken slowly it does not', () => {
  const world = makeTestWorld({ heightFn: (x) => (x < 100 ? 100 + 16 * x : 100 + 1600 - 40 * (x - 100)), coverFn: () => COVER.PATH });
  const fast = sim(world, 92, 128, { v: [22, 0], seconds: 2.5 });
  const land = fast.events.find((e) => e.type === 'land');
  assert.ok(fast.events.some((e) => e.type === 'air'), 'air event');
  assert.ok(land && land.airTime > 0.45 && land.airTime < 1.6, 'airtime ' + (land && land.airTime));
  assert.ok(land.impact > 0 && land.impact <= 1);
  const slow = sim(world, 98, 128, { v: [4, 0], seconds: 2 });
  assert.ok(!slow.events.some((e) => e.type === 'air'), 'no air at a crawl');
});

test('crag bounce: restitution off the wall normal, glancing blows keep their run', () => {
  const world = makeTestWorld({ coverFn: (x) => (x >= 100 && x < 104 ? COVER.CRAG : COVER.PATH) });
  const head = sim(world, 96, 128.5, { v: [12, 0], seconds: 0.5 });
  const hit = head.events.find((e) => e.type === 'hit' && e.kind === 'crag');
  assert.ok(hit && hit.impact > 0.4, 'hit ' + JSON.stringify(hit));
  assert.ok(head.p.vx < -2.5 && head.p.vx > -9, 'rebounds: ' + head.p.vx);
  assert.ok(Math.abs(head.p.vy) < 0.3);
  const glance = sim(world, 98.5, 100, { v: [4, 12], seconds: 0.6 });
  assert.ok(glance.p.vy > 7 && glance.p.vx < 0, `glance: ${glance.p.vx}, ${glance.p.vy}`);
});

test('collision: walls hold at any speed; map edges bounce softly', () => {
  const g = mkGame({ coverFn: (x) => (x === 100 ? COVER.CRAG : COVER.PATH), heightFn: (x) => 9000 - 80 * x, spawn: { x: 80, y: 128 } });
  for (let i = 0; i < 600; i++) { g.step(roll(1), DT); assert.ok(g.player.x < 100, 'tunnelled at ' + i); }
  const e = mkGame({ spawn: { x: 5, y: 5 } });
  for (let i = 0; i < 300; i++) e.step(roll(-1, -1), DT);
  assert.ok(e.player.x >= 0.3 && e.player.y >= 0.3);
  for (let i = 0; i < 1800; i++) e.step(roll(1, 1), DT);
  assert.ok(e.player.x <= MAP_SIZE - 0.3 && e.player.y <= MAP_SIZE - 0.3);
});

test('deep water: fast and flat it skims, losing speed; slow it sinks and is washed ashore', () => {
  const world = makeTestWorld({ coverFn: (x) => (x >= 100 && x < 130 ? COVER.DEEP : COVER.PATH) });
  const fast = sim(world, 96, 128, { v: [16, 0], seconds: 5 });
  const skims = fast.events.filter((e) => e.type === 'skim');
  assert.ok(skims.length >= 3, 'skips ' + skims.length);
  skims.forEach((e, i) => { assert.equal(e.n, i + 1); if (i) assert.ok(e.speed < skims[i - 1].speed * 0.9); });
  assert.ok(fast.events.some((e) => e.type === 'sink') && fast.events.some((e) => e.type === 'float'));
  assert.ok(!fast.p.sunk && world.coverAt(fast.p.x, fast.p.y) !== COVER.DEEP, 'ashore');
  const slow = sim(world, 99, 128, { v: [3, 0], seconds: 4 });
  assert.equal(slow.events.filter((e) => e.type === 'skim').length, 0);
  const sink = slow.events.find((e) => e.type === 'sink'), float = slow.events.find((e) => e.type === 'float');
  assert.ok(sink && float && float.t - sink.t < 2.6, 'washed ashore in ~2.5 s');
});

test('level twists: wind shoves, the whirl turns, magnet bends, current carries, ice holds', () => {
  const flat = makeTestWorld({ coverFn: () => COVER.PATH });
  const w = sim(flat, 100, 128, { v: [8, 0], env: { physics: { wind: { x: 0, y: 3, gust: 0 } } }, seconds: 1 }).p;
  assert.ok(w.vy > 0.5, 'wind ' + w.vy);
  const m = sim(flat, 100, 128, { v: [8, 0], env: { physics: { magnet: [{ x: 104, y: 128, r: 20, strength: 1.5 }] } }, seconds: 0.8 }).p;
  assert.ok(Math.abs(m.vy) > 1, 'magnet bends heading: ' + m.vy);
  const sea = makeTestWorld({ coverFn: () => COVER.DEEP });
  const wh = sim(sea, 140, 128, { v: [0, 9], env: { physics: { whirl: { x: 128, y: 128, r: 40, strength: 14 } } }, seconds: 0.8 });
  assert.ok(wh.p.vx < -1, 'pulled round and in: ' + wh.p.vx);
  const burn = makeTestWorld({ heightFn: (x) => 3000 - 4 * x, streamFn: (x, y) => y === 128, coverFn: () => COVER.SHALLOW });
  const still = sim(burn, 100, 128.5, { v: [1, 0], seconds: 1.5 }).p;
  const carried = sim(burn, 100, 128.5, { v: [1, 0], env: { physics: { current: 8 } }, seconds: 1.5 }).p;
  assert.ok(carried.x > still.x + 2, `current: ${carried.x} vs ${still.x}`);
  const ice = sim(sea, 60, 128, { v: [8, 0], env: { physics: { ice: true } }, seconds: 3 }).p;
  assert.ok(!ice.sunk && ice.speed > 5.5, 'slides on: ' + ice.speed);
});

test('a slow stone beds in on a gentle hillside and stays there', () => {
  const g = mkGame({ heightFn: (x) => 3000 + 1.5 * x, coverFn: () => COVER.MOOR, spawn: { x: 128, y: 128 } });
  run(g, IDLE, 3);
  assert.ok(g.player.speed < 0.05 && !g.player.moving);
  assert.ok(g.player.still > 2);
});

test('events keep up at speed: no contour line or grid line is missed', () => {
  const g = mkGame({ heightFn: (x) => 30 * x, contourInterval: 1, spawn: { x: 20, y: 128 } });    // 30 lines per cell
  teleport(g, 20.5, 128, -25, 0);
  const from = g.player.contourIndex, evs = [];
  run(g, IDLE, 0.5, evs);
  const ce = evs.filter((e) => e.type === 'contour');
  assert.equal(ce.length, from - g.player.contourIndex);
  assert.ok(ce.length > 100);
  for (let i = 1; i < ce.length; i++) assert.equal(ce[i].index, ce[i - 1].index - 1);
  for (const e of ce) assert.equal(e.major, e.index % 5 === 0);
  const h = mkGame({ spawn: { x: 20, y: 20 } });
  teleport(h, 20, 20, 29, 0);
  const ge = [];
  run(h, roll(1), 4, ge);
  const lines = ge.filter((e) => e.type === 'grid' && e.axis === 'x').map((e) => e.line);
  assert.ok(lines.length >= 3);
  lines.forEach((l, i) => assert.equal(l, i + 1));
});

test('random input on rough ground: no NaN, never inside rock, bounded, never stuck', () => {
  const noise = (x, y) => 400 + 120 * Math.sin(x * 0.05) * Math.cos(y * 0.07) + 40 * Math.sin(x * 0.31 + y * 0.17);
  const cov = (x, y) => {
    const v = (Math.sin(x * 0.13) + Math.cos(y * 0.11) + Math.sin((x + y) * 0.21));
    if (v > 2.2) return COVER.CRAG; if (v > 1.7) return COVER.SCREE; if (v > 1.2) return COVER.SHALLOW;
    if (v < -2) return COVER.DEEP; if (v < -1.5) return COVER.BOG; if (v < -1) return COVER.WOOD; if (v < -0.4) return COVER.SNOW; return COVER.MOOR;
  };
  const g = mkGame({ heightFn: noise, coverFn: cov, spawn: { x: 128, y: 128 } });
  const rng = new Rng(42);
  let inp = IDLE, mark = { x: 128, y: 128 }, stuck = 0, worst = 0;
  for (let i = 0; i < 12000; i++) {
    if (i % 90 === 0) inp = roll(rng.range(-1.2, 1.2), rng.range(-1.2, 1.2), { hop: rng.chance(0.2), grip: rng.chance(0.1) });
    g.step(inp, DT);
    const p = g.player;
    for (const k of ['x', 'y', 'vx', 'vy', 'speed', 'elevation', 'vz', 'slope', 'heading', 'z', 'slip', 'airTime']) assert.ok(Number.isFinite(p[k]), `${k} @${i}`);
    assert.ok(p.speed <= MAX_SPEED + 1e-6);
    assert.ok(p.x >= 0 && p.x < MAP_SIZE && p.y >= 0 && p.y < MAP_SIZE);
    assert.notEqual(g.world.coverAt(p.x, p.y), COVER.CRAG, 'inside rock @' + i);
    if (i % 300 === 299) {                                     // every 5 s the stone must have gone somewhere
      const moved = Math.hypot(p.x - mark.x, p.y - mark.y);
      stuck = moved < 0.5 ? stuck + 1 : 0; worst = Math.max(worst, stuck);
      mark = { x: p.x, y: p.y };
    }
  }
  assert.ok(worst < 3, 'stuck for ' + worst * 5 + ' s');
});

test('determinism: identical inputs give identical states', () => {
  const mk = () => mkGame({
    heightFn: (x, y) => 300 + 80 * Math.sin(x * 0.04) + 60 * Math.cos(y * 0.05),
    coverFn: (x, y) => ((x * 7 + y * 13) % 11 === 0 ? COVER.BOG : COVER.MOOR),
    spawn: { x: 90, y: 128 },
  });
  const a = mk(), b = mk();
  const rng = new Rng(7);
  const snaps = [[], []];
  let inp = IDLE;
  for (let i = 0; i < 3000; i++) {
    if (i % 25 === 0) inp = roll(rng.range(-1, 1), rng.range(-1, 1), { hop: rng.chance(0.3), grip: rng.chance(0.1) });
    for (const [k, g] of [a, b].entries()) {
      g.step(inp, DT);
      if (i % 50 === 0) snaps[k].push(JSON.stringify({ p: { ...g.state.player, _contact: null }, e: g.state.events.map((e) => e.type) }));
    }
  }
  assert.deepEqual(snaps[0], snaps[1]);
});

test('step is cheap (< 0.25 ms average), events are fresh, state has the contract shape', () => {
  const g = mkGame({ spawn: { x: 90, y: 128 } });
  const inp = roll(1, 0.2);
  for (let i = 0; i < 300; i++) g.step(inp, DT);
  teleport(g, 20, 128);
  const t0 = performance.now();
  for (let i = 0; i < 3000; i++) { g.step(inp, DT); if (g.player.x > 230) teleport(g, 20, 128); }
  const per = (performance.now() - t0) / 3000;
  assert.ok(per < 0.25, `step took ${per.toFixed(4)} ms`);
  const e1 = g.state.events; g.step(inp, DT);
  assert.notEqual(e1, g.state.events);
  const s = g.state;
  for (const k of ['t', 'dt', 'levelIndex', 'level', 'world', 'player', 'timeOfDay', 'phase', 'events', 'proximity', 'resonance', 'gateOpen', 'chainProgress', 'fragments', 'discovered', 'levelComplete', 'gesture', 'form']) assert.ok(k in s, 'missing ' + k);
  for (const k of ['x', 'y', 'vx', 'vy', 'speed', 'heading', 'elevation', 'vz', 'slope', 'cover', 'moving', 'still', 'running', 'resting', 'sliding', 'contourIndex', 'climb',
    'z', 'vzAir', 'airborne', 'airTime', 'spin', 'slip', 'rot', 'grip', 'radius']) assert.ok(k in s.player, 'missing player.' + k);
  assert.equal(s.player.running, false);
});
