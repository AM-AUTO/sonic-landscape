// The v3 score against fake voices and a fake engine: runs in Node in a few seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Score } from '../src/audio/v3/score.js';
import { ALBUM } from '../src/audio/v3/tracks/index.js';
import { ORCHESTRA } from '../src/audio/v3/pieces.js';
import { Places, CALLS } from '../src/audio/v3/places.js';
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
const cloudCalls = [];
class Cloud extends Voice {
  listen(...n) { cloudCalls.push(['listen', ...n]); }
  play(o, t) { see(...Object.values(o).flat(), t); cloudCalls.push(['play', o.density, o.size, t]); }
  stop(t) { see(t); cloudCalls.push(['stop', t]); }
}
const VOICES = { FM: Voice, PSG: Voice, Breaks: Voice, Acid: Voice, Stylus: Voice, Strings: Voice, Keys: Voice, Tape: Voice, Cloud, PATCHES };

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
    score.update({ level, player: player(t, s.player), proximity: s.proximity || [], events: s.events || [], gesture: s.gesture ?? null, form: s.form ?? 0, gateOpen: !!s.gateOpen, levelComplete: !!s.levelComplete, chainProgress: [], t: s.t, gate: s.gate, playback: s.playback, ...(s.extra || {}) });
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
const scaleOf = (t, c) => c.scale || t.scale;
const allChords = (t) => Object.values(t.chords).flat();
/** every pitch class the track may sound: its own scale and those its borrowed chords bring */
const lawful = (t) => new Set([...t.scale, ...allChords(t).flatMap((c) => [...(c.scale || []), ...c.pad.map(pc), pc(c.bass), ...c.stab.map(pc)])]);

test('all written material parses, sits in its chord scales, and themes sit between D3 and E5', () => {
  for (const t of ALBUM) {
    const ok = lawful(t);
    for (const which of ['call', 'answer']) {
      assert.equal(t.theme[which].length, 4, `${t.id} ${which}`);
      for (const n of melody(t.theme[which])) {
        assert.ok(ok.has(pc(n.midi)), `${t.id} ${which} ${n.midi}`);
        assert.ok(n.midi >= 50 && n.midi <= 76, `${t.id} ${which} range ${n.midi}`);
      }
    }
    for (const n of melody(t.counter)) assert.ok(ok.has(pc(n.midi)), `${t.id} counter`);
    for (const c of allChords(t)) if (!c.cameo) for (const m of [...c.pad, c.bass, ...c.stab]) assert.ok(scaleOf(t, c).includes(pc(m)), `${t.id} ${c.sym} ${m}`);
    for (const d of Object.values(t.drums)) { hitBar(d); if (d.slices) sliceBar(d.slices); }
    for (const bars of Object.values(t.bass)) for (const b of bars) assert.equal(b.trim().split(/\s+/).length, 16, `${t.id} bass ${b}`);
    for (const c of Object.values(t.comp)) for (const b of c.bars) assert.equal(b.trim().split(/\s+/).length, 16, `${t.id} comp ${b}`);
    for (const [name, S0] of Object.entries(t.sections)) for (const S of [S0, { ...S0, ...((S0.brk && S0.brk.after) || {}) }]) {
      for (const d of [...(S.drums || []), ...(S.cycle || []).flat(), ...(S.fills || []), ...(S.over ? [S.over] : [])]) assert.ok(t.drums[d], `${t.id} ${name} drum ${d}`);
      for (const b of S.bass || []) assert.ok(t.bass[b], `${t.id} ${name} bass ${b}`);
      if (S.comp) assert.ok(t.comp[S.comp], `${t.id} ${name} comp`);
      for (const c of [].concat(S.chords || 'main')) assert.ok(t.chords[c], `${t.id} ${name} chords ${c}`);
      assert.ok(t.parts[S.lead || 'theme'], `${t.id} ${name} lead`);
    }
    assert.ok(ORCHESTRA[t.id], t.id);
    if (t.signature) assert.ok(t.drums[t.signature], `${t.id} signature`);
    assert.ok(t.surprise, `${t.id} has no surprise`);
  }
});

test('the theme changes voice between sections, and is stated whole before the peak', () => {
  for (const t of ALBUM) {
    const keys = Object.keys(t.sections).filter((k) => k.startsWith('key')).sort();
    const voice = (S) => { const p = t.parts[S.lead || 'theme']; return p.patch || p.voice; };
    const used = new Set(['wander', ...keys, 'peak'].map((k) => voice(t.sections[k])));
    assert.ok(used.size >= 3, `${t.id} leads ${[...used]}`);
    const heard = ['wander', 'key1'].filter((k) => t.sections[k].theme === 'full');
    assert.ok(heard.length, `${t.id} holds its tune back`);
  }
});

test('the Contour Motif (scale degrees 0 2 4 1 3) leaves every side but the last, in its own key', () => {
  for (const t of ALBUM.filter((x) => !x.final)) {
    const score = make(t.id, 2), level = levelOf(t.id);
    run(score, level, 3);
    run(score, level, 12 * (240 / t.bpm) + 9, () => ({ levelComplete: true }));
    assert.ok(score.logList.some((e) => e.kind === 'motif'), t.id);
  }
});

// ---------------------------------------------------------------- playing it
test('every track: notes in key or chord, A present, sections on 4-bar lines, no NaN, no errors', () => {
  for (const track of ALBUM) {
    times.length = 0;
    const score = album(track.id, 3, 60);
    // with no record played, the run-out waits for eight bars of peak
    run(score, levelOf(track.id), (240 / track.bpm) * 10 + 9, () => ({ form: 4, gateOpen: true, levelComplete: true }));
    assert.deepEqual(score.rig.errors, [], track.id);
    const ok = lawful(track);
    for (const n of notes(score)) {
      assert.ok(Number.isFinite(n.midi) && Number.isFinite(n.t) && n.t >= 0, `${track.id} ${JSON.stringify(n)}`);
      assert.ok(ok.has(pc(n.midi)) || track.final, `${track.id} out of key: ${n.role} ${n.midi}`);
    }
    for (const x of times) assert.ok(typeof x !== 'number' || Number.isFinite(x), track.id + ' NaN reached a voice');
    assert.ok(notes(score).some((n) => pc(n.midi) === 9), track.id + ' has no A');
    const sections = score.logList.filter((e) => e.kind === 'section');
    assert.ok(sections.length >= 3, `${track.id} sections ${sections.map((s) => s.name)}`);
    for (let i = 1; i < sections.length; i++) {
      // the gate's opening, the peak it falls into and the end land on any downbeat; key changes on the four
      if (['opening', 'peak', 'runout'].includes(sections[i].name)) continue;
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
    if (e.gate !== undefined) continue;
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
  // past the record's own statement of the tune (the first eight bars), crossings lead it
  run(score, level, 25);
  run(score, level, 8, (t, k) => ({ events: k % 20 === 0 ? [{ type: 'contour', dir: t < 4 ? 1 : -1, major: true }] : [] }));
  const played = score.logList.filter((e) => e.kind === 'theme' && e.by === 'player');
  const call = melody(track.theme.call).map((n) => n.midi), answer = melody(track.theme.answer).map((n) => n.midi);
  assert.deepEqual(played.filter((e) => e.phrase === 'call').map((e) => e.midi), call.slice(0, 4));
  assert.deepEqual(played.filter((e) => e.phrase === 'answer').map((e) => e.midi), answer.slice(0, 4));
});

test('Nevis ends on A in every octave, lifts the needle, and is then silent', () => {
  const score = album('nevis', 2, 90);
  run(score, levelOf('nevis'), 10, () => ({ form: 4, gateOpen: true, levelComplete: true }));
  const lift = score.logList.find((e) => e.kind === 'needle-lift');
  const final = score.logList.find((e) => e.kind === 'final-a');
  assert.ok(final && lift);
  const last = notes(score).filter((n) => n.t >= final.t - 0.02);
  assert.ok(last.every((n) => pc(n.midi) === 9), 'non-A after the final chord: ' + last.filter((n) => pc(n.midi) !== 9).map((n) => n.role + ':' + n.midi));
  assert.ok(new Set(last.map((n) => n.midi)).size >= 4);
  assert.equal(score.rig.trace.filter((e) => e.t > lift.t + 0.3 && e.gate === undefined).length, 0, 'something plays after the lift');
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
    const ok = lawful(track);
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
      for (const e of mine) if (e.midi !== undefined) assert.ok(ok.has(pc(e.midi)), `${track.id} ${what} ${e.midi}`);
    }
    assert.equal(seen.size, CROSSINGS.length, track.id);
    run(score, level, 1, (t, k) => ({ events: k === 0 ? [{ type: 'zone', id: 'z1', name: 'The Flats' }] : [] }));
    assert.ok(score.logList.some((e) => e.kind === 'zone'), track.id);
    assert.deepEqual(score.rig.errors, []);
  }
});

/** the written order before and after the reorder; the score follows whatever it is given */
const OLD = ['corryvreckan', 'cruachan', 'lyon', 'rannoch', 'cairngorm', 'coe', 'cuillin', 'nevis'];
const NEW = ['corryvreckan', 'cruachan', 'lyon', 'cuillin', 'rannoch', 'cairngorm', 'coe', 'nevis'];
const bpmOf = (id) => ALBUM.find((t) => t.id === id).bpm;

/** finish a level and play its record for `seconds` */
function record(id, seconds, { skipAt = Infinity, order = LEVELS.map((l) => l.id), delay = 0.05 } = {}) {
  const level = levelOf(id);
  const score = new Score(fakeEngine(), { voices: VOICES, seed: 6, order });
  score.rig.trace = [];
  score.setLevel(level);
  run(score, level, 3);
  run(score, level, delay, () => ({ levelComplete: true, events: [{ type: 'level-complete' }] }));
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

test('the record strikes its marks and turns into whatever side comes next, in either order', () => {
  for (const order of [OLD, NEW]) for (let i = 0; i < order.length - 1; i++) {
    const { score } = record(order[i], 14, { order });
    assert.deepEqual(score.rig.errors, [], order[i]);
    assert.equal(score.logList.filter((e) => e.kind === 'mark').length, 8, order[i]);
    const turn = score.logList.filter((e) => e.kind === 'turn');
    assert.equal(turn.length, 1, order[i]);
    assert.equal(turn[0].to, order[i + 1]);
    assert.equal(turn[0].bpm, bpmOf(order[i + 1]));
  }
});

test('the run-out taps the next side tempo and the ghost is the side before, in either order', () => {
  for (const order of [OLD, NEW]) for (const id of ['cuillin', 'coe']) {
    const score = new Score(fakeEngine(), { voices: VOICES, seed: 6, order });
    score.setLevel(levelOf(id));
    assert.equal(score.seq.nextBpm, bpmOf(order[order.indexOf(id) + 1]), id);
    assert.equal(score.seq.ghostId, order[order.indexOf(id) - 1], id);
    assert.equal(score.seq.final, false);
  }
});

test('the last side: every sheet in playing order, then the A, the lift and silence (also when skipped)', () => {
  for (const order of [OLD, NEW]) {
    const { score, t0, level } = record('nevis', 28, { order });
    assert.deepEqual(score.logList.filter((e) => e.kind === 'record-sheet').map((e) => e.of), order);
    assert.ok(!score.logList.some((e) => e.kind === 'needle-lift' && e.t < t0 + 24), 'lifted during the record');
    run(score, level, 32, () => ({ levelComplete: true, gateOpen: true, form: 4 }));
    const a = score.logList.find((e) => e.kind === 'final-a'), lift = score.logList.find((e) => e.kind === 'needle-lift');
    assert.ok(a && lift && a.t > t0 + 23 && lift.t > a.t, JSON.stringify({ a, lift, t0 }));
    assert.ok(notes(score).filter((n) => n.t > a.t + 0.05).every((n) => pc(n.midi) === 9));
    assert.deepEqual(score.rig.errors, []);
  }
  const skipped = record('nevis', 28, { skipAt: 5 });
  run(skipped.score, skipped.level, 32, () => ({ levelComplete: true, gateOpen: true, form: 4 }));
  assert.ok(skipped.score.logList.some((e) => e.kind === 'needle-lift'));
});

// ---------------------------------------------------------------- the surprises
/** wake the whole chain quickly, then open the gate and stay at the peak for `bars` */
function toPeak(id, bars, seed = 4) {
  const level = levelOf(id), chain = level.gate.chain, t = ALBUM.find((x) => x.id === id);
  const score = make(id, seed);
  const bar = 240 / t.bpm;
  run(score, level, bar * 4 + 0.5);
  // one place at a time, long enough in each key section for a section to be entered
  for (let k = 1; k < chain.length; k++) run(score, level, bar * 8, () => ({ form: k, player: { speed: 4 } }));
  run(score, level, bar * (bars + 4), () => ({ form: chain.length, gateOpen: true, player: { speed: 4 } }));
  return score;
}

test('each side has its surprise, tied to play, and puts everything back afterwards', () => {
  for (const track of ALBUM) {
    const score = toPeak(track.id, track.id === 'nevis' ? 30 : 26);
    assert.deepEqual(score.rig.errors, [], track.id);
    const hit = score.logList.filter((e) => e.kind === 'surprise');
    assert.equal(hit.length, 1, `${track.id} surprises ${hit.length}`);
    const gates = {};
    for (const e of score.rig.trace) if (e.gate !== undefined) gates[e.gate] = e.value;
    assert.ok(Object.values(gates).every((v) => v === 1), `${track.id} left a channel shut ${JSON.stringify(gates)}`);
    assert.equal(score.rig.tune, 0, track.id);
  }
});

test('leaving early or lingering does not break a surprise', () => {
  for (const track of ALBUM) {
    const level = levelOf(track.id);
    for (let bars = 1; bars <= 6; bars += 1) {
      const score = toPeak(track.id, bars - 4, 9);
      run(score, level, (240 / track.bpm) * 12 + 9, () => ({ form: 4, gateOpen: true, levelComplete: true }));
      assert.deepEqual(score.rig.errors, [], track.id);
      assert.equal(score.rig.tune, 0, `${track.id} stayed flat after leaving at ${bars}`);
      assert.ok(Object.values(score.seq.gates).every((v) => v === 1), `${track.id} left shut at ${bars}`);
    }
    const long = toPeak(track.id, 80, 11);
    assert.deepEqual(long.rig.errors, [], track.id);
    assert.equal(long.logList.filter((e) => e.kind === 'surprise').length, 1, track.id);
  }
});

test('two places firing in one bar take turns: one set piece a bar', () => {
  for (const track of ALBUM) {
    const level = levelOf(track.id);
    for (const pair of [['cairn', 'waterfall'], ['trig', 'summit'], ['summit', 'stone']]) {
      const score = make(track.id, 8);
      const played = new Map();
      const bars = score.pieces.bars;
      run(score, level, 1);
      for (const k of Object.keys(bars)) if (!score.spy) { /* spy below */ }
      const orig = score.pieces.onBar.bind(score.pieces);
      score.pieces.onBar = (info) => {
        const live = score.pieces.active.filter((a) => info.bar >= a.start && info.bar < a.start + a.len);
        played.set(info.bar, live.map((a) => a.type));
        orig(info);
      };
      run(score, level, 24 * (240 / track.bpm), (t, k) => ({ events: k === 0 ? pair.map((type, i) => ({ type: 'poi', full: true, power: 0.9, poi: { id: 'x' + i, type } })) : [] }));
      for (const [bar, live] of played) assert.ok(live.length <= 1, `${track.id} bar ${bar} stacks ${live}`);
      const heard = new Set([...played.values()].flat());
      assert.deepEqual([...heard].sort(), [...pair].sort(), track.id);
      assert.deepEqual(score.rig.errors, []);
    }
  }
});

// ---------------------------------------------------------------- what the old score's tests guarded, kept
const fingerprint = (s) => s.rig.trace.map((e) => `${e.t.toFixed(4)}:${e.role || e.drum || e.fx || e.gate || 's' + e.slice}:${e.midi ?? ''}:${(e.vel ?? e.value ?? 0).toFixed(3)}`).join('|');

test('the same seed and the same play give the same music', () => {
  for (const id of ['corryvreckan', 'coe']) assert.equal(fingerprint(album(id, 7, 30)), fingerprint(album(id, 7, 30)), id);
});

test('an event is used once: with none arriving, crossings play nothing more', () => {
  const score = make('corryvreckan', 1), level = levelOf('corryvreckan');
  run(score, level, 2, (t, k) => ({ events: k === 10 ? [{ type: 'contour', dir: 1, major: true }] : [] }));
  const count = score.logList.filter((e) => e.kind === 'theme' && e.by === 'player').length;
  run(score, level, 4);
  assert.equal(score.logList.filter((e) => e.kind === 'theme' && e.by === 'player').length, count);
});

test('asking for the same level again changes nothing; changing level starts that record cleanly', () => {
  const score = make('lyon', 1), level = levelOf('lyon');
  run(score, level, 3);
  const seq = score.seq;
  score.setLevel(level); score.setLevel(level);
  assert.equal(score.seq, seq);
  score.setLevel(levelOf('coe'));
  run(score, levelOf('coe'), 3);
  assert.equal(score.track.id, 'coe');
  assert.equal(score.clock().bpm, 160);
  assert.deepEqual(score.rig.errors, []);
});

test('a long gap between updates skips ahead instead of bursting', () => {
  const score = make('cruachan', 1), level = levelOf('cruachan');
  run(score, level, 4);
  const before = score.rig.trace.length;
  score.ctx.currentTime += 40;
  run(score, level, 0.05);
  const burst = score.rig.trace.slice(before);
  assert.ok(burst.length < 60, `${burst.length} events at once`);
  assert.ok(burst.every((e) => e.t >= score.ctx.currentTime - 0.3), 'something scheduled in the past');
});

test('a written breakdown is played as grains: 4 to 80 a second, 250 to 15 ms, then let go', () => {
  cloudCalls.length = 0;
  const score = make('cruachan', 3), level = levelOf('cruachan');
  run(score, level, 50, () => ({ player: { speed: 4 } }));
  assert.ok(score.logList.some((e) => e.kind === 'breakdown'));
  const plays = cloudCalls.filter((c) => c[0] === 'play');
  assert.ok(plays.length > 20);
  assert.ok(plays[0][1] < 6 && plays[0][2] > 0.2, `starts ${plays[0]}`);
  assert.ok(plays.some((p) => p[1] > 60 && p[2] < 0.025), 'never reaches the swarm');
  assert.ok(cloudCalls.some((c) => c[0] === 'stop'));
  assert.deepEqual(score.rig.errors, []);
});

test('the last A waits for the record even when the record starts two seconds after the crossing', () => {
  const { score, t0, level } = record('nevis', 28, { delay: 2.2 });
  assert.ok(!score.logList.some((e) => e.kind === 'final-a' && e.t < t0 + 24), 'the ending played before the record');
  run(score, level, 36, () => ({ levelComplete: true, gateOpen: true, form: 4 }));
  const one = score.logList.find((e) => e.kind === 'one-a'), a = score.logList.find((e) => e.kind === 'final-a'), lift = score.logList.find((e) => e.kind === 'needle-lift');
  assert.ok(one && a && lift && one.t < a.t && a.t < lift.t, JSON.stringify({ one, a, lift }));
});

// ---------------------------------------------------------------- the gate's opening, the record over the peak
/** wake the chain, then open the gate the way the game does: 'opening' for `secs`, then open */
function openRun(id, { after = 8, seed = 4 } = {}) {
  const level = levelOf(id), chain = level.gate.chain, t = ALBUM.find((x) => x.id === id);
  const bar = 240 / t.bpm, secs = Math.min(20, Math.ceil(14 / (bar * 2)) * bar * 2);
  const score = make(id, seed);
  run(score, level, bar * 4 + 0.5);
  for (let k = 1; k < chain.length; k++) run(score, level, bar * 8, () => ({ form: k, player: { speed: 4 } }));
  run(score, level, bar * 6 + 0.3, () => ({ form: chain.length - 1, player: { speed: 4 } }));
  const t0 = score.ctx.currentTime, opensAt = 100 + secs;
  run(score, level, secs, (x) => ({ form: chain.length, player: { speed: 4 }, t: 100 + x, gate: { phase: 'opening', p: x / secs, opensAt, seconds: secs } }));
  run(score, level, bar * after, (x) => ({ form: chain.length, gateOpen: true, player: { speed: 4 }, t: opensAt + x, gate: { phase: 'open', p: 1 } }));
  return { score, level, track: t, bar, openT: t0 + secs, t0, chain };
}

test('the gate opens over a phrase: opening, then the peak on the downbeat, on every side', () => {
  for (const track of ALBUM) {
    const { score, openT, t0, bar } = openRun(track.id);
    assert.deepEqual(score.rig.errors, [], track.id);
    const sec = score.logList.filter((e) => e.kind === 'section');
    const opening = sec.find((e) => e.name === 'opening'), peak = sec.find((e) => e.name === 'peak');
    assert.ok(opening && peak, `${track.id} ${sec.map((e) => e.name)}`);
    assert.ok(opening.t >= t0 - 0.01 && opening.t <= t0 + bar + 0.3, `${track.id} opening at ${(opening.t - t0).toFixed(2)}`);
    assert.ok(Math.abs(peak.t - openT) < 0.08, `${track.id} peak ${(peak.t - openT).toFixed(3)} s from the opening`);
    assert.ok(score.logList.some((e) => e.kind === 'swell' && Math.abs(e.t + e.seconds - openT) < 0.2), track.id + ' no riser into the drop');
  }
});

test('the record asks for enough bars to hear eight of peak, 14 to 28 s, in whole bars', () => {
  for (const track of ALBUM.filter((x) => !x.final)) for (const after of [0.4, 4, 12]) {
    const { score, bar } = openRun(track.id, { after });
    const secs = score.recordSeconds({});
    assert.ok(secs >= 14 - 1e-6 && secs <= 28 + 1e-6, `${track.id} ${secs}`);
    assert.ok(Math.abs(secs / bar - Math.round(secs / bar)) < 1e-6, `${track.id} ${secs} is not whole bars`);
    assert.ok(score.seq.peakBars + secs / bar >= 8 - 1e-6 || secs > 28 - bar, track.id);
  }
});

test('crossing the gate leaves the peak playing under the record; the run-out follows it', () => {
  for (const track of ALBUM.filter((x) => !x.final)) {
    const { score, level, bar, chain } = openRun(track.id, { after: 2 });
    const form = chain.length;
    run(score, level, 2.2, () => ({ form, gateOpen: true, levelComplete: true, events: [{ type: 'level-complete' }] }));
    const secs = score.recordSeconds({});
    const at = score.ctx.currentTime;
    run(score, level, secs, (x) => ({ form, gateOpen: true, levelComplete: true, playback: { u: x / secs, seconds: secs, marksPassed: [], sample: { x: 1, y: 1, elev: 300, speed: 6, spin: 11, slip: 0, cover: 0, vz: 0, marksPassed: [] } } }));
    assert.ok(!score.logList.some((e) => e.kind === 'section' && e.name === 'runout'), track.id + ' ran out during the record ' + JSON.stringify({ at, secs, s: score.logList.filter((e) => e.kind === 'section' || e.kind === 'record'), bars: score.seq.peakBars, now: score.ctx.currentTime, r: score.seq.recording, d: score.seq.recordDone }));
    run(score, level, bar * 3, () => ({ form, gateOpen: true, levelComplete: true }));
    const out = score.logList.find((e) => e.kind === 'section' && e.name === 'runout');
    assert.ok(out && out.t >= at + secs - 0.3 && out.t <= at + secs + bar + 0.5, `${track.id} run-out ${out && (out.t - at - secs).toFixed(2)}`);
    assert.deepEqual(score.rig.errors, [], track.id);
  }
});

// ---------------------------------------------------------------- landmarks as places, and the three glens
const FORM_OF = { bowl: ['trig', 'bank'], skittles: ['cairn', 'stone'], skerries: ['lochan', 'islet'], flume: ['waterfall', 'step'], room: ['bothy', 'wall'], circle: ['stone', 'stone'], gully: ['crag', 'wall'], ramp: ['summit', 'lip'] };
const ONE_OFF = ['whirlpool', 'dam', 'yew', 'pinnacle', 'viaduct', 'scoop', 'staircase', 'wire'];
const part = (form, id, n, extra = {}) => ({ type: 'part', poiId: 'p-' + form, structure: (FORM_OF[form] || ['stone'])[0], form, part: id, kind: (FORM_OF[form] || [0, 'stone'])[1], note: id, power: 0.3 + (id % 3) * 0.3, n, ...extra });

test('every part of every form sounds at once and in key, in its own material', () => {
  for (const track of ALBUM) {
    const score = make(track.id, 3), level = levelOf(track.id), ok = lawful(track);
    run(score, level, 3);
    for (const form of [...Object.keys(FORM_OF), ...ONE_OFF]) {
      const before = score.rig.trace.length, at = score.ctx.currentTime;
      run(score, level, 0.05, () => ({ events: [part(form, 4, 1, { broke: form === 'skittles' })] }));
      const made = score.rig.trace.slice(before).filter((e) => e.role === 'part');
      assert.ok(made.length, `${track.id} ${form} silent`);
      assert.ok(made[0].t - at < 0.1, `${track.id} ${form} late`);
    }
    for (const e of score.logList.filter((x) => x.kind === 'part')) assert.ok(ok.has(pc(e.midi)), `${track.id} part out of key ${e.midi}`);
    assert.deepEqual(score.rig.errors, [], track.id);
    const mats = new Set(score.rig.trace.filter((e) => e.role === 'part').map((e) => e.mat));
    assert.ok(mats.size >= 12, `${track.id} only ${[...mats]}`);
  }
});

test('higher notes are higher, harder strikes are louder', () => {
  const score = make('cruachan', 3), level = levelOf('cruachan');
  run(score, level, 3);
  for (let i = 0; i < 8; i++) run(score, level, 0.05, () => ({ events: [part('flume', i, i + 1, { power: i / 8 })] }));
  const got = score.logList.filter((e) => e.kind === 'part');
  for (let i = 1; i < got.length; i++) assert.ok(got[i].midi >= got[i - 1].midi, got.map((e) => e.midi).join(' '));
  assert.ok(got[7].midi - got[0].midi >= 7);
});

test('the struck line comes back in the set piece, with more on it the more parts were hit', () => {
  const count = (n) => {
    const score = make('lyon', 3), level = levelOf('lyon');
    run(score, level, 3);
    for (let i = 0; i < n; i++) run(score, level, 0.7, () => ({ events: [part('flume', i, i + 1)] }));
    run(score, level, 0.05, () => ({ events: [{ type: 'poi', full: true, power: 0.8, poi: { id: 'p-flume', type: 'waterfall' } }], form: 1 }));
    const from = score.rig.trace.length;
    run(score, level, 14, () => ({ form: 1 }));
    return score.rig.trace.slice(from).filter((e) => e.role === 'part').length;
  };
  const few = count(3), more = count(5), all = count(8);
  assert.ok(few > 8 && more > few && all > more, `${few} ${more} ${all}`);
});

test('the stone circle leaves a loop in the order it was struck, and it keeps going', () => {
  const score = make('lyon', 3), level = levelOf('lyon');
  run(score, level, 3);
  const order = [5, 2, 7, 0];
  order.forEach((id, i) => run(score, level, 0.7, () => ({ events: [part('circle', id, i + 1)] })));
  const structures = { 'p-circle': { hits: order, visit: order, done: true } };
  run(score, level, 0.05, () => ({ events: [{ type: 'structure', poiId: 'p-circle', structure: 'stone', form: 'circle', phase: 'done', n: 4 }], extra: { structures } }));
  assert.deepEqual(score.places.loop.notes, order);
  const from = score.rig.trace.length;
  run(score, level, 120, () => ({ player: { speed: 4 }, extra: { structures } }));
  const ring = score.rig.trace.slice(from).filter((e) => e.role === 'part' && e.mat === 'lithophone');
  assert.ok(ring.length > 150 && ring.at(-1).t > score.ctx.currentTime - 5, ring.length + ' strikes');
  const want = order.map((n) => score.places.midiOf(n));
  assert.ok(ring.slice(0, 8).every((e) => want.some((m) => pc(m) === pc(e.midi))));
});

test('Rannoch by ear: each sleeping place calls from where it lies (pan east/west, brightness north/south, level near/far)', () => {
  const level = levelOf('rannoch');
  const at = (dx, dy) => { const d = Math.hypot(dx, dy); return Places.bearing({ dx, dy, d }); };
  assert.ok(at(100, 0).pan > 0.9 && at(-100, 0).pan < -0.9 && Math.abs(at(0, -100).pan) < 0.01);
  assert.ok(at(0, -100).cutoff > at(100, 0).cutoff * 3 && at(100, 0).cutoff > at(0, 100).cutoff * 3);
  assert.ok(at(30, 0).level > at(120, 0).level * 1.3 && at(400, 0).level >= 0.14);
  const score = make('rannoch', 3);
  run(score, level, 40, () => ({ extra: { rule: 'ear', awake: [], knowledge: {} } }));
  const calls = score.logList.filter((e) => e.kind === 'call');
  const chainIds = level.pois.filter((q) => level.gate.chain.includes(q.type)).map((q) => q.id);
  for (const id of chainIds) assert.ok(calls.some((c) => c.id === id), id + ' never called');
  // told apart by rhythm and shape
  const shapes = Object.values(CALLS).map((c) => JSON.stringify(c));
  assert.equal(new Set(shapes).size, shapes.length);
  assert.deepEqual(score.rig.errors, []);
});

test('the blank sheet prints audibly, the lying map is out of tune until it settles, climbs strain and resolve', () => {
  const blank = make('cairngorm', 3), cg = levelOf('cairngorm');
  run(blank, cg, 20, (t) => ({ extra: { rule: 'blank', survey: Math.min(0.5, t * 0.025) + (t > 10 ? 0.04 : 0) } }));
  assert.ok(blank.logList.filter((e) => e.kind === 'print').length > 10);
  assert.equal(blank.logList.filter((e) => e.kind === 'stamp').length, 3);
  const lies = make('cuillin', 3), cu = levelOf('cuillin');
  run(lies, cu, 4, () => ({ extra: { rule: 'lies', lie: { strength: 0.9, settled: 0 } } }));
  assert.ok(lies.rig.tune < -0.2 && lies.seq.bend > 30);
  run(lies, cu, 2, () => ({ extra: { rule: 'lies', lie: { strength: 0, settled: 1 } } }));
  assert.equal(lies.rig.tune, 0);
  assert.ok(lies.logList.some((e) => e.kind === 'true'));
  const up = make('coe', 3), co = levelOf('coe');
  run(up, co, 8, (t, k) => ({ events: k % 30 === 0 ? [{ type: 'climb', band: k / 30, dir: 1, grade: 0.3 }] : [], extra: { climb: t / 8 } }));
  run(up, co, 3, () => ({ extra: { climb: 0 } }));
  const climbs = up.logList.filter((e) => e.kind === 'climb');
  assert.ok(climbs.length >= 3 && climbs.at(-1).midi > climbs[0].midi);
  assert.ok(up.logList.some((e) => e.kind === 'climb-release'));
  for (const s of [blank, lies, up]) assert.deepEqual(s.rig.errors, []);
});

test('the glens read what the sim says: state.ear calls, contour climbs where there is no state.climb', () => {
  const score = make('rannoch', 3), level = levelOf('rannoch');
  const ear = [{ poiId: 'east', type: 'stone', key: true, dist: 100, bearing: 0 }, { poiId: 'north', type: 'cairn', key: false, dist: 20, bearing: -Math.PI / 2 }];
  run(score, level, 20, () => ({ extra: { rule: 'ear', ear } }));
  const calls = score.logList.filter((e) => e.kind === 'call');
  assert.ok(calls.some((c) => c.id === 'east' && c.pan > 0.9) && calls.some((c) => c.id === 'north' && Math.abs(c.pan) < 0.01 && c.cutoff > 4000));
  const up = make('coe', 3), co = levelOf('coe');
  run(up, co, 8, (t, k) => ({ player: { speed: 4, climb: Math.floor(t / 2) }, events: k % 45 === 44 ? [{ type: 'contour', dir: 1, index: 5, major: true }] : [] }));
  run(up, co, 3, () => ({ player: { speed: 4, climb: 0 } }));
  assert.ok(up.logList.some((e) => e.kind === 'climb') && up.logList.some((e) => e.kind === 'climb-release'));
});

test('the throw out of the whirlpool and the lift off the scoop are heard', () => {
  for (const [id, form, phase] of [['corryvreckan', 'whirlpool', 'fling'], ['cairngorm', 'scoop', 'lift']]) {
    const score = make(id, 3), level = levelOf(id);
    run(score, level, 3);
    const n = score.rig.trace.length;
    run(score, level, 0.05, () => ({ events: [{ type: 'structure', poiId: 'x', structure: 'lochan', form, phase, n: 1 }] }));
    assert.ok(score.rig.trace.length > n && score.rig.trace.slice(n).some((e) => e.role === 'part'), id);
    assert.deepEqual(score.rig.errors, []);
  }
});

test('the finale tells the sheets where it is, part by part, and only during it', () => {
  const { score, level } = record('nevis', 28, { order: NEW });
  assert.equal(score.finaleCue(-1), null);
  run(score, level, 32, () => ({ levelComplete: true, gateOpen: true, form: 4 }));
  const cues = score.seq.cues;
  assert.deepEqual(cues.map((c) => c.part), [...Array(7).fill('cameo'), 'turn', 'home', 'home', 'home', 'home', 'late', 'final']);
  assert.deepEqual(cues.slice(0, 7).map((c) => c.levelId), NEW.slice(0, 7));
  assert.deepEqual(cues.slice(0, 7).map((c) => c.index), [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(cues.filter((c) => c.part === 'home').map((c) => c.index), [0, 1, 2, 3]);
  for (let i = 0; i + 1 < cues.length; i++) assert.ok(Math.abs(cues[i].t1 - cues[i + 1].t0) < 0.02, 'a gap after ' + cues[i].part + ' ' + i);
  assert.ok(Math.abs(cues[0].t1 - cues[0].t0 - 3) < 1e-6 && Math.abs(cues[11].t1 - cues[8].t0 - 12) < 1e-6);
  const mid = score.finaleCue(cues[2].t0 + 1.5);
  assert.deepEqual(Object.keys(mid).sort(), ['index', 'levelId', 'p', 'part']);
  assert.ok(mid.part === 'cameo' && mid.index === 2 && Math.abs(mid.p - 0.5) < 1e-6);
  assert.equal(score.finaleCue(cues[cues.length - 1].t1 + 0.2), null);
  // HOME starts on the first bar of its tune, and the sheets are logged where the cue is
  const first = score.logList.find((e) => e.kind === 'theme' && e.stated && e.t >= cues[8].t0 - 0.02);
  assert.ok(first && Math.abs(first.t - cues[8].t0) < 0.02);
  assert.equal(make('lyon', 1).finaleCue(0), null);
});

test('Nevis tells the call and the answer of its tune, with other records passing in between', () => {
  const score = make('nevis', 3), level = levelOf('nevis');
  run(score, level, 110, () => ({ form: 1 }));
  const told = score.logList.filter((e) => e.kind === 'theme' && e.by === 'score').map((e) => e.phrase);
  assert.ok(told.includes('call') && told.includes('answer'), [...new Set(told)].join());
});
