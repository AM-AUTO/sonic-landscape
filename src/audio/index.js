/**
 * CONTOURS audio — public facade (v3: the rolling stone). The music lives in ./v3 (docs/ALBUM.md).
 *
 *   const audio = await createAudio(ctx, { seed });
 *   await audio.setLevel(level);   // bakes the level's drum kits in slices; hold the level start on it (or audio.ready).
 *                                  // Optional: update() also switches level when state.level changes
 *   audio.update(state);           // every frame (real-time) or every ~50 ms of audio time (offline render)
 *   audio.clock();                 // { bpm, beat, phase, bar, section } — main.js feeds phase to the sim as input.beat
 *   audio.log;                     // musical events: { t, kind, ... }
 *   audio.finaleCue();             // during the last record only, what is being HEARD right now:
 *                                  //   { part: 'cameo'|'turn'|'home'|'late'|'final', index, levelId, p } or null
 *
 * IMPORTANT — events: update(state) consumes `state.events` and nothing else carries them. A caller that steps the
 * simulation several times between audio updates must pass a state whose `events` is the concatenation of all events
 * since the previous update() — see withEvents().
 *
 * No music is scheduled by timers: everything is scheduled inside update() against ctx.currentTime with a 0.15 s
 * lookahead, so it behaves identically under an OfflineAudioContext driven by ctx.suspend(t) steps (offline, the baking
 * is done synchronously). Timers are used only to yield between slices of baking.
 */
import { createEngineV3 } from './v3/engine.js';
import * as voices from './v3/voices/index.js';
import { Score } from './v3/score.js';

/** shallow copy of a GameState with a replaced `events` array */
export function withEvents(state, events) {
  return { ...state, events };
}

/** the rolling-sound tables and the noise beds, baked in slices before anything is built that needs them */
async function bakeTables(ctx, engine) {
  const offline = typeof ctx.startRendering === 'function';
  const jobs = [];
  if (voices.Stylus && voices.Stylus.warm) jobs.push(voices.Stylus.warm(ctx.sampleRate));
  if (voices.Tape && voices.Tape.warm) jobs.push(voices.Tape.warm(ctx.sampleRate));
  if (engine.noiseWarm) jobs.push(() => engine.noiseWarm('white', 4), () => engine.noiseWarm('pink', 4));
  for (const step of jobs) {
    while (!step(offline ? 1e9 : 8)) if (!offline) await new Promise((r) => setTimeout(r, 0));
  }
}

export async function createAudio(ctx, { seed = 1 } = {}) {
  const engine = await createEngineV3(ctx, { seed });
  await voices.loadV3Worklets(ctx);
  await bakeTables(ctx, engine);
  const score = new Score(engine, { voices, seed });
  const seen = new Set();
  /** the context time of the sample leaving the speakers now (scheduled time runs ahead of it by the output latency) */
  function heardTime() {
    const now = ctx.currentTime;
    if (ctx.state === 'running' && typeof ctx.getOutputTimestamp === 'function') {
      const s = ctx.getOutputTimestamp();
      if (s && s.contextTime > 0 && s.performanceTime > 0 && typeof performance !== 'undefined') {
        const t = s.contextTime + (performance.now() - s.performanceTime) / 1000;
        if (t <= now && now - t < 1) return t;
      }
    }
    return now - (ctx.outputLatency || ctx.baseLatency || 0);
  }
  const audio = {
    ctx, engine, score,
    /** exceptions caught inside update() or a voice (the music must never take the game down) */
    errors: score.rig.errors,
    log: score.logList,
    /** returns a promise: resolved once the level's kits are baked and its record is on (hold the start on it) */
    setLevel(levelDef) { let p = null; guard(() => { p = score.setLevel(levelDef); }); return p || Promise.resolve(); },
    /** resolves when nothing is left to bake before the current level can sound */
    get ready() { return score.pending ? score.pending.promise : Promise.resolve(); },
    update(state) { guard(() => score.update(state)); },
    /** how long the record should play over the peak, asked by the game as it starts (seconds; 14 if in doubt) */
    recordSeconds(state) { let n = 14; guard(() => { n = score.recordSeconds(state); }); return Number.isFinite(n) ? n : 14; },
    clock() { return score.clock(); },
    /** the finale's clock, for the sheets to follow: part, index, levelId and how far through (p 0..1); null outside it */
    finaleCue() { let c = null; guard(() => { c = score.finaleCue(heardTime()); }); return c; },
    setMasterVolume(v) {
      score.setVolume(v);
    },
    audit() { return engine.auditReport(); },
    inspect() {
      const s = score.seq;
      return {
        track: score.track && score.track.id, section: s && s.section, bar: s && s.bar, form: s && s.form,
        energy: score.energy, woken: score.woken ? [...score.woken] : [], errors: score.rig.errors.length,
      };
    },
    dispose() {
      try { score.dispose(); } catch (e) { /* already gone */ }
      engine.dispose();
    },
  };
  function guard(fn) {
    try { fn(); } catch (e) {
      const msg = String((e && e.stack) || e);
      if (!seen.has(msg)) { seen.add(msg); console.error('[audio] update failed:', msg); }
      if (score.rig.errors.length < 30) score.rig.errors.push(msg);
    }
  }
  return audio;
}

export default createAudio;
