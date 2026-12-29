// Runs in headless Chromium. performance: sim + autopilot + src/audio/index.js in an OfflineAudioContext, in lockstep
// (audio.update every 50 ms of audio time, the sim's input.beat fed from audio.clock() as main.js does). Every state the
// audio saw is recorded; replay() plays exactly that stream into a fresh audio with only some channels connected (stems).
import { createAudio } from '../../src/audio/index.js';
import { syncV3 } from '../../src/audio/v3/voices/index.js';
import { Game } from '../../src/game/sim.js';
import { Autopilot, planChainRoute } from '../../src/game/autopilot.js';
import { LEVELS } from '../../src/world/levels/index.js';
import { Recorder, RecordShow, compactRoute, PLAYBACK_SECONDS, ALBUM_SECONDS, ALBUM_TAIL, RECORD_HOLD } from '../../src/game/record.js';

const SR = 44100, UPDATE = 0.05, DT = 1 / 60;
// after level-complete: main.js lets the cadence ring, then plays the record (the sim is frozen meanwhile), then the run-out
const RECORD_DELAY = 2.2, RUN_OUT = 14;
const MAX_TAIL = RECORD_DELAY + ALBUM_SECONDS + ALBUM_TAIL + RECORD_HOLD + RUN_OUT;
let REC = null;

function cloner(keep) {
  return function clone(v, memo = new Map()) {
    if (v === null || typeof v !== 'object' || keep.has(v)) return v;
    if (memo.has(v)) return memo.get(v);
    let o;
    if (ArrayBuffer.isView(v)) o = v.length > 4096 ? v : v.slice();
    else if (Array.isArray(v)) { o = []; memo.set(v, o); for (const x of v) o.push(clone(x, memo)); return o; }
    else if (v instanceof Map) { o = new Map(); memo.set(v, o); for (const [k, x] of v) o.set(k, clone(x, memo)); return o; }
    else if (v instanceof Set) o = new Set(v);
    else { o = Object.create(Object.getPrototypeOf(v)); memo.set(v, o); for (const k of Object.keys(v)) o[k] = clone(v[k], memo); return o; }
    memo.set(v, o);
    return o;
  };
}

/** disconnect the input of every channel not in `solo` (null = keep all); works for channels made later too */
function applySolo(engine, solo, names) {
  const seen = new Set();
  const treat = (ch) => {
    if (seen.has(ch.name)) return ch;
    seen.add(ch.name); names.add(ch.name);
    if (solo && !solo.includes(ch.name)) ch.input.disconnect();
    return ch;
  };
  for (const ch of engine.channels.values()) treat(ch);
  const orig = engine.channel;
  engine.channel = (name, opts) => treat(orig(name, opts));
}

const EVENT_KEYS = ['type', 'full', 'kind', 'impact', 'airTime', 'onBeat', 'n', 'progress', 'speed', 'cover', 'power', 'quality', 'gesture', 'poiId', 'deg', 'from', 'to'];
const FREQUENT = new Set(['roll', 'contour', 'grid', 'cover']);
function traceEvent(e, t) {
  const o = { t: +t.toFixed(3) };
  for (const k of EVENT_KEYS) if (e[k] !== undefined && typeof e[k] !== 'object' && typeof e[k] !== 'function') o[k] = e[k];
  if (e.poi) { if (typeof e.poi === 'string') o.poiId = e.poi; else { o.poiId = e.poi.id; o.poiType = e.poi.type; } }
  return o;
}

async function session(id, { seed, length, solo, names, tick }) {
  const ctx = new OfflineAudioContext(2, Math.ceil(length * SR), SR);
  const audio = await createAudio(ctx, { seed, music: 'score' });
  if (audio.engine && audio.engine.ready) await audio.engine.ready;
  applySolo(audio.engine, solo, names);
  const idx = LEVELS.findIndex((l) => l.id === id);
  audio.setLevel(LEVELS[idx]);
  const cost = { total: 0, max: 0, n: 0 };
  const update = (state) => {
    const a = performance.now();
    audio.update(state);
    const d = performance.now() - a; cost.total += d; cost.n++; if (d > cost.max) cost.max = d;
  };
  let fatal = null;
  tick(0, audio, update);
  const at = (k) => {
    const t = k * UPDATE;
    if (t >= length - 0.01) return;
    ctx.suspend(t).then(async () => {
      try { tick(k, audio, update); await syncV3(ctx); } catch (e) { fatal = fatal || String(e.stack || e); }
      at(k + 1);
      ctx.resume();
    });
  };
  await syncV3(ctx);
  at(1);
  const buf = await ctx.startRendering();
  if (fatal) throw new Error(fatal);
  return { audio, buf, cost };
}

async function upload(buf, end, name) {
  const n = Math.min(buf.length, Math.round(end * SR)), out = new Float32Array(n * 2);
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  for (let i = 0; i < n; i++) { out[2 * i] = L[i]; out[2 * i + 1] = R[i]; }
  const res = await fetch('/__upload/' + name, { method: 'POST', body: out.buffer });
  if (!res.ok) throw new Error('upload failed ' + res.status);
}

window.levelIds = () => LEVELS.map((l) => l.id);

window.perform = async (id, { seconds = 120, seed = 1, name = id, routes = {} } = {}) => {
  const t0 = performance.now();
  const idx = LEVELS.findIndex((l) => l.id === id);
  if (idx < 0) throw new Error('no level ' + id);
  const before = LEVELS.slice(0, idx).map((l) => l.id);
  const game = new Game({ levels: LEVELS, progress: { unlocked: LEVELS.slice(0, idx + 1).map((l) => l.id), completed: before, fragments: before, notes: [] } });
  game.loadLevel(idx);
  const plan = planChainRoute(game.world, game.level);
  const ap = new Autopilot(game.world, plan, { seed });
  const keep = new Set([game.world, game.level, ...(game.level.pois || []), ...(game.world.pois || []), game.state.trail]);
  const clone = cloner(keep);
  const frames = [], updates = [], events = [], counts = {}, names = new Set();
  let simT = 0, completeT = null, apDoneT = null;
  const recorder = new Recorder();
  let show = null, shown = false, recordAt = null, recordEndT = null, route = null, playbackNow = null;
  const final = idx === LEVELS.length - 1;
  const length = seconds + MAX_TAIL;
  // --seconds caps the run; a finished level plays on through its record and run-out
  // the game asks the music how long a side's record needs (as src/main.js does)
  let recordSeconds = final ? ALBUM_SECONDS + ALBUM_TAIL : PLAYBACK_SECONDS, audioRef = null;
  const end = () => (completeT !== null ? Math.min(length, completeT + RECORD_DELAY + recordSeconds + RECORD_HOLD + RUN_OUT) : seconds);
  const startRecord = () => {
    route = recorder.samples.length ? compactRoute(recorder) : null;
    if (!final) {
      recordSeconds = audioRef?.recordSeconds?.(game.state) || PLAYBACK_SECONDS;
      return new RecordShow({ rec: recorder, seconds: recordSeconds });
    }
    // the album record: the other sheets from routes rendered earlier, this run's where there is none
    return new RecordShow({ album: LEVELS.map((l) => ({ levelId: l.id, route: l.id === id ? route : routes[l.id] || route })) });
  };
  const tick = (k, audio, update) => {
    audioRef = audio;
    const t = k * UPDATE;
    if (t >= end()) { return; }
    const merged = [];
    while (simT + DT <= t + 1e-6) {
      if (completeT !== null && !shown && simT >= completeT + RECORD_DELAY) { show = startRecord(); shown = true; recordAt = simT; playbackNow = show.update(0).playback; merged.length = 0; }
      if (show) {                                    // the record screen: the sim stands still
        const r = show.update(DT); simT += DT; playbackNow = r.playback;
        if (r.done) { show = null; playbackNow = null; recordEndT = simT; }
        continue;
      }
      let inp = null;
      if (completeT === null) {
        const clk = audio.clock ? audio.clock() : null;
        inp = ap.done ? { x: 0, y: 0, hop: false, grip: false, run: false, rest: false } : ap.input(game.state);
        if (clk && Number.isFinite(clk.phase)) inp = { ...inp, beat: clk.phase };
        if (ap.done && apDoneT === null) apDoneT = simT;
      }
      game.step(inp, DT); simT += DT;
      if (!recorder.closed) recorder.push(game.state);
      for (const e of game.state.events) {
        merged.push(e);
        counts[e.type] = (counts[e.type] || 0) + 1;
        if (!FREQUENT.has(e.type)) events.push(traceEvent(e, simT));
        if (e.type === 'level-complete') completeT = simT;
      }
    }
    const s = game.state, p = s.player;
    const frame = clone({ ...s, events: playbackNow ? [] : merged, world: s.world, level: s.level });
    if (playbackNow) frame.playback = JSON.parse(JSON.stringify(playbackNow));
    frames[k] = frame;
    update(frame);
    const clk = audio.clock ? audio.clock() : null;
    updates.push({
      t: +t.toFixed(3), speed: +(p.speed || 0).toFixed(3), elev: +(p.elevation || 0).toFixed(1), z: +(p.z || 0).toFixed(3), air: p.airborne ? 1 : 0,
      x: +p.x.toFixed(2), y: +p.y.toFixed(2),
      ...(clk ? { cbpm: clk.bpm, beat: Number.isFinite(clk.beat) ? +clk.beat.toFixed(3) : null, bar: clk.bar, section: clk.section } : {}),
      ...(s.form !== undefined ? { form: s.form } : {}), ...(s.gateOpen ? { gateOpen: 1 } : {}),
    });
  };
  const { audio, buf, cost } = await session(id, { seed, length, solo: null, names, tick });
  const endT = end();
  await upload(buf, endT, name);
  REC = { id, seed, frames, length, endT, names };
  const safe = (v) => { try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; } };
  let inspect = null; try { inspect = audio.inspect ? safe({ section: audio.inspect().section, stats: audio.inspect().stats }) : null; } catch (e) { /* optional */ }
  return {
    id, seed, seconds: endT, cap: seconds, completeT, record: recordAt === null ? null : { at: +recordAt.toFixed(2), seconds: recordSeconds, endT: recordEndT && +recordEndT.toFixed(2), albumRoutes: final ? LEVELS.filter((l) => routes[l.id]).length : undefined }, route, autopilotDoneT: apDoneT, waypoints: plan.length, waypointsFailed: (ap.failed || []).length,
    gateOpen: !!game.state.gateOpen, form: game.state.form ?? null, events, eventCounts: counts, updates,
    log: safe((audio.log || []).slice(0, 5000)), logTotal: (audio.log || []).length, hasClock: !!audio.clock,
    errors: (audio.errors || []).slice(0, 10), channels: [...names], inspect,
    updateMs: { mean: +(cost.total / Math.max(1, cost.n)).toFixed(3), max: +cost.max.toFixed(1) }, wallSeconds: +((performance.now() - t0) / 1000).toFixed(1),
  };
};

/** replay the last performance with only `solo` channels connected ([] = everything that does not go through a channel) */
window.replay = async (solo, name) => {
  if (!REC) throw new Error('perform() first');
  const { id, seed, frames, length, endT, names } = REC;
  const tick = (k, audio, update) => { if (frames[k]) update(frames[k]); };
  const { audio, buf } = await session(id, { seed, length: Math.min(length, endT + 0.05), solo, names: new Set(), tick });
  await upload(buf, endT, name);
  return { errors: (audio.errors || []).slice(0, 5) };
};
window.__ready = true;
