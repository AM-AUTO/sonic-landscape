// Engine benchmark page: the real v3 score over a chosen engine, driven by a synthetic "stone at full tilt, gate open" state
// stream (deterministic, independent of the sim) so that before / after renders play the same music.
import { loadV3Worklets } from '../../src/audio/v3/voices/base.js';
import * as voices from '../../src/audio/v3/voices/index.js';
import { Score } from '../../src/audio/v3/score.js';
import { LEVELS } from '../../src/world/levels/index.js';

const factory = async (which) => (which === 'old'
  ? (await import('../../src/audio/engine.js')).createEngine
  : (await import('../../src/audio/v3/engine.js')).createEngineV3);

/** a voice class that does nothing, to price the real one */
const Stub = new Proxy(class {}, { construct: () => new Proxy({}, { get: (t, k) => (k === 'sync' ? () => Promise.resolve() : k === 'then' ? undefined : () => {}) }) });

window.bench = async ({ engine: which, mode = 'peak', level = 'cruachan', seconds = 20, seed = 1, upload = null, stub = [], sync = true, diag = null }) => {
  const make = await factory(which);
  const ctx = new OfflineAudioContext(2, 44100 * seconds, 44100);
  const engine = await make(ctx, { seed });
  if (engine.ready) await engine.ready;
  let score = null;
  const lv = LEVELS.find((l) => l.id === level);
  let updateMs = 0;
  if (mode !== 'idle') {
    await loadV3Worklets(ctx);
    const V = { ...voices };
    for (const n of stub) V[n] = Stub;
    score = new Score(engine, { voices: V, seed });
    score.setLevel(lv);
  }
  const chain = (lv.gate && lv.gate.chain) || [];
  const el = lv.elevation || { min: 0, max: 800 };
  const state = (k) => {
    const t = k * 0.05, events = [];
    if (k % 40 === 20) events.push({ type: 'contour', dir: 1, index: 3, major: k % 160 === 20, elevation: 200, speed: 7 });
    if (k % 130 === 90) events.push({ type: 'land', impact: 0.6, airTime: 0.4, cover: 1, onBeat: true });
    return { t, level: lv, events, form: chain.length, gateOpen: true, levelComplete: false, chainProgress: chain.map((type) => ({ type, resonating: true })), proximity: [],
      player: { x: 100 + t * 6, y: 100, vx: 7, vy: 0, speed: 7, heading: 0, elevation: el.min + (el.max - el.min) * (0.5 + 0.4 * Math.sin(t / 3)), vz: 20 * Math.cos(t / 3), cover: 1, moving: true, still: 0, airborne: false, slip: k % 100 < 20 ? 0.6 : 0, spin: { rate: 13 } } };
  };
  let fatal = null;
  const tick = (k) => { if (!score) return; const a = performance.now(); score.update(state(k)); updateMs += performance.now() - a; };
  tick(0);
  if (diag) {
    if (diag.rwet !== undefined) engine.fx.reverb.setWet(diag.rwet, 0);
    if (diag.dwet !== undefined) engine.fx.delay.setWet(diag.dwet, 0);
    if (diag.width !== undefined) engine.masterNodes.master.port.postMessage({ width: diag.width, govern: diag.govern !== false });
  }
  const solo = () => { if (diag && diag.only) for (const [n, c] of engine.channels) if (!diag.only.includes(n)) c.input.disconnect(); };
  solo();
  if (score) await voices.syncV3(ctx);
  const at = (k) => {
    if (k * 0.05 >= seconds - 0.01) return;
    ctx.suspend(k * 0.05).then(async () => { try { tick(k); if (score && sync) await voices.syncV3(ctx); } catch (e) { fatal = String(e.stack || e); } at(k + 1); ctx.resume(); });
  };
  at(1);
  const t0 = performance.now();
  const buf = await ctx.startRendering();
  const wall = (performance.now() - t0) / 1000;
  if (upload) {
    const L = buf.getChannelData(0), R = buf.getChannelData(1), out = new Float32Array(buf.length * 2);
    for (let i = 0; i < buf.length; i++) { out[2 * i] = L[i]; out[2 * i + 1] = R[i]; }
    await fetch('/__upload/' + upload, { method: 'POST', body: out.buffer });
  }
  return { ratio: +(seconds / wall).toFixed(2), wall: +wall.toFixed(2), updateMs: Math.round(updateMs), errors: fatal ? [fatal] : score ? score.rig.errors.slice(0, 3) : [], section: score && score.seq.section };
};
window.__ready = true;
