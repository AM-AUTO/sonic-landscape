/** Glen Coe (side 7) — 160 bpm, G minor. A is the NINTH, and the top A never moves while Gm, B7, Cm6 and D slide
 *  underneath it (3+2+2+1 bars). Shape: it opens on the strings, forte, with no drums; drill cuts them open (two
 *  straight bars, then one that tears); at the peak it is as violent as the album gets. */
import { chord as c } from './chord.js';

export default {
  id: 'coe', bpm: 160, swing: 0.5, lazy: 0.002, human: 0.0012,
  tonic: 'G', scale: [7, 9, 10, 0, 2, 3, 5],
  kit: 'drill', drill: true, signature: 'drill1',
  chords: {
    main: [
      c('Gm9', 3, 'G2 D3 Bb3 F4 A4', 'G1', 'Bb3 D4 F4 A4'),
      c('B7', 2, 'B2 F#3 A3 D#4 A4', 'B1', 'D#4 F#4 A4', { scale: [11, 1, 3, 4, 6, 8, 9] }),
      c('Cm6', 2, 'C3 G3 A3 Eb4 A4', 'C2', 'Eb4 G4 A4', { scale: [0, 2, 3, 5, 7, 9, 10] }),
      c('D7sus4b9', 1, 'D3 G3 C4 Eb4 A4', 'D2', 'C4 Eb4 G4', { scale: [2, 3, 5, 7, 9, 10, 0] }),
    ],
  },
  // its own way of winding up: the gesture, its length in bars (seconds at the gate), and what it lands on
  noise: { kind: 'climb', bars: 7, open: 16, land: 'blow' },
  parts: {
    pad: { voice: 'strings', vel: 0.62, lyrical: true },
    bass: { voice: 'acid', vel: 0.72 },
    theme: { voice: 'strings', vel: 0.9 },
    theme2: { voice: 'fm', patch: 'reed', vel: 0.6 },
    theme3: { voice: 'acid', vel: 0.68 },
    counter: { voice: 'fm', patch: 'stringsFM', vel: 0.34 },
    comp: { voice: 'fm', patch: 'hollowOrgan', vel: 0.28 },
    arp: { voice: 'psg', vel: 0.22 },
  },
  theme: {
    call: [
      'A4 . . . . . . . . . . . Bb4 . . .',
      'F4 . . . . . . . . . . . . . . .',
      '. . . . D5 . . . . . . . C5 . . .',
      'D#5 . . . . . . . . . . . . . . .',
    ],
    answer: [
      '. . . . C#5 . . . A4 . . . F#4 . . .',
      'G4 . . . . . . . . . . . Eb5 . . .',
      'D5 . . . . . . . C5 . . . A4 . . .',
      'G4 . . . . . . . A4 . . . . . . .',
    ],
  },
  counter: [
    'Bb3 . . . . . . . . . . . . . . .',
    '. . . . . . . . D4 . . . . . . .',
    'G4 . . . . . . . . . . . . . . .',
    'F4 . . . . . . . . . . . Eb4 . . .',
  ],
  bass: {
    low: ['1 . . . . . . . . . . . ~ . . .', '~ . . . . . . . 1 . . . 5/ . . .'],
    a1: ['1 . 1 8 ~ 1/ 1 5 1 . 8! 7/ 1 ~ 3 4', '1 1 ~ 8! . 1 . -2/ 1 ~ 5! . 8 . 3/ 1'],
    a2: ['1! . . 1 . . 8 . 1 . . 5/ . . -2 .', '1 8 ~ 1 3! ~ 1 1 8/ ~ 5 1 ~ -3 -2/ 1'],
    a3: ['1 1 8! 1 1 5/ 1 1 8! 7/ 5 3 1 1 8 ~', '1! ~ 1 1! ~ 1 8/ 8 ~ 7 5/ 5 3 4/ 5 8!'],
  },
  comp: {
    pulse: { kind: 'stab', bars: ['~ . . . . . . . . . s . ~ . . .', '~ . . . . . . . . . . . . . . .'] },
  },
  drums: {
    cut1: { slices: '0 . 1 . 2 . 3 3 . 4 5 . 6 . 7 .', hat: '..x...x...x...x.' },
    cut2: { slices: '8 . 10 . 4 . . 2 5 . 5 . 14 14r 14*3 .', kick: 'x.........x.....' },
    cut3: { slices: '0 0 . 2 . 3 6v . 8 . 2^3 . 5 . 2*4 .' },
    cut4: { slices: '8 . 9 . 10 . 15 . 2r . 5 5 2^-5 . 6*2 6*3' },
    cut5: { slices: '0 . 2 . 0 2 . 0 . 2 6*2 . 6^5 . 6^7 .', hat: 'x.x.x.x.x.x.x.x.' },
    cut6: { slices: '10*3 . 0 . 1 . 10^-7 . 5 . 5*4 . 14 . 3r .', kick: 'x.......x.......' },
    drill1: { slices: '0 . 1 6v 2*3 . . 5 . 5 2^-3 . 14*6 . 6 .' },
    drill2: { slices: '10*2 10*3 10*4 10*6 . . 0 . 8 . 2 2v . 5 6*8 .' },
    drill3: { slices: '0 . . 2 . . 5 . . 6r . . . . 2^7*8 2^5*6' },
    drill4: { slices: '2^12*8 2^9*6 2^5*4 2*3 0 . 5v 2 . 8*3 . 10 . 3v 3*2 3r' },
    fill1: { kick: 'x.x.....x.......', snare: '....x...rrrrRRRR' },
    fill2: { slices: '2*2 2*2 2*3 2*3 2*4 2^2 2^4 2^5 2^7*2 . 2^9*3 . 2^12*6 . . .' },
  },
  sections: {
    // strings, forte, at half the speed of what is coming
    wander: { pad: 1, bright: 0.55, bass: ['low'], theme: 'full', counter: false, fx: { size: 7, delay: '1/8', fb: 0.35, crunch: 0.1 }, trim: -1.5 },
    // strings gone: a reed, the break and the acid in a small dry room
    key1: { lead: 'theme2', pad: 0, bright: 0.5, bass: ['a2'], cycle: [['cut1', 'cut2'], ['cut3', 'cut1'], ['drill1', 'drill3']], theme: 'full',
      fx: { size: 1.6, delay: '1/8', fb: 0.3, crunch: 0.4 }, trim: -6 },
    // strings back over it; after a breath the drums go out for four bars and it returns harder, the acid carrying the tune
    key2: { pad: 0.8, bright: 0.6, bass: ['a1', 'a2'], cycle: [['cut1', 'cut2'], ['cut3', 'cut4'], ['drill1', 'drill2', 'drill3']], theme: 'full',
      brk: { at: 16, bars: 4, every: 32, keep: ['pad', 'theme'], after: { lead: 'theme3', comp: 'pulse', bright: 0.8, trim: -0.8 } }, fx: { size: 2.8, delay: '1/8', fb: 0.3, crunch: 0.4 }, trim: -5 },
    key3: { lead: 'theme3', pad: 0.9, bright: 0.65, bass: ['a3', 'a1'], cycle: [['cut4', 'cut5'], ['cut6', 'cut3'], ['drill2', 'drill4']], comp: 'pulse', theme: 'full',
      brk: { at: 8, bars: 4, every: 32, keep: ['pad', 'theme'], after: { lead: 'theme', bright: 0.85, trim: -0.6 } }, fx: { size: 2.4, delay: '1/8', fb: 0.32, crunch: 0.45 }, trim: -4.5 },
    peak: { pad: 1, bright: 0.95, bass: ['a3', 'a1', 'a2'], cycle: [['cut5', 'cut6'], ['drill1', 'drill2'], ['drill4', 'drill3']], fills: ['fill1', 'fill2'], fillEvery: 4, comp: 'pulse', theme: 'full', double: -12, breathe: 2,
      swell: { at: 4, bars: 7, every: 16 }, violent: true, fx: { size: 3, delay: '1/8', fb: 0.4, crunch: 0.75 }, trim: -0.3 },
    runout: { pad: 0.85, bright: 0.3, bass: ['low'], theme: 'full', fx: { size: 9, delay: '1/8', fb: 0.45, crunch: 0.1 }, trim: -8 },
  },
  // surprise: on a B7 in the peak the drums and bass vanish for two bars, strings alone, and drill4 tears back in
  surprise: { kind: 'vanish', on: 'B7', after: 3, drill: 'drill4' },
  a: { midi: 69, voice: 'strings', every: 4, step: 0, len: 62, vel: 0.24 },
  layers: {
    crag: { kind: 'edit' },
    stone: { kind: 'gong', vel: 0.55, every: 4 },
    trig: { kind: 'arp', voice: 'psg', vel: 0.2, bars: ['0 . . 2 . . 4 . . 1 . . 3 . . .', '0 . . 2 . . 4 . . 5 . . 3 . 1 .'] },
  },
};
