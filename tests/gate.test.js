// The gate opening (docs/CONTRACTS-V3.md, round 3): how long it takes, what it says, how it holds off an early stone,
// and how long the record then plays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COVER, LEVEL_BPM } from '../src/world/codes.js';
import { TRACKS } from '../src/audio/v3/tracks/index.js';
import { openingSeconds, GATE_CUSHION } from '../src/game/sim.js';
import { RecordShow, Recorder, PLAYBACK_SECONDS, PLAYBACK_MAX } from '../src/game/record.js';
import { DT, IDLE, roll, mkGame, run, teleport, wake } from './helpers/simworld.js';

const P = (type, id, x, y) => ({ id, type, name: id.toUpperCase(), x, y });
const world = () => ({
  pois: [P('cairn', 'a', 60, 128)], spawn: { x: 30, y: 128 }, coverFn: () => COVER.PATH,
  gate: { x: 200, y: 128, chain: ['cairn'], name: 'G', side: 'E' },
});

test('each sheet\'s tempo matches its record', () => {
  for (const [id, bpm] of Object.entries(LEVEL_BPM)) assert.equal(bpm, TRACKS[id].bpm, id);
});

test('opening lasts whole phrases, at least 14 s and at most 20', () => {
  for (const bpm of Object.values(LEVEL_BPM)) {
    const s = openingSeconds(bpm), bars = s / (240 / bpm);
    assert.ok(s >= 14 - 1e-9 && s <= 20 + 1e-9, `${bpm}: ${s}`);
    assert.ok(Math.abs(bars - Math.round(bars)) < 1e-9 && Math.round(bars) % 2 === 0, `${bpm}: ${bars} bars`);
  }
  assert.equal(openingSeconds(60), 16);
  assert.equal(openingSeconds(120), 16);
  assert.equal(openingSeconds(160), 18);
});

test('state.gate goes shut → opening → open, p rising to 1 at opensAt, with one event at each end', () => {
  const g = mkGame(world());
  assert.equal(g.state.gate.phase, 'shut');
  assert.equal(g.state.gate.p, 0);
  assert.equal(g.state.gate.opensAt, null);
  const evs = [];
  wake(g, 'a', evs);
  const gate = g.state.gate, t0 = g.state.t;
  assert.equal(gate.phase, 'opening');
  assert.ok(gate.opensAt <= t0 + gate.seconds && gate.opensAt > t0 + gate.seconds - 2, 'opensAt ' + gate.opensAt);
  const start = evs.find((e) => e.type === 'gate-opening');
  assert.ok(start && start.opensAt === gate.opensAt && start.seconds === gate.seconds);
  assert.ok(Math.hypot(start.from.x - 60.5, start.from.y - 128.5) < 0.01, 'from the last POI woken');
  assert.deepEqual(start.to, { x: 200.5, y: 128.5 });
  let prev = gate.p;
  teleport(g, 30, 60);
  while (g.state.t < gate.opensAt - 0.05) {
    g.step(IDLE, DT);
    assert.equal(g.state.gateOpen, false);
    assert.ok(gate.p >= prev && gate.p <= 1);
    prev = gate.p;
  }
  assert.ok(prev > 0.98);
  run(g, IDLE, 0.1, evs);
  assert.equal(gate.phase, 'open');
  assert.equal(gate.p, 1);
  assert.equal(g.state.gateOpen, true);
  assert.equal(evs.filter((e) => e.type === 'gate-open').length, 1);
  assert.equal(evs.filter((e) => e.type === 'gate-opening').length, 1);
  g.loadLevel(0);
  assert.equal(g.state.gate.phase, 'shut');
});

test('arriving early is no dead wall: the stone is cushioned, hums, and is drawn through when it opens', () => {
  for (const speed of [4, 10, 18]) {
    const g = mkGame(world());
    wake(g, 'a');
    teleport(g, 188, 128.5, speed, 0);
    const p = g.player, gate = g.state.gate, evs = [];
    let nearest = 99, still = 0, hum = 0;
    for (let i = 0; i < 60 * 30 && !g.state.levelComplete; i++) {
      const l = Math.hypot(gate.to.x - p.x, gate.to.y - p.y) || 1;
      g.step(roll((gate.to.x - p.x) / l, (gate.to.y - p.y) / l), DT);   // leaning straight at it the whole while
      evs.push(...g.state.events);
      const d = Math.hypot(p.x - gate.to.x, p.y - gate.to.y);
      if (gate.phase === 'opening') {
        nearest = Math.min(nearest, d);
        hum = Math.max(hum, gate.hum);
        if (d < GATE_CUSHION && p.speed < 0.2) still += DT;
      }
    }
    assert.ok(g.state.levelComplete, `${speed}: through once open`);
    assert.ok(nearest > 1, `${speed}: held off (${nearest.toFixed(2)})`);
    assert.equal(evs.filter((e) => e.type === 'hit').length, 0, `${speed}: no knock`);
    assert.ok(evs.some((e) => e.type === 'gate-early' && e.remaining > 0), `${speed}: gate-early`);
    assert.ok(gate.early >= 1 && hum > 0.3, `${speed}: hum ${hum.toFixed(2)}`);
    assert.ok(still < 2, `${speed}: stood still ${still.toFixed(1)} s`);
    assert.ok(g.state.t < gate.opensAt + 6, `${speed}: kept waiting ${(g.state.t - gate.opensAt).toFixed(1)} s after it opened`);
  }
});

test('the record plays as long as it is asked to, between 14 and 28 s', () => {
  const rec = new Recorder();
  for (const [asked, got] of [[undefined, PLAYBACK_SECONDS], [NaN, PLAYBACK_SECONDS], [6, PLAYBACK_SECONDS], [21, 21], [99, PLAYBACK_MAX]]) {
    const show = new RecordShow({ rec, seconds: asked });
    assert.equal(show.seconds, got, String(asked));
    assert.equal(show.update(0.1).playback.seconds, got);
  }
});
