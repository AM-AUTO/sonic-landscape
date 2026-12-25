// Plays every patch over the recorded run and looks for faults (clipping, silence, runaway, cost). node tools/desk/check.mjs [out dir]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { Rack, signals, TYPES, RACK } from '../../desk/rack.js';
import { PATCHES, PLACES } from '../../desk/patches.js';
const out = process.argv[2], SEC = 28, SR = 44100, ride = JSON.parse(readFileSync(new URL('../../desk/ride.json', import.meta.url)));
const ok = (a, side) => { const [m, j] = a.split('.'), r = RACK.find((x) => x.id === m); return r && TYPES[r.type][side].includes(j); };
for (const p of PATCHES) {
  for (const [a, b] of p.cables) if (!ok(a, 'outs') || !ok(b, 'ins')) console.log('BAD CABLE', p.id, a, b);
  for (const k in p.knobs) { const [m, j] = k.split('.'), d = TYPES[RACK.find((x) => x.id === m).type].knobs.find((x) => x.id === j); if (!d || p.knobs[k] < d.min || p.knobs[k] > d.max) console.log('BAD KNOB', p.id, k); }
  const r = new Rack(SR); r.patch(p, true); const n = SEC * SR, L = new Float32Array(n), R = new Float32Array(n), f0 = Math.round(ride.cuts.find((c) => c[1] === Object.keys(PLACES).find((k) => PLACES[k] === p.id))[0] * 30), t0 = f0 / 30, step = SR / 30; let e = ride.events.findIndex((x) => x[0] >= t0); const c0 = performance.now(); const faults = new Set();
  for (let f = 0; f * step < n; f++) {
    r.land = signals(ride.frames[(f0 + f) % ride.frames.length], ride.whirl);
    while (e >= 0 && e < ride.events.length && ride.events[e][0] < t0 + f / 30) { r.gate(ride.events[e][1], ride.events[e][2]); e++; }
    const a = f * step, b = Math.min(n, a + step); r.process(L.subarray(a, b), R.subarray(a, b), b - a); if (r.fault) faults.add(r.fault);
  }
  const cost = (performance.now() - c0) / SEC / 10, db = (x) => (20 * Math.log10(x + 1e-9)).toFixed(1), W = SR, win = []; let pk = 0, clip = 0;
  for (let i = 0; i + W <= n; i += W) { let s = 0; for (let j = i; j < i + W; j++) { s += (L[j] ** 2 + R[j] ** 2) / 2; pk = Math.max(pk, Math.abs(L[j])); if (Math.abs(L[j]) > 0.84) clip++; } win.push(Math.sqrt(s / W)); }
  const s = [...win].sort((a, b) => a - b); console.log(p.id.padEnd(9), 'median', db(s[s.length >> 1]), 'quiet', db(s[2]), 'loud', db(s.at(-2)), 'peak', db(pk), 'at limit', (clip / n * 100).toFixed(2) + '%', 'cpu', cost.toFixed(0) + '%', faults.size ? 'FAULT ' + [...faults] : '');
  if (out) { mkdirSync(out, { recursive: true }); const b = Buffer.alloc(n * 8); for (let i = 0; i < n; i++) { b.writeFloatLE(L[i], i * 8); b.writeFloatLE(R[i], i * 8 + 4); } writeFileSync(`${out}/${p.id}.f32`, b); }
}
