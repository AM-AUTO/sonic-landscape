/** II. Cruachan — 120 bpm, F# minor. A is the MINOR THIRD, held by the turbine pump deep in the hollow mountain.
 *  Hypnotic machine techno: offbeat F#1 bass, a five-note figure turning against four-four. */
import { chord as c } from './chord.js';

export default {
  id: 'cruachan', numeral: 'II', bpm: 120, swing: 0.52, lazy: 0.002, human: 0.0015,
  tonic: 'F#', scale: [6, 8, 9, 11, 1, 2, 4],
  kit: 'electro',
  chords: {
    main: [
      c('F#m9', 2, 'F#2 C#3 A3 E4 G#4', 'F#1', 'A3 C#4 E4 G#4'),
      c('Dmaj7', 1, 'D3 A3 C#4 F#4', 'D2', 'F#4 A4 C#5'),
      c('C#m7', 1, 'C#3 G#3 B3 E4', 'C#2', 'G#3 B3 E4'),
    ],
    bridge: [
      c('Bm9', 1, 'B2 F#3 A3 C#4 D4', 'B1', 'D4 F#4 A4'),
      c('Amaj7', 1, 'A2 E3 G#3 C#4', 'A1', 'C#4 E4 G#4'),
      c('F#m9', 2, 'F#2 C#3 A3 E4 G#4', 'F#1', 'A3 C#4 E4 G#4'),
    ],
  },
  parts: {
    pad: { voice: 'fm', patch: 'choir', vel: 0.4 },
    pad2: { voice: 'strings', vel: 0.25 },
    bass: { voice: 'fm', patch: 'solidBass', vel: 0.85 },
    theme: { voice: 'fm', patch: 'brass', vel: 0.5 },
    comp: { voice: 'fm', patch: 'hollowOrgan', vel: 0.34 },
    counter: { voice: 'psg', vel: 0.24 },
    arp: { voice: 'fm', patch: 'metalPluck', vel: 0.42 },
  },
  theme: {
    call: [
      'F#4 . . . . . A4 . . . . . C#5 . . .',
      '. . . . G#4 . . . B4 . . . . . . .',
      'A4 . . . . . . . F#4 . . . . . E4 .',
      'G#4 . . . . . . . . . . . ~ . . .',
    ],
    answer: [
      'C#4 . . . . . E4 . . . . . G#4 . . .',
      '. . . . F#4 . . . A4 . . . . . . .',
      'E4 . . . . . . . C#4 . . . . . B3 .',
      'C#4 . . . . . . . . . . . . . . .',
    ],
  },
  counter: [
    '~ . . . . . . . C#4 . . . E4 . . .',
    '~ . . . . . . . . . . . F#4 . E4 .',
    '~ . . . . . . . A3 . . . C#4 . . .',
    '~ . . . G#3 . . . B3 . . . . . . .',
  ],
  seq: { notes: 'F#3 A3 C#4 G#3 B3' },
  bass: {
    off: ['~ ~ 1 . ~ ~ 1 . ~ ~ 1 . ~ ~ 1 .', '~ ~ 1 . ~ ~ 1 . ~ ~ 1 . ~ ~ 8 .'],
    pumped: ['~ ~ 1 1 ~ ~ 1 . ~ 8 1 . ~ ~ 1 5', '~ ~ 1 . ~ 1 1 . ~ ~ 1 . ~ 7 8 5'],
    deep: ['~ ~ 1 . . . ~ ~ ~ ~ 1 . . . ~ ~'],
  },
  comp: {
    chug: { kind: 'stab', bars: ['~ . . s ~ . . . ~ . s . ~ . . .', '~ . . s ~ . . . ~ . . . ~ . s .'] },
  },
  drums: {
    pulse: { kick: 'o...o...o...o...', hat: '..-...-...-...-.' },
    pulse2: { kick: 'o...o...o...o...', hat: '..-...-...-..---' },
    four: { kick: 'x...x...x...x...', open: '..o...o...o...o.', hat: '-.-.-.-.-.-.-.-.' },
    four2: { kick: 'x...x...x...x...', snare: '....x.......x...', open: '..x...x...x...x.', rim: '...o..o..o..o..o' },
    drive: { kick: 'X...X...X...X...', snare: '....X.......X...', open: '..x...x...x...x.', hat: 'xx.xxx.xxx.xxx.x', ride: 'o.o.o.o.o.o.o.o.' },
    drive2: { kick: 'X...X...X...X.x.', snare: '....X.......X..o', open: '..x...x...x...x.', rim: 'x..x..x..x..x..x' },
    fill1: { kick: 'x...x...x...x.x.', snare: '............r.RR' },
    fill2: { kick: 'x...x...x.......', tom: '........x.x.xxxx' },
    fill3: { kick: 'x...x...x...x...', open: '..x...x...x.....', snare: '.......-.-..xxrr' },
  },
  sections: {
    wander: { pad: 0.8, bright: 0.2, bass: ['deep'], drums: ['pulse', 'pulse2'], fills: ['pulse2'], seq: 0.45, theme: 'fragment', fx: { size: 6, delay: '3/16', fb: 0.55, crunch: 0.15 }, trim: -8 },
    key1: { pad: 0.85, bright: 0.4, bass: ['off'], drums: ['four', 'four2'], fills: ['fill1', 'fill3'], seq: 0.65, theme: 'fragment', fx: { size: 4.5, delay: '3/16', fb: 0.5, crunch: 0.2 }, trim: -4 },
    key2: { chords: 'bridge', pad: 0.9, bright: 0.5, bass: ['off', 'pumped'], drums: ['four2', 'drive2'], fills: ['fill1', 'fill2'], seq: 0.8, comp: 'chug', counter: true, theme: 'fragment', fx: { size: 4.5, delay: '3/16', fb: 0.5, crunch: 0.25 }, trim: -3 },
    peak: { pad: 1, pad2: 0.8, bright: 0.85, bass: ['pumped', 'off'], drums: ['drive', 'drive2'], fills: ['fill1', 'fill2', 'fill3'], seq: 1, comp: 'chug', counter: true, theme: 'full', fx: { size: 5, delay: '3/16', fb: 0.55, crunch: 0.3 }, trim: -1.5 },
    runout: { pad: 0.7, bright: 0.3, bass: ['deep'], drums: ['pulse'], seq: 0.4, theme: 'fragment', fx: { size: 7, delay: '3/16', fb: 0.6, crunch: 0.1 }, trim: -8 },
  },
  a: { midi: 33, voice: 'fm', patch: 'turbine', every: 1, step: 0, len: 6, vel: 0.5, again: [8] },   // the turbine pump
  layers: {
    summit: { kind: 'swell', voice: 'strings', vel: 0.5, notes: ['C#5', 'D5', 'E5', 'C#5'] },
    waterfall: { kind: 'cascade', voice: 'fm', patch: 'metalPluck', vel: 0.32 },
  },
  ghost: 'corryvreckan',
};
