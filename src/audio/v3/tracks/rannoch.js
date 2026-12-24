/** IV. Rannoch Moor — 90 bpm, E aeolian. A is the FOURTH: the rail tick, a square-wave signal a long way off.
 *  Broken electro in a void: little happens, and every hit has a mile of room around it. */
import { chord as c } from './chord.js';

export default {
  id: 'rannoch', numeral: 'IV', bpm: 90, swing: 0.55, lazy: 0.006, human: 0.002,
  tonic: 'E', scale: [4, 6, 7, 9, 11, 0, 2],
  kit: 'electro',
  chords: {
    main: [
      c('Em(add9)', 2, 'E2 B2 F#3 G3 B3', 'E1', 'G3 B3 F#4'),
      c('Cmaj7', 2, 'C3 G3 B3 E4', 'C2', 'E4 G4 B4'),
      c('Am9', 2, 'A2 E3 G3 B3 C4', 'A1', 'C4 E4 B4'),
      c('Bm7', 2, 'B2 F#3 A3 D4', 'B1', 'D4 F#4 A4'),
    ],
    bridge: [
      c('Cmaj9', 2, 'C3 G3 B3 D4', 'C2', 'E4 G4 D4'),
      c('D6', 2, 'D3 A3 B3 F#4', 'D2', 'F#4 A4 B4'),
      c('Am9', 2, 'A2 E3 G3 B3 C4', 'A1', 'C4 E4 B4'),
      c('Em(add9)', 2, 'E2 B2 F#3 G3 B3', 'E1', 'G3 B3 F#4'),
    ],
  },
  parts: {
    pad: { voice: 'fm', patch: 'darkPad', vel: 0.36 },
    pad2: { voice: 'strings', vel: 0.3, dark: true },
    bass: { voice: 'fm', patch: 'solidBass', vel: 0.85 },
    theme: { voice: 'psg', vel: 0.42, vib: true },
    comp: { voice: 'psg', vel: 0.2 },
    counter: { voice: 'fm', patch: 'glassEP', vel: 0.3 },
    arp: { voice: 'psg', vel: 0.24 },
  },
  theme: {
    call: [
      'B4 . . . G4 . . . D4 . . . F#4 . . A4',
      '. . . . . . . . ~ . . . . . . .',
      'B4 . . . G4 . . . E4 . . . . . D4 .',
      'E4 . . . . . . . ~ . . . . . . .',
    ],
    answer: [
      'A4 . . . E4 . . . C4 . . . D4 . . E4',
      '. . . . ~ . . . . . . . . . . .',
      'E4 . G4 . B4 . . . F#4 . . . A4 . . .',
      'E4 . . . . . . . . . . . . . . .',
    ],
  },
  counter: [
    '~ . . . . . . . E4 . G4 . B4 . . .',
    '~ . . . . . . . . . . . . . . .',
    '~ . . . F#4 . A4 . . . . . E4 . . .',
    '~ . . . . . . . . . . . . . . .',
  ],
  bass: {
    far: ['1 . . . . . . . ~ ~ ~ ~ ~ ~ ~ ~', '~ ~ ~ ~ ~ ~ 1 . . . . . ~ ~ ~ ~'],
    e1: ['1 . . ~ ~ ~ 1 . ~ ~ 3 . ~ ~ -2 .', '1 . . . ~ ~ ~ ~ ~ ~ 1 . 1 . ~ ~'],
    e2: ['1 . ~ 8 ~ ~ 1 . ~ ~ 5 . 3 . -2 .', '1 . . ~ 1 . . ~ ~ ~ 8 . ~ 5 ~ .'],
  },
  comp: {
    blip: { kind: 'stab', bars: ['~ . . . . . . . . . s . ~ . . .', '~ . . . . . s ~ . . . . . . . .'] },
  },
  drums: {
    rail: { kick: 'o...............', rim: 'o...-...-...-...', hat: '..-.....-.-.....' },
    rail2: { kick: 'o.........-.....', rim: 'o...-...-...-.-.', hat: '..-.....-...--..' },
    broken: { kick: 'x.....x...x.....', snare: '....X.......X...', hat: '..x...x...x..x..', rim: '......-..-......' },
    broken2: { kick: 'x..x......x..x..', snare: '....X..-....X...', open: '..............o.', hat: 'x.x...x.x.x...x.' },
    wide: { kick: 'X.....x...x..x..', snare: '....X.......X..o', hat: 'xoxoxoxoxoxoxoxo', rim: '...x..x..x..x...' },
    wide2: { kick: 'X..x..x...x.....', snare: '....X.......X.-.', hat: 'x.ox.ox.ox.ox.ox', open: '..x.......x.....' },
    fill1: { kick: 'x.....x.x.......', snare: '....X.....rr..R.' },
    fill2: { kick: 'x.....x.........', tom: '......x...x.x.xx', snare: '....X...........' },
  },
  sections: {
    wander: { pad: 0.7, pad2: 0.6, bright: 0.2, bass: ['far'], drums: ['rail', 'rail2'], fills: ['rail2'], theme: 'fragment', fx: { size: 11, delay: '3/8', fb: 0.62, crunch: 0.2 }, trim: -7 },
    key1: { pad: 0.75, pad2: 0.7, bright: 0.35, bass: ['e1'], drums: ['broken', 'rail2'], fills: ['fill1'], theme: 'fragment', fx: { size: 9, delay: '3/8', fb: 0.6, crunch: 0.25 }, trim: -3.5 },
    key2: { pad: 0.8, pad2: 0.8, bright: 0.45, bass: ['e1', 'e2'], drums: ['broken', 'broken2'], fills: ['fill1', 'fill2'], comp: 'blip', counter: true, theme: 'fragment', fx: { size: 9, delay: '3/8', fb: 0.55, crunch: 0.28 }, trim: -3 },
    key3: { chords: 'bridge', pad: 0.85, pad2: 0.8, bright: 0.55, bass: ['e2'], drums: ['broken2', 'wide2'], fills: ['fill1', 'fill2'], comp: 'blip', counter: true, theme: 'fragment', fx: { size: 8, delay: '3/8', fb: 0.55, crunch: 0.3 }, trim: -2.5 },
    peak: { pad: 1, pad2: 1, bright: 0.8, bass: ['e2', 'e1'], drums: ['wide', 'wide2'], fills: ['fill1', 'fill2'], comp: 'blip', counter: true, theme: 'full', fx: { size: 9, delay: '3/8', fb: 0.6, crunch: 0.35 }, trim: -1 },
    runout: { pad: 0.6, pad2: 0.5, bright: 0.2, bass: ['far'], drums: ['rail'], theme: 'fragment', fx: { size: 13, delay: '3/8', fb: 0.65, crunch: 0.15 }, trim: -8 },
  },
  a: { midi: 57, voice: 'psg', every: 1, step: 0, len: 3, vel: 0.3, again: [8] },
  layers: {
    lochan: { kind: 'echo', voice: 'fm', patch: 'glassEP', vel: 0.3, bars: ['~ . . . . . . . . . 0 . . . . .', '~ . . . 2 . . . . . . . 1 . . .'] },
    stone: { kind: 'gong', vel: 0.55, every: 4 },
    cairn: { kind: 'kit', drums: ['rail', 'broken2'] },
  },
  ghost: 'lyon',
};
