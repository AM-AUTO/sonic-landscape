/** Rannoch Moor (side 5) — 90 bpm, E aeolian. A is the FOURTH: the rail tick, a square-wave signal a long way off.
 *  Broken electro in a void, brittle and bright, rooms that shut fast. Shape: the tune comes first, bare; the kit
 *  is held back until two thirds of the way through. */
import { chord as c } from './chord.js';

export default {
  id: 'rannoch', bpm: 90, swing: 0.55, lazy: 0.006, human: 0.002,
  tonic: 'E', scale: [4, 6, 7, 9, 11, 0, 2],
  kit: 'broken', signature: 'broken',
  chords: {
    main: [
      c('Em(add9)', 2, 'E2 B2 F#3 G3 B3', 'E1', 'G3 B3 F#4'),
      c('Cmaj7', 2, 'C3 G3 B3 E4', 'C2', 'E4 G4 B4'),
      c('Am9', 2, 'A2 E3 G3 B3 C4', 'A1', 'C4 E4 B4'),
      c('A13/C#', 2, 'C#3 G3 B3 F#4 A4', 'C#2', 'B3 F#4 A4', { scale: [4, 6, 7, 9, 11, 1, 2] }),
    ],
    bridge: [
      c('Cmaj9', 2, 'C3 G3 B3 D4', 'C2', 'E4 G4 D4'),
      c('D6', 2, 'D3 A3 B3 F#4', 'D2', 'F#4 A4 B4'),
      c('Am9', 2, 'A2 E3 G3 B3 C4', 'A1', 'C4 E4 B4'),
      c('Em(add9)', 2, 'E2 B2 F#3 G3 B3', 'E1', 'G3 B3 F#4'),
    ],
  },
  // its own way of winding up: the gesture, its length in bars (seconds at the gate), and what it lands on
  noise: { kind: 'grains', bars: 6, open: 16, land: 'silence' },
  parts: {
    pad: { voice: 'fm', patch: 'darkPad', vel: 0.36 },
    pad2: { voice: 'strings', vel: 0.3, dark: true },
    bass: { voice: 'acid', vel: 0.7 },
    theme: { voice: 'psg', vel: 0.46, vib: true },
    theme2: { voice: 'fm', patch: 'clank', vel: 0.5 },
    theme3: { voice: 'fm', patch: 'hollowOrgan', vel: 0.55 },
    comp: { voice: 'psg', vel: 0.2 },
    counter: { voice: 'fm', patch: 'droplet', vel: 0.3 },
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
    rail: { rim: 'o...-...-...-...', hat: '..-.....-.-.....' },
    rail2: { rim: 'o...-...-...-.-.', hat: '..-.....-...--..' },
    broken: { kick: 'x..x.....x....x.', snare: '....X..-..X....-', hat: 'x.xx.-x.x.-x.xx.' },
    broken2: { kick: 'x.....xx.....x..', snare: '..-.X....-...X..', hat: 'x-.x.xx-..x.x-x.' },
    wide: { kick: 'X.....x...x..x..', snare: '....X.......X..o', hat: 'xoxoxoxoxoxoxoxo', rim: '...x..x..x..x...' },
    wide2: { kick: 'X..x..x...x.....', snare: '....X.......X.-.', hat: 'x.ox.ox.ox.ox.ox', open: '..x.......x.....' },
    fill1: { kick: 'x.....x.x.......', snare: '....X.....rr..R.' },
    fill2: { kick: 'x.....x.........', tom: '......x...x.x.xx', snare: '....X...........' },
  },
  sections: {
    // one square wave says the whole tune to an empty moor; a rail ticks
    wander: { pad: 0, bright: 0.6, drums: ['rail', 'rail2'], theme: 'full', fx: { size: 1.3, delay: '3/8', fb: 0.6, crunch: 0.45, damp: 14000, tone: 7500 }, trim: -4.5 },
    // struck metal has it; cold pads and a bass, still no kit
    key1: { lead: 'theme2', pad: 0.8, bright: 0.6, bass: ['e1'], drums: ['rail', 'rail2'], comp: 'blip', theme: 'full',
      swell: { at: 8, bars: 4, every: 16 }, fx: { size: 1.6, delay: '3/8', fb: 0.55, crunch: 0.45, damp: 14000, tone: 7000 }, trim: -5.5 },
    // the kit at last, dry and hard
    key2: { lead: 'theme3', pad: 0.8, pad2: 0.6, bright: 0.75, bass: ['e1', 'e2'], drums: ['broken', 'broken2'], fills: ['fill1', 'fill2'], comp: 'blip', counter: true, theme: 'full',
      brk: { at: 8, bars: 2, every: 16, keep: ['bass'], after: { seq: 0.5 } }, fx: { size: 1.2, delay: '3/16', fb: 0.45, crunch: 0.5, damp: 13000, tone: 6500 }, trim: -3 },
    key3: { chords: 'bridge', lead: 'theme3', pad: 0.85, pad2: 0.8, bright: 0.8, bass: ['e2'], drums: ['broken2', 'broken'], fills: ['fill1', 'fill2'], comp: 'blip', counter: true, theme: 'full', brk: { at: 8, bars: 2, every: 16, keep: ['bass'], after: { seq: 0.5 } }, fx: { size: 1.2, delay: '3/16', fb: 0.5, crunch: 0.5, damp: 13000, tone: 6500 }, trim: -2.5 },
    peak: { chords: ['bridge', 'main'], pad: 1, pad2: 1, bright: 1, bass: ['e2', 'e1'], drums: ['wide', 'wide2'], fills: ['fill1', 'fill2'], comp: 'blip', counter: true, theme: 'full', fx: { size: 1.4, delay: '3/16', fb: 0.55, crunch: 0.55, damp: 15000, tone: 8000 }, trim: 0 },
    runout: { pad: 0.6, bright: 0.4, bass: ['far'], drums: ['rail'], theme: 'fragment', fx: { size: 2, delay: '3/8', fb: 0.65, crunch: 0.2, damp: 9000, tone: 4000 }, trim: -8 },
  },
  seq: { notes: 'E4 B3 G4 F#4 B3' },
  // surprise: mid-peak everything soft goes; bare dry squares play the whole arrangement; then it all slams back
  surprise: { kind: 'square', at: 2, bars: 6 },
  a: { midi: 57, voice: 'psg', every: 1, step: 0, len: 3, vel: 0.3, again: [8], only: 'runout' },   // silent until the way out, so that it is heard to return
  layers: {
    lochan: { kind: 'echo', voice: 'fm', patch: 'glassEP', vel: 0.3, bars: ['~ . . . . . . . . . 0 . . . . .', '~ . . . 2 . . . . . . . 1 . . .'] },
    stone: { kind: 'gong', vel: 0.55, every: 4 },
    cairn: { kind: 'kit', drums: ['rail', 'broken2'] },
  },
};
