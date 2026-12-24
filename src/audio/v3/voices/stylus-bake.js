/**
 * What the stylus reads: two tone tables (rich detuned partial stacks whose formant climbs along the table, so the
 * playhead position is a timbre) and one bank of struck impacts per ground material. Pure: Node tests import it.
 */
import { mulberry32 } from '../../../core/rng.js';
import { mode, burst, peakOf, filterInPlace, runGen } from './bake-util.js';
import { SINE, SINE_N } from '../worklets/util.js';

export const TABLE_SECONDS = 2.2;

function* toneTable(sr, ref, harmonics, rng) {
  const n = Math.ceil(TABLE_SECONDS * sr), out = new Float32Array(n);
  const BLOCK = 128;
  for (let h = 1; h <= harmonics; h++) {
    for (let copy = 0; copy < 2; copy++) {
      const det = copy ? 1 + (0.0022 + 0.0022 * rng()) * (h % 2 ? 1 : -1) / Math.sqrt(h) : 1;
      const f = ref * h * det;
      if (f > sr * 0.4) continue;
      const inc = f / sr, base = (copy ? 0.55 : 1) / Math.pow(h, 1.25);
      let ph = copy ? rng() : (h % 3) * 0.13, amp = 0;
      for (let i = 0; i < n; i += BLOCK) {
        // the formant: a mouth opening from dark to nasal as the playhead climbs
        const u = i / n, F = 320 * Math.pow(7.5, u), F2 = 1150 + 1500 * u;
        const fm = f * (ref > 200 ? 0.5 : 1);
        const d1 = (fm - F) / (F * 0.3), d2 = (fm - F2) / 420;
        const next = base * (0.55 + 2.4 * Math.exp(-d1 * d1) + 1.1 * u * Math.exp(-d2 * d2)) * (h % 2 === 0 ? 0.7 + 0.3 * u : 1);
        const step = (next - amp) / BLOCK, end = Math.min(n, i + BLOCK);
        for (let j = i; j < end; j++) {
          amp += step;
          const p = ph * SINE_N, k = p | 0;
          out[j] += (SINE[k] + (SINE[k + 1] - SINE[k]) * (p - k)) * amp;
          ph += inc; if (ph >= 1) ph -= 1;
        }
      }
    }
    yield;
  }
  // gentle saturation, then a level: RMS 0.25
  let e = 0, m = 0;
  for (let i = 0; i < n; i++) e += out[i] * out[i];
  const k = 0.42 / Math.sqrt(e / n || 1);
  for (let i = 0; i < n; i++) { out[i] = Math.tanh(out[i] * k); m += out[i]; }
  m /= n;
  let e2 = 0;
  for (let i = 0; i < n; i++) { out[i] -= m; e2 += out[i] * out[i]; }
  const g = 0.25 / Math.sqrt(e2 / n || 1);
  for (let i = 0; i < n; i++) out[i] *= g;
  return out;
}

export const bakeTones = (sr, seed) => runGen(bakeTonesGen(sr, seed));
export function* bakeTonesGen(sr, seed = 11) {
  const rng = mulberry32(seed), half = sr / 2;              // nothing in them is above 4 kHz
  const lo = yield* toneTable(half, 110, 30, rng), hi = yield* toneTable(half, 440, 9, rng);
  return { lo, hi, refLo: 110, refHi: 440, rate: 0.5 };
}

/** material ids are the COVER codes, plus ice */
export const MATERIAL_NAMES = ['heather', 'gravel', 'peat', 'scree', 'gabbro', 'snow', 'wood', 'water', 'ice', 'slab', 'ice'];
export const MATERIAL_IDS = Object.freeze({
  moor: 0, heather: 0, path: 1, gravel: 1, bog: 2, peat: 2, scree: 3, crag: 4, gabbro: 4, snow: 5, wood: 6,
  shallow: 7, water: 7, deep: 8, ice: 8, rock: 9, slab: 9,
});

const SLOT_SEC = 0.11, SLOTS = 14;

/** one impact of a material into b (length = one slot) */
export function impact(name, b, sr, r) {
  const u = (a, z) => a + r() * (z - a), at = (s) => Math.round(s * sr);
  switch (name) {
    case 'gravel': {
      // many small sharp stones going under
      const n = 7 + (r() * 7 | 0);
      for (let i = 0; i < n; i++) {
        const t = i === 0 ? 0 : r() * r() * 0.055, a = i === 0 ? 1 : u(0.2, 0.75);
        burst(b, sr, r, at(t), { fc: u(1500, 4200), q: u(1.5, 4), amp: a * 2.2, decay: u(0.0009, 0.0035) });
        if (r() < 0.45) mode(b, sr, at(t), u(1100, 3200), a * 0.35, u(0.0015, 0.005));
      }
      burst(b, sr, r, 0, { fc: 420, q: 0.8, amp: 0.55, decay: 0.012 });
      break;
    }
    case 'heather': {
      // a dry brushing: soft, no single hard edge
      burst(b, sr, r, 0, { fc: u(3000, 4600), q: 0.7, amp: 0.8, decay: u(0.018, 0.035), attack: u(0.006, 0.016) });
      for (let i = 0, n = 10 + (r() * 12 | 0); i < n; i++) burst(b, sr, r, at(u(0.002, 0.075)), { fc: u(2200, 6000), q: u(2, 6), amp: u(0.3, 1.1), decay: u(0.0006, 0.002) });
      burst(b, sr, r, 0, { fc: 190, q: 1.2, amp: 0.45, decay: 0.014, attack: 0.003 });
      break;
    }
    case 'water': {
      // bubbles pinched off, a little splash
      for (let i = 0, n = 2 + (r() * 4 | 0); i < n; i++) {
        const f = u(380, 1500);
        mode(b, sr, at(i === 0 ? 0 : u(0.004, 0.06)), f, i === 0 ? 1 : u(0.3, 0.8), u(0.009, 0.028), { sweepTo: f * u(1.5, 2.3), sweepT: u(0.02, 0.05) });
      }
      burst(b, sr, r, 0, { fc: u(1500, 3000), q: 0.6, amp: 0.45, decay: 0.022, attack: 0.004 });
      break;
    }
    case 'ice': {
      // glassy: a crack, then the sheet ringing and flexing downwards
      burst(b, sr, r, 0, { fc: 5200, q: 0.9, amp: 1.3, decay: 0.0018 });
      const f = u(1500, 2100);
      mode(b, sr, 0, f * 2.4, 0.55, u(0.012, 0.022), { sweepTo: f, sweepT: 0.007 });
      mode(b, sr, 0, f * 1.51, 0.42, u(0.03, 0.05)); mode(b, sr, 0, f * 1.516, 0.3, 0.04);
      mode(b, sr, 0, u(3900, 4600), 0.25, 0.02);
      if (r() < 0.4) burst(b, sr, r, at(u(0.012, 0.04)), { fc: 3300, q: 3, amp: 0.7, decay: 0.0015 });
      break;
    }
    case 'snow': {
      // compression: a soft creak of many tiny grains, nothing above the middle
      for (let i = 0; i < 46; i++) {
        const t = u(0, 0.065), env = Math.sin(Math.PI * Math.min(1, t / 0.07));
        burst(b, sr, r, at(t), { fc: u(600, 2100), q: u(0.8, 2), amp: u(0.25, 0.9) * (0.25 + env), decay: u(0.0007, 0.0022), attack: 0.0004 });
      }
      burst(b, sr, r, 0, { fc: 950, q: 0.7, amp: 0.55, decay: 0.025, attack: 0.012 });
      mode(b, sr, at(0.012), u(720, 900), 0.09, 0.02, { sweepTo: u(1100, 1350), sweepT: 0.03 });
      break;
    }
    case 'gabbro': {
      // dense stone on stone: hard, short, a faint metal in it
      burst(b, sr, r, 0, { fc: 3000, q: 0.8, amp: 1.5, decay: 0.0022 });
      const k = u(0.94, 1.07);
      mode(b, sr, 0, 342 * k, 0.9, 0.014); mode(b, sr, 0, 887 * k * u(0.98, 1.02), 0.7, 0.012);
      mode(b, sr, 0, 1583 * k, 0.5, 0.009); mode(b, sr, 0, 2471 * k, 0.33, 0.008);
      mode(b, sr, 0, 121, 0.5, 0.012);
      break;
    }
    case 'slab': {
      // boot-sole on bare slab: darker, drier
      burst(b, sr, r, 0, { fc: 1700, q: 0.7, amp: 1.2, decay: 0.004 });
      const k = u(0.9, 1.1);
      mode(b, sr, 0, 196 * k, 1, 0.018); mode(b, sr, 0, 541 * k, 0.6, 0.011); mode(b, sr, 0, 1233 * k, 0.3, 0.006);
      break;
    }
    case 'scree': {
      // bigger loose stones clattering after one another
      let t = 0;
      for (let i = 0, n = 3 + (r() * 3 | 0); i < n; i++) {
        const a = i === 0 ? 1 : u(0.3, 0.75), f = u(520, 1700);
        burst(b, sr, r, at(t), { fc: u(1800, 3400), q: 1, amp: a * 1.1, decay: 0.002 });
        mode(b, sr, at(t), f, a * 0.8, u(0.006, 0.016)); mode(b, sr, at(t), f * u(2.1, 2.8), a * 0.4, u(0.004, 0.01));
        t += u(0.008, 0.026);
      }
      break;
    }
    case 'peat': {
      // wet and dull: a thud and a suck
      mode(b, sr, 0, u(105, 135), 1, 0.028, { sweepTo: u(55, 70), sweepT: 0.022 });
      burst(b, sr, r, 0, { fc: 420, q: 0.9, amp: 1.4, decay: 0.016, attack: 0.002, type: 'lp' });
      const f0 = u(260, 380);
      mode(b, sr, at(u(0.02, 0.035)), f0, 0.33, 0.018, { sweepTo: f0 * 2.6, sweepT: 0.035 });
      burst(b, sr, r, at(0.022), { fc: u(700, 1000), q: 3, amp: 0.8, decay: 0.016, attack: 0.01 });
      break;
    }
    case 'wood': {
      // fallen pine: hollow, pitched
      burst(b, sr, r, 0, { fc: 2100, q: 1.2, amp: 0.9, decay: 0.0018 });
      const k = u(0.86, 1.16);
      mode(b, sr, 0, 232 * k, 1, 0.03); mode(b, sr, 0, 618 * k, 0.6, 0.019); mode(b, sr, 0, 1139 * k, 0.28, 0.01);
      if (r() < 0.35) for (let i = 0; i < 7; i++) burst(b, sr, r, at(0.018 + i * u(0.006, 0.009)), { fc: 780 * k, q: 9, amp: 1.6 * (1 - i / 8), decay: 0.002 });
      break;
    }
    default: break;
  }
}

/** every material, level-matched on the energy of the whole impact: [{data, slots, slotLen, name}] indexed by id */
export const bakeMaterials = (sr, seed) => runGen(bakeMaterialsGen(sr, seed));
export function* bakeMaterialsGen(sr, seed = 23) {
  const slotLen = Math.round(SLOT_SEC * sr), cache = new Map(), all = [];
  for (let id = 0; id < MATERIAL_NAMES.length; id++) {
    const name = MATERIAL_NAMES[id];
    if (cache.has(name)) { all.push(cache.get(name)); continue; }
    const r = mulberry32((seed + id * 7919) >>> 0);
    const data = new Float32Array(slotLen * SLOTS + 4);
    const one = new Float32Array(slotLen);
    for (let s = 0; s < SLOTS; s++) {
      one.fill(0);
      impact(name, one, sr, r);
      filterInPlace(one, sr, 70, 0.7, 'hp');
      filterInPlace(one, sr, 6500, 0.7, 'lp');
      let e = 0, m = 0;
      for (let i = 0; i < slotLen; i++) e += one[i] * one[i];
      // equal energy per impact, then a soft ceiling so the sharp ones cannot poke out
      const g = Math.sqrt((sr * 0.0022) / (e || 1));
      for (let i = 0; i < slotLen; i++) { const x = one[i] * g; one[i] = x / Math.sqrt(1 + x * x); m += one[i]; }
      const fade = Math.round(0.01 * sr);
      for (let i = 0; i < fade; i++) one[slotLen - 1 - i] *= i / fade;
      for (let i = 0; i < 12; i++) one[i] *= i / 12;
      data.set(one, s * slotLen);
      yield;
    }
    const out = { data, slots: SLOTS, slotLen, name, peak: peakOf(data) };
    cache.set(name, out);
    all.push(out);
  }
  return all;
}
