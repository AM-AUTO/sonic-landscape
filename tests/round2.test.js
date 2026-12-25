// Round 2: ground instruments, help at the water, the HUD's needle, what is woken, the record, old saves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COVER } from '../src/world/codes.js';
import { LEVELS } from '../src/world/levels/index.js';
import { buildWorld, primeWorld } from '../src/world/terrain.js';
import { Ground } from '../src/game/features.js';
import { Recorder, RecordShow, playback, compactRoute, fromRoute, cleanRoute, PLAYBACK_SECONDS, ROUTE_POINTS } from '../src/game/record.js';
import { deserialize, serialize, normalizeProgress } from '../src/game/progression.js';
import { DT, IDLE, roll, makeTestWorld, mkGame, run, teleport, teleport2, fumble, wake } from './helpers/simworld.js';

const P = (type, x, y) => ({ id: type, type, x, y, name: type, hint: 'a hint for ' + type });

test('crossing a path, a burn and a wood edge is felt, once each, and a zone says its name', () => {
  const world = makeTestWorld({ coverFn: (x) => (x >= 90 && x < 100 ? COVER.WOOD : COVER.MOOR), streamFn: (x) => x === 70 });
  world.features.paths = [{ kind: 'path', points: [[55, 100], [55, 160]] }];
  world.zones = [{ id: 'glen', name: 'the glen', x: 80, y: 128, r: 8 }];
  const p = { x: 40, y: 128, vx: 10, vy: 0, speed: 10, elevation: 100, airborne: false, sunk: false };
  const ground = new Ground(world, p), ev = [];
  for (let t = 0; t < 8; t += DT) { p.x += p.vx * DT; ground.update(t, p, ev); }
  const what = ev.filter((e) => e.type === 'cross').map((e) => e.what);
  assert.equal(what.filter((w) => w === 'path').length, 1, what.join());
  assert.ok(what.includes('burn') && what.includes('woodedge'), what.join());
  const zone = ev.filter((e) => e.type === 'zone');
  assert.deepEqual(zone.map((z) => [z.id, z.name]), [['glen', 'the glen']]);
});

test('the gesture under way says what it needs and what it has', () => {
  const g = mkGame({ pois: [P('cairn', 100, 128)], spawn: { x: 40, y: 128 } });
  teleport(g, 92, 128, 5, 0);
  run(g, roll(1), 0.2);
  const s = g.state.gesture;
  assert.ok(s && s.kind === 'strike', JSON.stringify(s));
  assert.ok(s.need > 5 && s.have > 3 && s.unit === 'speed', JSON.stringify(s));
});

test('what is woken stays on the books', () => {
  const g = mkGame({ pois: [P('cairn', 100, 128), P('stone', 160, 128)], spawn: { x: 60, y: 128 } });
  assert.deepEqual(g.state.awake, []);
  wake(g, 'cairn');
  wake(g, 'stone');
  assert.deepEqual(g.state.awake.map((a) => [a.poiId, a.type]), [['cairn', 'cairn'], ['stone', 'stone']]);
});

test('water helps after misses: a slower stone will skip', () => {
  const g = mkGame({ pois: [P('lochan', 100, 128)], spawn: { x: 40, y: 128 } });
  g.world.level = { index: 3 };
  const before = g.pois.skimHelp().length;
  g.pois.ps[0].misses = 2;
  const help = g.pois.skimHelp();
  assert.equal(before, 0);
  assert.ok(help.length === 1 && help[0].speed < 4, JSON.stringify(help));
  g.world.level = { index: 0 };
  g.pois.ps[0].misses = 0;
  assert.ok(g.pois.skimHelp()[0].lift > 6, 'the first track throws a stone across from the start');
});

/** A short made-up run: east, then north, with a full POI and the gate. */
function madeRun() {
  const rec = new Recorder();
  const state = { t: 0, form: 0, events: [], player: { x: 20, y: 30, z: 0, elevation: 100, speed: 8, spin: { rate: 14 }, slip: 0, cover: 0, vz: 0 } };
  for (let i = 0; i <= 600; i++) {
    state.t = i * DT;
    const p = state.player;
    if (i < 300) p.x += 8 * DT; else p.y += 8 * DT;
    state.events = i === 200 ? [{ type: 'poi', full: true, power: 0.8, poi: { type: 'cairn' } }] : i === 600 ? [{ type: 'level-complete' }] : [];
    rec.push(state);
  }
  return rec;
}

test('the recorder samples at ten a second, marks the places and stops at the gate', () => {
  const rec = madeRun();
  assert.ok(rec.closed && Math.abs(rec.samples.length - 101) <= 2, 'samples ' + rec.samples.length);
  assert.deepEqual(rec.marks.map((m) => [m.kind, m.type]), [['poi', 'cairn'], ['gate', 'gate']]);
});

test('playback runs from the start to the gate in the time given, and passes the marks in order', () => {
  const rec = madeRun(), pb = playback(rec);
  assert.equal(pb.seconds, PLAYBACK_SECONDS);
  const a = pb.at(0), mid = pb.at(0.5), z = pb.at(1);
  assert.ok(Math.abs(a.x - rec.samples[0].x) < 0.01 && Math.abs(z.y - rec.samples.at(-1).y) < 0.01);
  assert.equal(a.marksPassed.length, 0);
  assert.equal(z.marksPassed.length, 2);
  assert.ok(mid.x > a.x && mid.rot.length === 9 && Number.isFinite(mid.heading));
  for (let u = 0; u <= 1; u += 0.01) for (const k of ['x', 'y', 'z', 'elev', 'speed', 'spin', 'slip', 'vz']) assert.ok(Number.isFinite(pb.at(u)[k]), k);
});

test('a route is kept small and whole, and comes back playable', () => {
  const rec = madeRun();
  const route = compactRoute(rec);
  assert.ok(route.pts.length <= ROUTE_POINTS && route.pts.length > 50);
  assert.ok(route.pts.every((q) => q.every(Number.isInteger)));
  const back = fromRoute(JSON.parse(JSON.stringify(route)));
  const end = playback(back, 3).at(1);
  assert.ok(Math.abs(end.x - rec.samples.at(-1).x) <= 1 && Math.abs(end.y - rec.samples.at(-1).y) <= 1);
  assert.equal(end.marksPassed.length, 2);
  assert.equal(cleanRoute({ pts: 'no' }), null);
  assert.equal(cleanRoute(null), null);
});

test('the record screen clock: one track, then the whole album with its held note', () => {
  const one = new RecordShow({ rec: madeRun() });
  let r = one.update(1);
  assert.ok(!r.done && r.ui.u > 0 && r.ui.u < 0.1 && r.playback.sample);
  assert.ok(one.update(0.1, true).done, 'it can be skipped');
  const route = compactRoute(madeRun());
  const all = new RecordShow({ album: LEVELS.map((l, i) => ({ levelId: l.id, route: i === 2 ? null : route })) });
  assert.equal(all.seconds, 32);
  // with a finale to follow, the album stays up for as long as it is being played, and ends when it falls silent
  const heard = new RecordShow({ album: LEVELS.map((l) => ({ levelId: l.id, route })) });
  for (let t = 0; t < 49; t += 0.5) assert.ok(!heard.update(0.5, false, t < 1.5 ? null : { part: 'late', p: 0 }).done, 'still playing at ' + t);
  assert.ok(heard.update(0.1, false, null).done, 'the last chord has rung out');
  assert.ok(new RecordShow({ album: [{ levelId: LEVELS[0].id, route }] }).update(1, true, { part: 'home' }).done, 'skippable');
  const ids = new Set();
  for (let t = 0; t < 28; t += 0.5) ids.add(all.update(0.5).ui.sample.levelId);
  assert.equal(ids.size, 8);
  r = all.update(1);
  assert.ok(!r.done && r.ui.u === 1 && r.playback.u < 1, 'the last note is still sounding');
});

test('routes are saved with progress; old saves load, and open what now follows', () => {
  const route = compactRoute(madeRun());
  const p = deserialize(serialize({ unlocked: ['corryvreckan'], completed: [], fragments: [], notes: [], routes: { corryvreckan: route, nowhere: route } }), LEVELS);
  assert.deepEqual(Object.keys(p.routes), ['corryvreckan']);
  assert.equal(p.routes.corryvreckan.pts.length, route.pts.length);
  // a save from the old order: three tracks done, Rannoch opened as the fourth, and no routes at all
  const old = deserialize(JSON.stringify({ v: 1, unlocked: ['corryvreckan', 'cruachan', 'lyon', 'rannoch'], completed: ['corryvreckan', 'cruachan', 'lyon'], fragments: [], notes: [] }), LEVELS);
  assert.ok(old.unlocked.includes('cuillin') && old.unlocked.includes('rannoch'), old.unlocked.join());
  assert.ok(!old.unlocked.includes('coe'));
  assert.equal(old.routes, undefined);
  assert.deepEqual(normalizeProgress({}, LEVELS).unlocked, ['corryvreckan']);
});

test('a world built elsewhere is taken once, whole', () => {
  const def = LEVELS[1], w = buildWorld(def);
  const data = {};
  for (const [k, v] of Object.entries(w)) if (k !== 'level' && typeof v !== 'function') data[k] = v;
  primeWorld(def, structuredClone(data));
  const got = buildWorld(def);
  assert.equal(got.level, def);
  assert.equal(got.heightAt(101.3, 77.7), w.heightAt(101.3, 77.7));
  assert.equal(got.passable(5, 5), w.passable(5, 5));
  assert.notEqual(got.height, w.height);
  assert.notEqual(buildWorld(def).height, got.height);
});
