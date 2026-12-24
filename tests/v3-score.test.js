// The v3 score against fake voices and a fake engine: runs in Node in a few seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Score } from '../src/audio/v3/score.js';
import { ALBUM } from '../src/audio/v3/tracks/index.js';
import { ORCHESTRA } from '../src/audio/v3/pieces.js';
import { CROSSINGS } from '../src/audio/v3/ground.js';
import { melody, sliceBar, hitBar, pc } from '../src/audio/v3/notation.js';
import { PATCHES } from '../src/audio/v3/voices/patches.js';
import { POI_TYPES } from '../src/world/codes.js';
import { LEVELS } from '../src/world/levels/index.js';

// ---------------------------------------------------------------- fakes
const times = [];                 // every time argument any voice or node was given
const see = (...xs) => { for (const x of xs) times.push(x); };
const param = () => ({ value: 0, setValueAtTime: (v, t) => see(v, t), linearRampToValueAtTime: (v, t) => see(v, t), exponentialRampToValueAtTime: (v, t) => see(v, t), setTargetAtTime: (v, t) => see(v, t), cancelScheduledValues: (t) => see(t) });
class Node { constructor() { this.gain = param(); this.frequency = param(); this.Q = param(); } connect() {} disconnect() {} start(t = 0) { see(t); } stop(t = 0) { see(t); } }
for (const n of ['GainNode', 'AudioBufferSourceNode', 'BiquadFilterNode', 'OscillatorNode']) globalThis[n] = globalThis[n] || Node;

class Voice {
  constructor() { this.bpm = 120; }
  note(...a) { see(...a.filter((x) => typeof x === 'number')); }
  chord(m, t, dur, vel) { see(...m, t, dur, vel); }
  tone(ch, m, t, dur, vel) { see(m, t, dur, vel); }
  noise(t, dur, vel) { see(t, dur, vel); }
  slice(i, t, vel, o = {}) { see(i, t, vel, o.rate ?? 1, o.dur ?? 0); }
  hit(k, t, vel, o = {}) { see(t, vel, o.rate ?? 1); }
  cc(o, t) { see(t); } set(o, t) { see(t); } setHarmony(m, t) { see(...m, t); } setMaterial(c, t) { see(c, t); }
  drive(o, t) { see(...Object.values(o), t); } freeze(on, t) { see(t); } lift(t) { see(t); } allOff(t) { see(t); }
}
const VOICES = { FM: Voice, PSG: Voice, Breaks: Voice, Acid: Voice, Stylus: Voice, Strings: Voice, Keys: Voice, Tape: Voice, PATCHES };

function fakeEngine() {
  const ctx = { currentTime: 0, sampleRate: 44100 };
  const channel = () => ({ input: {}, set: (v, t) => { for (const x of Object.values(v)) see(x); if (t !== undefined) see(t); } });
  const rec = new Proxy({}, { get: () => (...a) => see(...a.filter((x) => typeof x === 'number')) });
  return { ctx, channel, fx: { master: rec, reverb: rec, delay: rec }, noiseBuffer: () => ({}) };
}

// ---------------------------------------------------------------- a scripted walk
function player(t, o = {}) {
  const speed = o.speed ?? 3 + 3 * Math.sin(t / 7);
  return { x: 100, y: 100, speed, still: speed < 0.3 ? (o.still ?? 5) : 0, elevation: 200 + 150 * Math.sin(t / 11), vz: Math.cos(t / 11), cover: Math.floor(t / 9) % 3, airborne: false, spin: { rate: speed / 0.55 }, slip: 0.1, ...o };
}

/** run `seconds` of audio time at 50 ms; script(t) may return {events, state} */
function run(score, level, seconds, script = () => ({})) {
  const ctx = score.ctx;
  const t0 = ctx.currentTime;
  for (let k = 0; k * 0.05 < seconds; k++) {
    ctx.currentTime = t0 + k * 0.05;
    const t = k * 0.05;
    const s = script(t, k) || {};
    score.update({ level, player: player(t, s.player), proximity: s.proximity || [], events: s.events || [], gesture: s.gesture ?? null, form: s.form ?? 0, gateOpen: !!s.gateOpen, levelComplete: !!s.levelComplete, chainProgress: [] });
  }
}

const levelOf = (id) => LEVELS.find((l) => l.id === id);
function make(id, seed = 1) {
  const score = new Score(fakeEngine(), { voices: VOICES, seed });
  score.rig.trace = [];
  score.setLevel(levelOf(id));
  return score;
}
/** a whole level: wander, each chain place woken in turn, the gate, the crossing */
function album(id, seed = 1, secs = 40) {
  const level = levelOf(id), chain = level.gate.chain;
  const score = make(id, seed);
  const part = secs / (chain.length + 3);
  let woke = 0, major = 0;
  run(score, level, secs, (t, k) => {
    const events = [];
    if (k % 30 === 0 && t < secs - part) events.push({ type: 'contour', dir: major % 9 < 5 ? 1 : -1, major: ++major % 3 !== 0, index: major });
    const stage = Math.floor(t / part);
    if (stage >= 1 && woke < Math.min(stage, chain.length)) {
      events.push({ type: 'poi', full: true, power: 0.8, poi: { id: 'p' + woke, type: chain[woke] } });
      woke++;
    }
    const gateOpen = t >= part * (chain.length + 1), done = t >= part * (chain.length + 2);
    return { events, form: woke, gateOpen, levelComplete: done };
  });
  return score;
}
const notes = (score) => score.rig.trace.filter((e) => e.midi !== undefined);

// ---------------------------------------------------------------- the written material
test('all written material is in key, parses, and themes sit between D3 and E5', () => {
  for (const t of ALBUM) {
    for (const which of ['call', 'answer']) {
      assert.equal(t.theme[which].length, 4, `${t.id} ${which}`);
      for (const n of melody(t.theme[which])) {
        assert.ok(t.scale.includes(pc(n.midi)), `${t.id} ${which} ${n.midi}`);
        assert.ok(n.midi >= 50 && n.midi <= 76, `${t.id} ${which} range ${n.midi}`);
      }
    }
    for (const n of melody(t.counter)) assert.ok(t.scale.includes(pc(n.midi)), `${t.id} counter`);
    for (const loop of Object.values(t.chords)) for (const c of loop) if (!c.cameo) for (const m of [...c.pad, c.bass, ...c.stab]) assert.ok(t.scale.includes(pc(m)), `${t.id} ${c.sym} ${m}`);
    for (const d of Object.values(t.drums)) { hitBar(d); if (d.slices) sliceBar(d.slices); }
    for (const bars of Object.values(t.bass)) for (const b of bars) assert.equal(b.trim().split(/\s+/).length, 16, `${t.id} bass ${b}`);
    for (const c of Object.values(t.comp)) for (const b of c.bars) assert.equal(b.trim().split(/\s+/).length, 16, `${t.id} comp ${b}`);
    for (const [name, S] of Object.entries(t.sections)) {
      for (const d of [...(S.drums || []), ...(S.fills || []), ...(S.over ? [S.over] : [])]) assert.ok(t.drums[d], `${t.id} ${name} drum ${d}`);
      for (const b of S.bass || []) assert.ok(t.bass[b], `${t.id} ${name} bass ${b}`);
      if (S.comp) assert.ok(t.comp[S.comp], `${t.id} ${name} comp`);
      assert.ok(t.chords[S.chords || 'main'], `${t.id} ${name} chords`);
    }
    assert.ok(ORCHESTRA[t.id], t.id);
  }
});

test('the Contour Motif (scale degrees 0 2 4 1 3) is in every theme', () => {
  for (const t of ALBUM) {
    const line = [...melody(t.theme.call), ...melody(t.theme.answer)].map((n) => pc(n.midi));
    const sc = [...t.scale].sort((a, b) => a - b);
    const tonic = pc({ A: 9, 'F#': 6, D: 2, E: 4, Bb: 10, G: 7, F: 5 }[t.tonic]);
    const at = sc.indexOf(tonic);
    let found = false;
    for (let shift = 0; shift < sc.length && !found; shift++) {
      const motif = [0, 2, 4, 1, 3].map((d) => sc[(at + shift + d) % sc.length]);
      for (let i = 0; i + 5 <= line.length; i++) if (motif.every((p, k) => line[i + k] === p)) { found = true; break; }
    }
    assert.ok(found, t.id);
  }
});

// ---------------------------------------------------------------- playing it
test('every track: notes in key or chord, A present, sections on 4-bar lines, no NaN, no errors', () => {
  for (const track of ALBUM) {
    times.length = 0;
    const score = album(track.id, 3, 60);
    assert.deepEqual(score.rig.errors, [], track.id);
    const chordPcs = new Set(Object.values(track.chords).flat().flatMap((c) => [...c.pad, c.bass, ...c.stab].map(pc)));
    for (const n of notes(score)) {
      assert.ok(Number.isFinite(n.midi) && Number.isFinite(n.t) && n.t >= 0, `${track.id} ${JSON.stringify(n)}`);
      assert.ok(track.scale.includes(pc(n.midi)) || chordPcs.has(pc(n.midi)) || track.final, `${track.id} out of key: ${n.role} ${n.midi}`);
    }
    for (const x of times) assert.ok(typeof x !== 'number' || Number.isFinite(x), track.id + ' NaN reached a voice');
    assert.ok(notes(score).some((n) => pc(n.midi) === 9), track.id + ' has no A');
    const sections = score.logList.filter((e) => e.kind === 'section');
    assert.ok(sections.length >= 3, `${track.id} sections ${sections.map((s) => s.name)}`);
    for (let i = 1; i < sections.length; i++) {
      if (sections[i].name === 'runout') continue;
      assert.equal((sections[i].bar - sections[i - 1].bar) % 4, 0, `${track.id} ${sections[i - 1].name}→${sections[i].name}`);
    }
    assert.ok(sections.some((s) => s.name === 'peak'), track.id + ' never peaked');
    assert.ok(sections.some((s) => s.name === 'runout'), track.id + ' never ran out');
  }
});

/** what was played in each 8-bar phrase of a standing wander, without velocities or timing jitter */
function phrases(score, track) {
  const sd = 60 / track.bpm / 4, start = score.logList.find((e) => e.kind === 'track').t;
  const out = [];
  for (const e of score.rig.trace) {
    const step = Math.round((e.t - start) / sd);
    const p = Math.floor(step / 128);
    (out[p] || (out[p] = [])).push(`${step % 128}:${e.role || e.drum || (e.slice !== undefined ? 's' + e.slice : e.fx)}:${e.midi ?? ''}`);
  }
  return out.map((a) => (a || []).sort().join('|'));
}

test('seeds differ, and no 8-bar span repeats verbatim more than twice', () => {
  for (const track of ALBUM) {
    const bars = 8 * 8, secs = (bars * 240) / track.bpm + 1;
    const level = levelOf(track.id);
    const play = (seed) => { const s = make(track.id, seed); run(s, level, secs, () => ({ player: { speed: 2.5 } })); return phrases(s, track).slice(0, 8); };
    const a = play(1), b = play(2);
    assert.notDeepEqual(a, b, track.id + ' seeds give the same music');
    const count = new Map();
    for (const p of a) count.set(p, (count.get(p) || 0) + 1);
    assert.ok(Math.max(...count.values()) <= 2, track.id + ' repeats');
  }
});

test('every POI type on every track: gesture, hit, miss, set piece', () => {
  for (const track of ALBUM) {
    const level = levelOf(track.id);
    const score = make(track.id, 5);
    const types = [...POI_TYPES];
    const per = 9 * (240 / track.bpm);
    run(score, level, per * types.length, (t, k) => {
      const i = Math.floor(t / per), type = types[i], u = t - i * per;
      if (!type) return {};
      const poi = { id: 'q' + i, type };
      const events = [];
      const every = Math.round(0.3 / 0.05);
      if (u < 2.4 && k % every === 0) events.push({ type: 'gesture', poi, kind: type, progress: u / 2.4, n: 1 + Math.floor(u / 0.3) });
      if (u < 1 && k % 8 === 0 && ['stone', 'crag', 'cairn'].includes(type)) events.push({ type: 'hit', kind: type, impact: 0.7, poiId: poi.id });
      if (type === 'lochan' && u < 1 && k % 6 === 0) events.push({ type: 'skim', n: 1 + Math.floor(u * 3), speed: 8 });
      if (Math.abs(u - 2.6) < 0.025) events.push({ type: 'poi', poi, full: false, quality: 0.4, hint: 'x' });
      if (Math.abs(u - 3) < 0.025) events.push({ type: 'poi', poi, full: true, power: i % 2 ? 0.3 : 0.9 });
      const speed = type === 'bothy' && u < 6 ? 0 : 4;
      return { events, player: { speed, airborne: type === 'waterfall' && u < 2 }, gesture: u < 3 ? { poiId: poi.id, type, kind: type, progress: u / 3, primed: type === 'summit' } : null, proximity: [{ poi: { id: 'far', type }, dist: 12 }] };
    });
    assert.deepEqual(score.rig.errors, [], track.id);
    const pieces = score.logList.filter((e) => e.kind === 'piece').map((e) => e.type);
    assert.deepEqual(pieces, types, track.id);
    assert.ok(score.logList.some((e) => e.kind === 'drop-gap'), track.id + ' no drop');
    for (const n of notes(score)) assert.ok(Number.isFinite(n.midi) && Number.isFinite(n.t) && Number.isFinite(n.dur), track.id);
  }
});

test('contour crossings play the written theme: call going up, answer coming down, quantised', () => {
  const track = ALBUM[0];
  const score = make(track.id, 1);
  const level = levelOf(track.id);
  run(score, level, 8, (t, k) => ({ events: k % 20 === 0 ? [{ type: 'contour', dir: t < 4 ? 1 : -1, major: true }] : [] }));
  const played = score.logList.filter((e) => e.kind === 'theme' && e.by === 'player');
  const call = melody(track.theme.call).map((n) => n.midi), answer = melody(track.theme.answer).map((n) => n.midi);
  assert.deepEqual(played.filter((e) => e.phrase === 'call').map((e) => e.midi), call.slice(0, 4));
  assert.deepEqual(played.filter((e) => e.phrase === 'answer').map((e) => e.midi), answer.slice(0, 4));
});

test('Nevis ends on A in every octave, lifts the needle, and is then silent', () => {
  const score = album('nevis', 2, 90);
  const lift = score.logList.find((e) => e.kind === 'needle-lift');
  const final = score.logList.find((e) => e.kind === 'final-a');
  assert.ok(final && lift);
  const last = notes(score).filter((n) => n.t >= final.t - 0.02);
  assert.ok(last.every((n) => pc(n.midi) === 9), 'non-A after the final chord: ' + last.filter((n) => pc(n.midi) !== 9).map((n) => n.role + ':' + n.midi));
  assert.ok(new Set(last.map((n) => n.midi)).size >= 4);
  assert.equal(score.rig.trace.filter((e) => e.t > lift.t + 0.3).length, 0, 'something plays after the lift');
});

test('the clock runs, and Nevis doubles to 160 at the peak', () => {
  const score = make('nevis', 1);
  const level = levelOf('nevis');
  run(score, level, 4);
  assert.equal(score.clock().bpm, 80);
  assert.ok(score.clock().beat > 4 && score.clock().phase >= 0 && score.clock().phase < 1);
  run(score, level, 14, () => ({ form: 4, gateOpen: true }));
  assert.equal(score.clock().bpm, 160);
});

// ---------------------------------------------------------------- the ground, and the record
const since = (score, mark) => score.rig.trace.slice(mark).map((e) => `${e.role || e.drum || e.fx}:${e.patch || ''}:${e.midi ?? ''}`);

test('every crossing and zone on every track: in key, on the grid, and no two crossings alike', () => {
  for (const track of ALBUM) {
    const level = levelOf(track.id);
    const score = make(track.id, 4);
    run(score, level, 2);
    const seen = new Set();
    const chordPcs = new Set(Object.values(track.chords).flat().flatMap((c) => [...c.pad, c.bass, ...c.stab].map(pc)));
    for (const what of CROSSINGS) {
      run(score, level, 0.6);
      const before = new Set(score.rig.trace);
      const at = score.ctx.currentTime;
      run(score, level, 0.05, () => ({ events: [{ type: 'cross', what, dir: 1, speed: 6, power: 0.7 }] }));
      const log = score.logList.findLast((e) => e.kind === 'cross');
      assert.equal(log.what, what, track.id);
      assert.ok(log.t >= at && log.t - at < 60 / track.bpm / 2, `${track.id} ${what} late`);
      const mine = score.rig.trace.filter((e) => !before.has(e) && e.t >= log.t - 0.001 && ((e.fx) || e.drum || e.role === 'piece' || e.role === 'sub'));
      assert.ok(mine.length, `${track.id} ${what} silent`);
      seen.add(mine.map((e) => `${e.drum || e.fx || e.role}${e.patch || ''}${Math.round((e.t - log.t) * 100)}`).sort().join());
      for (const e of mine) if (e.midi !== undefined) assert.ok(track.scale.includes(pc(e.midi)) || chordPcs.has(pc(e.midi)), `${track.id} ${what} ${e.midi}`);
    }
    assert.equal(seen.size, CROSSINGS.length, track.id);
    run(score, level, 1, (t, k) => ({ events: k === 0 ? [{ type: 'zone', id: 'z1', name: 'The Flats' }] : [] }));
    assert.ok(score.logList.some((e) => e.kind === 'zone'), track.id);
    assert.deepEqual(score.rig.errors, []);
  }
});

/** finish a level and play its record for `seconds` */
function record(id, seconds, { skipAt = Infinity } = {}) {
  const level = levelOf(id);
  const score = make(id, 6);
  run(score, level, 3);
  run(score, level, 0.05, () => ({ levelComplete: true, events: [{ type: 'level-complete' }] }));
  const marks = [['poi', 'trig'], ['land'], ['poi', 'cairn'], ['skim'], ['poi', 'stone'], ['hit'], ['poi', 'summit'], ['gate']].map(([kind, type], i) => ({ t: i * 10, x: i, y: i, kind, type, power: 0.8 }));
  const ctx = score.ctx, t0 = ctx.currentTime;
  for (let t = 0; t < Math.min(seconds, skipAt); t += 0.05) {
    ctx.currentTime = t0 + t;
    const u = t / seconds;
    const passed = marks.slice(0, Math.floor(u * 1.2 * marks.length));
    score.update({
      level, player: player(0, { speed: 0, still: 9 }), events: [], levelComplete: true, gateOpen: true, form: 4, chainProgress: [],
      playback: { u, seconds, marksPassed: passed, sample: { x: 1, y: 1, elev: 200 + 300 * u, speed: 6, spin: 11, slip: 0, cover: 0, vz: 0, marksPassed: passed } },
    });
  }
  return { score, t0, level };
}

test('the record: marks strike again, and it turns into the next side', () => {
  for (const track of ALBUM.slice(0, 7)) {
    const { score } = record(track.id, 14);
    assert.deepEqual(score.rig.errors, [], track.id);
    assert.equal(score.logList.filter((e) => e.kind === 'mark').length, 8, track.id);
    const turn = score.logList.filter((e) => e.kind === 'turn');
    assert.equal(turn.length, 1, track.id);
    assert.equal(turn[0].bpm, ALBUM[ALBUM.indexOf(track) + 1].bpm);
  }
});

test('the record of VIII: all eight sheets, then the A, the lift and silence (also when skipped)', () => {
  const { score, t0, level } = record('nevis', 28);
  assert.deepEqual(score.logList.filter((e) => e.kind === 'record-sheet').map((e) => e.of), ALBUM.map((t) => t.id));
  assert.ok(!score.logList.some((e) => e.kind === 'needle-lift' && e.t < t0 + 24), 'lifted during the record');
  run(score, level, 16, () => ({ levelComplete: true, gateOpen: true, form: 4 }));
  const a = score.logList.find((e) => e.kind === 'final-a'), lift = score.logList.find((e) => e.kind === 'needle-lift');
  assert.ok(a && lift && a.t > t0 + 23 && lift.t > a.t, JSON.stringify({ a, lift, t0 }));
  assert.ok(notes(score).filter((n) => n.t > a.t + 0.05).every((n) => pc(n.midi) === 9));
  assert.deepEqual(score.rig.errors, []);

  const skipped = record('nevis', 28, { skipAt: 5 });
  run(skipped.score, skipped.level, 16, () => ({ levelComplete: true, gateOpen: true, form: 4 }));
  assert.ok(skipped.score.logList.some((e) => e.kind === 'needle-lift'));
});
