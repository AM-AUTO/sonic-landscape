/**
 * Named FM patches (YM2612 conventions; see worklets/fm-core.js). op(mul, det cents, tl, ar, dr, sl, sr, rr, ks).
 * `gain` is the level-match trim of the patch (set from the voice render tool).
 */
const op = (mul, det, tl, ar, dr, sl, sr, rr, ks = 0) => Object.freeze({ mul, det, tl, ar, dr, sl, sr, rr, ks });
const P = (o) => Object.freeze({ fb: 0, detune: 2.5, drift: 2, velCar: 18, velMod: 14, lp: 0, lpKey: 0.5, gain: 1, ...o, ops: Object.freeze(o.ops) });

export const PATCHES = Object.freeze({
  // SAW 85-92: two detuned pairs, slow bloom, the whole chord wobbling like a cassette
  warmPad: P({ gain: 1.05, alg: 4, fb: 4, detune: 5, drift: 6, wow: 7, lp: 2500, lpKey: 0.45, lfo: { rate: 0.31, pm: 3, am: 7 }, uni: { n: 2, cents: 7, spread: 0.75 },
    ops: [op(1, 3, 36, 12, 6, 2, 0, 5), op(1, -3, 8, 9, 5, 1, 1, 5), op(2, -5, 46, 7, 4, 3, 0, 5), op(1, 6, 10, 8, 4, 1, 1, 5)] }),
  // SAW II: a dim room tone, barely moving
  darkPad: P({ gain: 0.97, alg: 2, fb: 3, detune: 6, drift: 9, wow: 5, lp: 1100, lpKey: 0.4, lfo: { rate: 0.13, am: 10, pm: 2 }, uni: { n: 2, cents: 11, spread: 0.9 },
    ops: [op(0.5, 2, 38, 7, 3, 2, 0, 5), op(1.5, -4, 48, 6, 3, 3, 0, 5), op(1, 5, 40, 7, 2, 2, 0, 5), op(1, 0, 8, 7, 3, 1, 0, 5)] }),
  // electric piano: round body with a dull tine that dies fast
  glassEP: P({ gain: 1.33, alg: 4, fb: 2, detune: 2.5, lp: 3800, lpKey: 0.6, lfo: { rate: 4.6, am: 3, pm: 0 },
    ops: [op(1, 0, 34, 31, 9, 5, 3, 6, 1), op(1, 3, 6, 31, 8, 4, 5, 7, 1), op(7, -3, 44, 31, 18, 15, 0, 8, 1), op(1, -4, 14, 31, 9, 5, 5, 7, 1)] }),
  // odd harmonics, a rotor behind a closed door
  hollowOrgan: P({ gain: 1.64, alg: 7, fb: 3, detune: 2, lp: 2600, lpKey: 0.6, lfo: { rate: 5.6, pm: 7, am: 2.5 }, velCar: 10,
    ops: [op(1, 2, 14, 26, 0, 0, 0, 9), op(3, -3, 24, 26, 0, 0, 0, 9), op(5, 4, 32, 24, 4, 2, 0, 9), op(0.5, 0, 18, 24, 0, 0, 0, 9)] }),
  slapBass: P({ gain: 1.53, alg: 3, fb: 5, detune: 1, drift: 1, lp: 3200, lpKey: 0.3, lpEnv: 1.2, lpTime: 0.07, mono: true, velMod: 20,
    ops: [op(1, 0, 26, 31, 17, 6, 4, 8, 1), op(0.5, 2, 30, 31, 15, 7, 3, 8, 1), op(3, 0, 38, 31, 20, 10, 0, 8, 1), op(1, 0, 4, 31, 11, 3, 5, 9, 1)] }),
  solidBass: P({ gain: 2.02, alg: 4, fb: 4, detune: 0.5, drift: 1, lp: 1300, lpKey: 0.3, lpEnv: 1.3, lpTime: 0.11, mono: true,
    ops: [op(0.5, 0, 30, 31, 12, 5, 2, 9), op(0.5, 0, 6, 31, 6, 2, 2, 10), op(1, 4, 36, 31, 14, 7, 2, 9), op(1, -3, 14, 31, 7, 3, 3, 10)] }),
  // struck sheet metal, short
  metalPluck: P({ gain: 2.0, alg: 4, fb: 3, detune: 4, lp: 3600, lpKey: 0.5, lpEnv: 1, lpTime: 0.12,
    ops: [op(3.5, 0, 30, 31, 16, 9, 6, 7, 1), op(1, 0, 6, 31, 13, 8, 8, 6, 1), op(5.19, 7, 38, 31, 18, 12, 0, 7, 1), op(2, -5, 18, 31, 15, 9, 9, 6, 1)] }),
  brass: P({ gain: 1.76, alg: 2, fb: 4, detune: 6, drift: 5, lp: 2300, lpKey: 0.55, lpEnv: -0.9, lpTime: 0.09, lfo: { rate: 5.2, pm: 19, delay: 0.22 }, velMod: 20,
    ops: [op(1, 0, 39, 18, 9, 3, 0, 7), op(1, 9, 47, 16, 8, 4, 0, 7), op(1, -8, 36, 17, 7, 2, 0, 7), op(1, 2, 6, 20, 6, 1, 0, 8)] }),
  // a dark bell: inharmonic, low index, no sparkle
  bell: P({ gain: 1.16, alg: 4, fb: 1, detune: 3, lp: 2200, lpKey: 0.35,
    ops: [op(3.5, 0, 36, 31, 9, 7, 5, 4), op(1, 0, 6, 31, 7, 5, 6, 4), op(1.41, 4, 34, 31, 8, 6, 4, 4), op(0.5, -3, 12, 31, 6, 4, 6, 4)] }),
  growl: P({ gain: 1.57, alg: 0, fb: 6, detune: 3, drift: 4, lp: 1500, lpKey: 0.3, lfo: { rate: 6.8, am: 16, pm: 6 }, mono: true, glide: 0.09,
    ops: [op(0.5, 3, 32, 22, 6, 3, 0, 7), op(2, -5, 34, 22, 6, 3, 0, 7), op(1, 0, 24, 24, 5, 2, 0, 7), op(1, 0, 6, 24, 4, 1, 0, 8)] }),
  // breathy mixed choir: two voices per note, late vibrato
  choir: P({ gain: 1.35, alg: 4, fb: 3, detune: 5, drift: 7, lp: 2300, lpKey: 0.4, lfo: { rate: 5.1, pm: 13, am: 3, delay: 0.6 }, uni: { n: 2, cents: 9, spread: 0.8 },
    ops: [op(3, 2, 44, 12, 5, 2, 0, 5), op(1, -2, 10, 10, 4, 1, 0, 5), op(5, -6, 52, 10, 4, 2, 0, 5), op(1, 4, 12, 9, 4, 1, 0, 5)] }),
  // the console's string section: one feedback saw driving three detuned carriers
  stringsFM: P({ gain: 2.4, alg: 5, fb: 5, detune: 4, drift: 6, lp: 3000, lpKey: 0.5, lfo: { rate: 5.4, pm: 9, delay: 0.3 }, uni: { n: 2, cents: 8, spread: 0.8 },
    ops: [op(1, 0, 33, 14, 5, 2, 0, 6), op(1, -8, 14, 12, 4, 1, 0, 6), op(1, 1, 16, 11, 4, 1, 0, 6), op(2, 7, 28, 12, 6, 3, 0, 6)] }),
  // Cruachan: the pump in the hollow mountain
  turbine: P({ gain: 1.02, alg: 0, fb: 7, detune: 2, drift: 2, lp: 1400, lpKey: 0.25, lfo: { rate: 4, am: 14 }, velCar: 8,
    ops: [op(1, 7, 34, 10, 3, 1, 0, 4), op(3, 0, 36, 10, 3, 2, 0, 4), op(0.5, -4, 34, 12, 3, 1, 0, 4), op(1, 0, 6, 12, 2, 0, 0, 5)] }),
  subBass: P({ gain: 2.0, alg: 4, fb: 0, detune: 0, drift: 0.5, lp: 500, lpKey: 0.3, mono: true, velCar: 12,
    ops: [op(1, 0, 46, 31, 8, 4, 0, 8), op(1, 0, 6, 27, 4, 1, 0, 8), op(1, 0, 127, 31, 0, 0, 0, 8), op(2, 0, 34, 28, 8, 5, 2, 8)] }),
  // the standing stone: sub gong
  gong: P({ gain: 1.46, alg: 4, fb: 2, detune: 2, drift: 3, lp: 1400, lpKey: 0.2, lpEnv: 1.4, lpTime: 0.6, pitchEnv: { cents: 45, time: 0.09 }, uni: { n: 2, cents: 5, spread: 0.4 },
    ops: [op(1.41, 0, 30, 31, 7, 5, 5, 3), op(1, 0, 4, 31, 6, 3, 5, 5), op(2.76, 6, 34, 31, 10, 8, 5, 3), op(0.5, 0, 10, 31, 5, 3, 5, 3)] }),
  // square-ish console lead with slow vibrato
  chipLead: P({ gain: 2.37, alg: 4, fb: 6, detune: 1.5, lp: 3400, lpKey: 0.6, lfo: { rate: 5.6, pm: 16, delay: 0.25 }, glide: 0.05,
    ops: [op(2, 0, 34, 31, 8, 3, 0, 8), op(1, 0, 10, 28, 7, 2, 0, 8), op(1, 3, 40, 31, 6, 3, 0, 8), op(1, -3, 14, 28, 7, 2, 0, 8)] }),
  // Cuillin: bright hammered gabbro funk
  clank: P({ gain: 1.5, alg: 3, fb: 6, detune: 3, lp: 4200, lpKey: 0.45, lpEnv: 0.8, lpTime: 0.06, velMod: 22,
    ops: [op(2, 0, 28, 31, 16, 7, 6, 8, 1), op(5.19, 4, 36, 31, 19, 10, 0, 8, 1), op(1, -2, 30, 31, 15, 6, 4, 8, 1), op(1, 0, 6, 31, 12, 5, 6, 9, 1)] }),
  // lyrical lead for long themes
  reed: P({ gain: 1.62, alg: 3, fb: 4, detune: 2, drift: 4, lp: 2800, lpKey: 0.5, lfo: { rate: 4.8, pm: 14, am: 2, delay: 0.45 }, glide: 0.07,
    ops: [op(1, 0, 36, 18, 6, 2, 0, 7), op(2, 3, 46, 18, 6, 3, 0, 7), op(1, -3, 34, 16, 5, 2, 0, 7), op(1, 0, 6, 19, 5, 1, 0, 7)] }),
  // wood-and-stone mallet: orbit / skim notes
  stoneMallet: P({ gain: 2.6, alg: 4, fb: 0, detune: 4, lp: 3000, lpKey: 0.6,
    ops: [op(3.9, 0, 32, 31, 20, 15, 0, 8, 1), op(1, 0, 6, 31, 14, 9, 8, 7, 1), op(9.2, 0, 44, 31, 24, 15, 0, 9, 1), op(2, 6, 30, 31, 17, 12, 8, 7, 1)] }),
  // chord stab for the drop
  stab: P({ gain: 1.76, alg: 5, fb: 6, detune: 6, drift: 4, lp: 3200, lpKey: 0.4, lpEnv: 1.5, lpTime: 0.14, uni: { n: 2, cents: 14, spread: 0.9 }, velMod: 18,
    ops: [op(1, 0, 24, 31, 11, 5, 4, 7), op(1, -6, 14, 31, 10, 5, 6, 7), op(2, 5, 22, 31, 12, 6, 6, 7), op(0.5, 0, 12, 31, 10, 4, 6, 7)] }),
  // lochan droplet: a soft falling plip, low-passed
  droplet: P({ gain: 1.32, alg: 4, fb: 0, detune: 3, lp: 2400, lpKey: 0.6, pitchEnv: { cents: -500, time: 0.025 },
    ops: [op(2, 0, 40, 31, 18, 15, 0, 7), op(1, 0, 6, 30, 13, 8, 7, 6), op(1, 0, 127, 31, 0, 0, 0, 8), op(1, 7, 16, 26, 12, 8, 7, 6)] }),
});
