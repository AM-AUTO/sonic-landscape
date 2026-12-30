/**
 * The owls: one bird to a glen, over whichever music is playing. Their recordings are not in the repository (rights unknown);
 * without them this is silent and nothing else changes.
 *
 *   far      now and then a call, tuned to the chord, from the side where a place you still need lies
 *   cloud    its steady part held in grains an octave or two down: comes up as places wake, a voice under the music
 *   wake     the call at quarter speed, then chopped on the sixteenths until it closes up
 *   break    a wall or a stone brought down tears a piece off it; a shock tears more
 *   power    the call backwards into the change
 *   gate     the calls come twice as often each few bars until she opens
 *   land     (Cruachan) its trill is the sound of a ball coming to rest, so every hard landing sets it off
 */
import { mulberry32 } from '../core/rng.js';
/** cries: [from, to] s; hz: pitch of the cry where it has one; steady: what the cloud is made of */
export const CAST = Object.freeze({
  corryvreckan: { file: 'owl-barred', hz: 622, cries: [[0, 3.6], [3.65, 5.25]], steady: [2.42, 3.4], far: [26, 50], cloud: 0, level: 0.8 },
  cruachan: { file: 'owl-western-screech', hz: 868, cries: [[0, 2.58], [4.68, 6.88], [2.63, 4.63]], steady: [4.85, 6.7], far: [16, 30], cloud: 0.7, land: true, level: 0.9 },
  lyon: { file: 'owl-long-eared', hz: 389, cries: [[0, 0.7], [0.75, 1.45], [1.5, 2.25]], steady: [0.12, 0.5], far: [9, 16], cloud: 1, level: 1 },
  cuillin: { file: 'owl-eastern-screech', hz: 845, cries: [[0, 1.3], [1.35, 2.75], [2.8, 4.05]], steady: [0.15, 1.05], far: [15, 28], cloud: 0.8, level: 0.9 },
  rannoch: { file: 'owl-short-eared', hz: 0, cries: [[0, 0.4], [0.45, 0.87], [0.92, 1.26], [1.31, 1.61]], steady: [0.5, 0.75], far: [10, 22], cloud: 0.5, level: 1.4 },
  cairngorm: { file: 'owl-snowy', hz: 470, cries: [[0, 0.45], [0.5, 0.9], [0.95, 1.38], [1.43, 1.86]], steady: [1.03, 1.28], far: [12, 24], cloud: 1.1, level: 1 },
  coe: { file: 'owl-barn', hz: 0, cries: [[0, 1.48], [1.53, 2.71], [2.76, 3.82]], steady: [0.2, 1.1], far: [24, 44], cloud: 0.45, level: 0.6 },
  nevis: { file: 'owl-great-horned', hz: 330, cries: [[0, 3.4], [3.45, 6.9]], steady: [4.95, 5.4], far: [16, 30], cloud: 0.9, level: 0.7, young: { file: 'owl-fledgling', hz: 1940, cries: [[0, 0.62], [0.67, 1.27]] } },
});
/** the rate that puts a cry of `hz` on the nearest of the chord's notes, `oct` octaves away from where it was sung */
export function tuneTo(hz, pcs, oct = 0) {
  if (!hz || !pcs || !pcs.length) return 2 ** oct; const m = 69 + 12 * Math.log2(hz / 440); let best = 99;
  for (const p of pcs) { let d = (((p - m) % 12) + 12) % 12; if (d > 6) d -= 12; if (Math.abs(d) < Math.abs(best)) best = d; } return 2 ** (oct + best / 12);
}
export function createOwls(ctx, dest, { seed = 1, load = null } = {}) {
  const rnd = mulberry32((seed * 2654435761) >>> 0), out = ctx.createGain(), dry = ctx.createGain(), room = ctx.createConvolver(), wet = ctx.createGain(), cloud = ctx.createGain(), tone = ctx.createBiquadFilter(); out.gain.value = 1; wet.gain.value = 0.9; cloud.gain.value = 0;
  { const sr = ctx.sampleRate, n = Math.floor(sr * 4.5), b = ctx.createBuffer(2, n, sr); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let z = 0; for (let i = 0; i < n; i++) { const t = i / sr, k = 0.12 + 0.5 * Math.exp(-t * 1.6); z += ((rnd() * 2 - 1) - z) * k; d[i] = z * Math.exp(-t * 1.5) * Math.min(1, t * 40); } } room.buffer = b; }
  tone.type = 'lowpass'; tone.frequency.value = 1500; cloud.connect(tone); tone.connect(dry); tone.connect(room); dry.connect(out); room.connect(wet); wet.connect(out); out.connect(dest);
  const got = new Map(), base = new URL('../../assets/sounds/', import.meta.url);
  const fetched = load || ((file) => fetch(new URL(file + '.wav', base)).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).then((a) => ctx.decodeAudioData(a)));
  const recording = (file) => { if (!got.has(file)) got.set(file, fetched(file).then((f) => { const b = ctx.createBuffer(1, f.length, f.sampleRate), x = f.getChannelData(0), y = b.getChannelData(0); for (let i = 0; i < x.length; i++) y[i] = x[x.length - 1 - i]; return { f, b, secs: f.length / f.sampleRate }; }).catch(() => null)); return got.get(file); };
  let bird = null, sound = null, young = null, run = 0, nextFar = 0, nextGrain = 0, lastT = -1, lastTear = -9, lastLand = -9, live = 0, ended = false, joined = false; const log = [];
  /** one piece of a recording. back = backwards */
  function play(S, [a, b], { at = 0, rate = 1, amp = 0.2, pan = 0, far = 0.7, back = false, to = null } = {}) {
    if (!S || live > 26) return; const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner(), t = Math.max(ctx.currentTime + 0.005, at), len = (b - a) / rate, e = Math.min(0.02, len * 0.2); s.buffer = back ? S.b : S.f; s.playbackRate.setValueAtTime(rate, t); if (to) s.playbackRate.linearRampToValueAtTime(to, t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + e); g.gain.setValueAtTime(amp, t + len - e); g.gain.linearRampToValueAtTime(0, t + len); p.pan.value = Math.max(-1, Math.min(1, pan)); s.connect(g); g.connect(p); const d = ctx.createGain(), w = ctx.createGain(); d.gain.value = 1 - far * 0.8; w.gain.value = 0.25 + far; p.connect(d); d.connect(dry); p.connect(w); w.connect(room);
    s.start(t, back ? S.secs - b : a, (b - a) * (to ? 1.5 : 1) + 0.05); s.stop(t + len + 0.03); live++; s.onended = () => { live--; for (const q of [s, g, p, d, w]) q.disconnect(); };
  }
  const cry = (k) => bird.cries[k === undefined ? Math.floor(rnd() * bird.cries.length) : k % bird.cries.length];
  /** a cry chopped on the sixteenths: each piece half as long as the last pair, climbing */
  function tear(at, six, amp, n, pcs, pan = 0) { const [a, b] = cry(), r = tuneTo(bird.hz, pcs); let t = at, len = six * 2; for (let i = 0; i < n; i++) { const L = Math.max(0.018, Math.min(len, b - a - 0.02)); play(sound, [a, a + L * r > b ? b : a + L * r], { at: t, rate: r * (1 + 0.03 * i), amp: amp * (0.6 + 0.4 * i / n), pan: pan + (i & 1 ? 0.35 : -0.35), far: 0.25 }); t += L; if (i & 1) len *= 0.62; } }
  return {
    log, out, get bird() { return bird; }, get ready() { return !!sound; }, volume(v) { out.gain.setTargetAtTime(v, ctx.currentTime, 0.04); },
    async load(def) { const me = ++run, c = CAST[def.id]; bird = sound = young = null; ended = joined = false; lastT = -1; cloud.gain.setTargetAtTime(0, ctx.currentTime, 0.3); if (!c) return; const [s, y] = await Promise.all([recording(c.file), c.young ? recording(c.young.file) : null]); if (me !== run) return; bird = c; sound = s; young = y; nextFar = ctx.currentTime + 9 + rnd() * 6; },
    /** clock { bpm, beat }; pcs = pitch classes the music allows now; soft = the rack is playing, which has an owl of its own */
    update(state, clock, pcs, soft = false) {
      if (!bird || !sound) return; const now = ctx.currentTime, p = state.player || {}, six = 15 / (clock.bpm || 120), grid = now + 0.02 + ((Math.ceil((clock.beat || 0) * 4) - (clock.beat || 0) * 4) % 1) * six, V = 0.4 * bird.level * (soft ? 0.8 : 1), moving = state.t !== lastT; lastT = state.t;
      const awake = (state.awake || []).length, opening = state.gate && state.gate.phase === 'opening', chain = (state.world && state.world.gate && state.world.gate.chain && state.world.gate.chain.length) || 3, over = !!state.levelComplete || !!state.playback;
      cloud.gain.setTargetAtTime(over || !moving || soft ? 0 : bird.cloud * bird.level * 0.18 * Math.min(1, 0.12 + 0.88 * awake / chain) * (0.55 + 0.45 * Math.min(1, (p.speed || 0) / 14)), now, 1.2); tone.frequency.setTargetAtTime(700 + 1900 * Math.min(1, (p.speed || 0) / 20), now, 0.5);
      if (moving && !over && bird.cloud && !soft) for (nextGrain = Math.max(nextGrain, now); nextGrain < now + 0.15; nextGrain += 0.075 + rnd() * 0.05) {   // the cloud: held, on two of the chord's notes at once
        const [a, b] = bird.steady, note = bird.hz && pcs && pcs.length ? [pcs[Math.floor(rnd() * pcs.length)]] : null, r = tuneTo(bird.hz, note, rnd() < 0.5 ? -1 : -2) * (1 + (rnd() - 0.5) * 0.012), L = Math.min((b - a) * 0.8, 0.26 * r), s = a + rnd() * (b - a - L); if (live > 20) continue;
        const q = ctx.createBufferSource(), g = ctx.createGain(), z = ctx.createStereoPanner(), D = L / r; q.buffer = sound.f; q.playbackRate.value = r; g.gain.setValueAtTime(0, nextGrain); g.gain.linearRampToValueAtTime(1, nextGrain + D / 2); g.gain.linearRampToValueAtTime(0, nextGrain + D); z.pan.value = rnd() * 1.6 - 0.8; q.connect(g); g.connect(z); z.connect(cloud); q.start(nextGrain, s, L); live++; q.onended = () => { live--; q.disconnect(); g.disconnect(); z.disconnect(); };
      }
      for (const e of state.events || []) {
        if (e.type === 'poi' && e.full) { play(sound, cry(0), { at: grid, rate: tuneTo(bird.hz, pcs, -2), amp: V * 1.3, far: 0.9 }); tear(grid + six * 8, six, V * 1.2, 14, pcs); log.push([now, 'wake']); }
        else if (e.type === 'part' && e.broke && e.structure !== 'dyke' && now - lastTear > 0.3) { lastTear = now; const [a, b] = cry(e.note), r = tuneTo(bird.hz, pcs, -1) * 2 ** ((e.note || 0) % 5 / 12 * 2); play(sound, [a, Math.min(b, a + 0.35)], { rate: r, to: r * 0.6, amp: V * 1.1, far: 0.5, pan: rnd() - 0.5 }); log.push([now, 'break']); }
        else if (e.type === 'shock' && e.kind && now - lastTear > 0.6) { lastTear = now; tear(grid, six, V * (0.7 + 0.6 * e.power), 6 + Math.min(10, e.n || 0), pcs); log.push([now, 'shock']); }
        else if (e.type === 'power' && e.kind) { play(sound, cry(), { rate: tuneTo(bird.hz, pcs, -1), amp: V * 1.4, back: true, far: 0.6 }); log.push([now, 'power']); }
        else if (e.type === 'land' && bird.land && e.impact > 0.3 && now - lastLand > 3) { lastLand = now; play(sound, bird.cries[0], { rate: tuneTo(bird.hz, pcs), amp: V * (0.4 + 0.7 * e.impact), far: 0.35, pan: rnd() * 0.8 - 0.4 }); log.push([now, 'land']); }
      }
      if (state.levelComplete && !ended) { ended = true; if (joined) { play(sound, cry(0), { at: now + 2.5, rate: tuneTo(bird.hz, pcs, -1), amp: V, far: 1 }); if (young) [5, 7.2, 8.1].forEach((d, i) => play(young, bird.young.cries[i % 2], { at: now + d, rate: tuneTo(bird.young.hz, pcs, i === 2 ? 0 : -1), amp: V * 0.5, far: 0.9, pan: 0.5 })); log.push([now, 'end']); } } joined = true;
      if (moving && !over && now >= nextFar) {
        // from the side of a place still needed, so it can be followed
        const near = (state.chainProgress || []).filter((c) => !c.resonating && c.nearest).map((c) => c.nearest)[0], v = Math.hypot(p.vx || 0, p.vy || 0); let pan = rnd() * 1.4 - 0.7, close = 0.3; if (near) { const dx = near.x - p.x, dy = near.y - p.y, d = Math.hypot(dx, dy) || 1; if (v > 1) pan = 0.9 * (p.vx * dy - p.vy * dx) / (v * d); close = Math.max(0, 1 - d / 160); }
        play(sound, cry(), { at: grid, rate: tuneTo(bird.hz, pcs, rnd() < 0.25 ? -1 : 0), amp: V * (0.35 + 0.6 * close), pan, far: 0.95 - 0.5 * close }); log.push([now, 'far', +pan.toFixed(2)]);
        const [lo, hi] = bird.far; nextFar = now + (opening ? Math.max(0.5, 5 * (1 - (state.gate.p || 0))) : lo + rnd() * (hi - lo));
      }
      if (opening && nextFar > now + 5) nextFar = now + 1;
      if (log.length > 200) log.splice(0, 100);
    },
    dispose() { run++; bird = null; out.disconnect(); },
  };
}
