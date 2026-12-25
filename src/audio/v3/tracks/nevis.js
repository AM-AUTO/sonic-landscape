/** Ben Nevis (last side) — A major, 80 then 160. A is the ROOT again, and home. The loop is four bars of new ground
 *  and four of earlier records' opening chords passing through. At the peak the whole album goes by, record by record,
 *  and is cut off by one A. Shape: the other record that builds. It ends on one note. */
import { chord as c } from './chord.js';
import I from './corryvreckan.js';
import II from './cruachan.js';
import III from './lyon.js';
import IV from './rannoch.js';
import V from './cairngorm.js';
import VI from './coe.js';
import VII from './cuillin.js';

// (in the finale a passing record gets two bars, 3 s at 160: the whole two-bar head of its tune over its own drums)
const cameo = (t, replay = false) => ({ ...t.chords.main[0], bars: replay ? 2 : 1, cameo: t.id, scale: t.chords.main[0].scale || t.scale, replay });
const HOME = [
  c('Amaj9', 1, 'A2 E3 G#3 B3 C#4', 'A1', 'C#4 E4 G#4'),
  c('Fmaj7#5#9', 1, 'F2 C#3 E3 G#3 A3', 'F1', 'A3 C#4 G#4', { scale: [5, 8, 9, 11, 1, 2, 4] }),
  c('Dmaj9', 1, 'D3 A3 C#4 E4 F#4', 'D2', 'F#4 A4 C#5'),
  c('Esus4', 1, 'E2 B2 A3 B3 E4', 'E1', 'A3 B3 E4'),
];
// The finale, twenty-seven bars at 160 (40.5 s). Seven records pass, two bars each, the home tune silent; a bar turns; home arrives on
// the downbeat of its tune, told once at half speed over two bars a chord; then Cairngorm's Bb, the album's known way
// down a semitone, holds the A until the drums leave and the A is all there is.
const FINALE = [
  cameo(I, true), cameo(II, true), cameo(III, true), cameo(VII, true), cameo(IV, true), cameo(V, true), cameo(VI, true),
  { ...HOME[3], turn: true },
  ...HOME.map((h, i) => ({ ...h, bars: 2, tune: i * 2 })),
  { ...V.chords.main[0], bars: 4, hold: 69, scale: V.chords.main[0].scale || V.scale },
];

export default {
  id: 'nevis', bpm: 80, swing: 0.56, lazy: 0.008, human: 0.003,
  tonic: 'A', scale: [9, 11, 1, 2, 4, 6, 8],
  kit: 'dusty', drillKit: true,
  chords: {
    main: [...HOME, cameo(I), cameo(II), cameo(III), cameo(IV)],
    later: [...HOME, cameo(IV), cameo(V), cameo(VI), cameo(VII)],
    all: [...HOME, cameo(I), cameo(II), cameo(III), cameo(IV), cameo(V), cameo(VI), cameo(VII), HOME[3]],
    replay: FINALE,
  },
  // its own way of winding up: the gesture, its length in bars (seconds at the gate), and what it lands on
  noise: { kind: 'rumble', bars: 2, open: 10, land: 'blow' },
  parts: {
    pad: { voice: 'strings', vel: 0.62, wobble: true },
    pad2: { voice: 'fm', patch: 'choir', vel: 0.3 },
    bass: { voice: 'fm', patch: 'subBass', vel: 0.8 },
    theme: { voice: 'fm', patch: 'brass', vel: 0.58 },
    theme2: { voice: 'fm', patch: 'stoneMallet', vel: 0.62 },
    theme3: { voice: 'fm', patch: 'stringsFM', vel: 0.62 },
    theme4: { voice: 'fm', patch: 'hollowOrgan', vel: 0.55 },
    comp: { voice: 'keys', vel: 0.36 },
    counter: { voice: 'fm', patch: 'hollowOrgan', vel: 0.3 },
    arp: { voice: 'psg', vel: 0.22 },
  },
  theme: {
    call: [
      'A4 . . C#5 . . E5 . . . B4 . D5 . . .',
      'C#5 . . . . . . . A4 . . . G#4 . . .',
      'F#4 . . A4 . . C#5 . . . E5 . . . C#5 .',
      'B4 . . . . . . . A4 . B4 . . . . .',
    ],
    answer: [
      'E4 . . A4 . . B4 . . . F#4 . A4 . . .',
      'E5 . . . . . . . A4 . . . . . . .',
      'D5 . . A4 . . G#4 . . . A4 . . . D4 .',
      'A4 . . . . . . . . . . . . . . .',
    ],
  },
  counter: [
    'E4 . . . . . . . . . . . D4 . . .',
    'C#4 . . . . . . . . . . . . . . .',
    'A3 . . . . . . . . . . . B3 . . .',
    'B3 . . . . . . . E3 . . . . . . .',
  ],
  bass: {
    pedal: ['1 . . . . . . . . . . . . . ~ ~', '1 . . . . . . . . . 5 . . . 8 .'],
    walk: ['1 . . . . . 5 . 8 . . . ~ . 5 .', '1 . . 5 . . 8 . . . 1 . 5 . 3 .'],
    push: ['1 . ~ 1 8 . ~ . 1 . 5 . 8 . 5 .', '1 . 8 . ~ 1 . 5 . . 1 . 8 . -2 .'],
    run: ['1 . 1 8 ~ 1 1 5 1 . 8! 7/ 1 ~ 3 4', '1 1 ~ 8! . 1 . -2/ 1 ~ 5! . 8 . 3/ 1'],
  },
  comp: {
    off: { kind: 'stab', bars: ['~ . . . . . S . ~ . . . . . . .', '~ . . . . . s . . . ~ . . . S .'] },
    sway: { kind: 'stab', bars: ['~ . . S . . ~ . . . s . ~ . . .', '~ . s . . . S . ~ . . . . . s .'] },
    drive: { kind: 'stab', bars: ['~ . S . ~ s . . ~ . s . S ~ . .', 'S ~ . . S ~ . . ~ . . S ~ . s ~'] },
  },
  drums: {
    thaw: { kick: 'x.........x.....', rim: '....-.......-...', hat: '-...o...-...o...' },
    thaw2: { kick: 'x.........x..o..', rim: '....-.......-.-.', hat: '-...o..-.-..o...' },
    stride: { kick: 'x.....x.x.......', snare: '....X.......X...', hat: 'x.x.o.x.x.x.o.x.', ghost: '.......-......-.' },
    stride2: { kick: 'x.....x.x...x...', snare: '....X.......X.-.', hat: 'x.x.o.x.x.xxo.x.', ride: 'o...o...o...o...' },
    break2: { slices: '0 . 9 . 2 . 3 . 8 . 8 . 14 . 7 .', hat: '-.-.-.-.-.-.-.-.' },
    cut1: { slices: '0 . 1 . 2 . 3 3 . 4 5 . 6 . 7 .', kick: 'x.........x.....', hat: '..x...x...x...x.' },
    cut2: { slices: '8 . 10 . 4 . . 2 5 . 5 . 14 14r 14*3 .', kick: 'x.........x.....', hat: 'x.x.x.x.x.x.x.x.' },
    cut3: { slices: '0 0 . 2 . 3 6v . 8 . 2^3 . 5 . 2*4 .', kick: 'x...............', ride: 'x...x...x...x...' },
    cut5: { slices: '0 . 2 . 0 2 . 0 . 2 6*2 . 6^5 . 6^7 .', ride: 'x.x.x.x.x.x.x.x.' },
    // half-time under the finale, so the tune is the large thing
    home1: { kick: 'X.........x..x..', snare: '....-..-X......-', ride: 'x..x..x..x..x.x.' },
    home2: { kick: 'X..x......x.....', snare: '..-.....X..-.-..', ride: 'x..x..x..x..x.x.' },
    fill1: { kick: 'x......x.x......', snare: '....X.....-.X.rr' },
    fill2: { kick: 'x.x.....x.......', snare: '....x...rrrrRRRR' },
    fill3: { slices: '2*2 2*2 2*3 2*3 2*4 2^2 2^4 2^5 2^7*2 . 2^9*3 . 2^12*6 . . .' },
  },
  sections: {
    wander: { lead: 'theme2', pad: 0.8, pad2: 0.5, bright: 0.3, bass: ['pedal'], drums: ['thaw', 'thaw2'], fills: ['thaw2'], theme: 'full', fx: { size: 9, delay: '3/16', fb: 0.5, crunch: 0.1 }, trim: -9 },
    key1: { pad: 0.85, pad2: 0.6, bright: 0.45, bass: ['walk'], drums: ['stride', 'thaw2'], fills: ['fill1'], comp: 'off', theme: 'full',
      swell: { at: 4, bars: 4, every: 16 }, fx: { size: 6, delay: '3/16', fb: 0.48, crunch: 0.18 }, trim: -5.5 },
    key2: { chords: 'later', lead: 'theme3', pad: 0.9, pad2: 0.7, bright: 0.55, bass: ['walk', 'push'], drums: ['stride', 'stride2'], fills: ['fill1'], comp: 'sway', counter: true, theme: 'full',
      swell: { at: 4, bars: 4, every: 16 }, brk: { at: 8, bars: 2, every: 16, keep: ['bass', 'theme'], after: { comp: 'drive' } }, fx: { size: 5, delay: '3/16', fb: 0.45, crunch: 0.22 }, trim: -3.5 },
    key3: { chords: 'later', lead: 'theme4', pad: 0.95, pad2: 0.8, bright: 0.65, bass: ['push'], drums: ['break2', 'stride2'], over: 'stride', fills: ['fill1', 'fill2'], comp: 'sway', counter: true, theme: 'full', fx: { size: 4.5, delay: '3/16', fb: 0.45, crunch: 0.28 }, trim: -3 },
    peak: { bpm: 160, form: 'replay', chords: 'replay', pad: 1, pad2: 1, bright: 0.9, bass: ['push'], drums: ['home1', 'home2'], fills: ['fill2'], comp: 'drive', counter: true, theme: 'full', double: 12,
      fx: { size: 4, delay: '1/4', fb: 0.4, crunch: 0.4 }, trim: -0.6 },
    runout: { pad: 0.8, pad2: 0.6, bright: 0.4, bass: ['pedal'], theme: null, fx: { size: 12, delay: '3/16', fb: 0.4, crunch: 0 }, trim: -8 },
  },
  // surprise: the peak (and the last record) replays the album, each side in its own voice with one bar of its own
  // drums, before home arrives; it ends on a single A
  surprise: { kind: 'replay' },
  a: { midi: 57, voice: 'fm', patch: 'warmPad', every: 2, step: 0, len: 28, vel: 0.26 },
  layers: {
    waterfall: { kind: 'cascade', voice: 'fm', patch: 'bell', vel: 0.34 },
    bothy: { kind: 'double', voice: 'keys', vel: 0.4, octave: -12 },
    crag: { kind: 'edit' },
    summit: { kind: 'swell', voice: 'strings', vel: 0.45, notes: ['E5', 'C#5', 'D5', 'E5'] },
  },
  ghost: 'all',
  final: 'A',
};
