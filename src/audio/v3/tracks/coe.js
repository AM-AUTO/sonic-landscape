/** VI. Glen Coe — 160 bpm, G minor. A is the NINTH: a high string held over the whole fight, never resolving down.
 *  Drill-cut breaks and an acid line at full speed; above them, strings that move at half that pace or slower. */
import { chord as c } from './chord.js';

export default {
  id: 'coe', numeral: 'VI', bpm: 160, swing: 0.5, lazy: 0.002, human: 0.0012,
  tonic: 'G', scale: [7, 9, 10, 0, 2, 3, 5],
  kit: 'drill', drill: true,
  chords: {
    main: [
      c('Gm9', 2, 'G2 D3 Bb3 F4 A4', 'G1', 'Bb3 D4 F4 A4'),
      c('Ebmaj7#11', 2, 'Eb2 Bb2 G3 D4 A4', 'Eb1', 'G3 D4 A4'),
      c('Cm6', 2, 'C3 G3 A3 Eb4', 'C2', 'Eb4 G4 A4'),
      c('D7sus4', 2, 'D3 A3 C4 G4', 'D2', 'C4 D4 G4'),
    ],
  },
  parts: {
    pad: { voice: 'strings', vel: 0.62, lyrical: true },
    bass: { voice: 'acid', vel: 0.72 },
    theme: { voice: 'strings', vel: 0.85 },
    counter: { voice: 'fm', patch: 'stringsFM', vel: 0.34 },
    comp: { voice: 'fm', patch: 'hollowOrgan', vel: 0.26 },
    arp: { voice: 'psg', vel: 0.22 },
  },
  theme: {
    call: [
      'G4 . . . . . . . . . . . . . . .',
      '. . . . . . . . Bb4 . . . . . . .',
      'D5 . . . . . . . . . . . . . . .',
      '. . . . . . . . A4 . . . C5 . . .',
    ],
    answer: [
      'D5 . . . . . . . . . . . C5 . . .',
      'Bb4 . . . . . . . . . . . G4 . . .',
      'A4 . . . . . . . . . . . . . . .',
      'D4 . . . . . . . . . . . . . . .',
    ],
  },
  counter: [
    'Bb3 . . . . . . . . . . . . . . .',
    '. . . . . . . . D4 . . . . . . .',
    'G4 . . . . . . . . . . . . . . .',
    'F4 . . . . . . . . . . . Eb4 . . .',
  ],
  bass: {
    low: ['1 . . . . . . . . . . . ~ . . .', '~ . . . . . . . 1 . . . -2/ . . .'],
    a1: ['1 . 1 8 ~ 1/ 1 5 1 . 8! 7/ 1 ~ 3 4', '1 1 ~ 8! . 1 . -2/ 1 ~ 5! . 8 . 3/ 1'],
    a2: ['1! . . 1 . . 8 . 1 . . 5/ . . -2 .', '1 8 ~ 1 3! ~ 1 1 8/ ~ 5 1 ~ -3 -2/ 1'],
    a3: ['1 1 8! 1 1 5/ 1 1 8! 7/ 5 3 1 1 8 ~', '1! ~ 1 1! ~ 1 8/ 8 ~ 7 5/ 5 3 4/ 5 8!'],
  },
  comp: {
    pulse: { kind: 'stab', bars: ['~ . . . . . . . . . s . ~ . . .', '~ . . . . . . . . . . . . . . .'] },
  },
  drums: {
    half: { kick: 'x.........x.....', snare: '........x.......', hat: 'x.o.x.o.x.o.x.o.' },
    half2: { kick: 'x.....x...x.....', snare: '........x.....-.', hat: 'x.o.x.o.x.ooxxo.' },
    cut1: { slices: '0 . 1 . 2 . 3 3 . 4 5 . 6 . 7 .', hat: '..x...x...x...x.' },
    cut2: { slices: '8 . 10 . 4 . . 2 5 . 5 . 14 14r 14*3 .', kick: 'x.........x.....' },
    cut3: { slices: '0 0 . 2 . 3 6v . 8 . 2^3 . 5 . 2*4 .' },
    cut4: { slices: '8 . 9 . 10 . 15 . 2r . 5 5 2^-5 . 6*2 6*3' },
    cut5: { slices: '0 . 2 . 0 2 . 0 . 2 6*2 . 6^5 . 6^7 .', hat: 'x.x.x.x.x.x.x.x.' },
    cut6: { slices: '10*3 . 0 . 1 . 10^-7 . 5 . 5*4 . 14 . 3r .', kick: 'x.......x.......' },
    plain: { kick: 'x.x.......x..x..', snare: '....x..-.-..x..-', hat: 'x.x.x.x.x.x.x.x.' },
    fill1: { kick: 'x.x.....x.......', snare: '....x...rrrrRRRR' },
    fill2: { slices: '2*2 2*2 2*3 2*3 2*4 2^2 2^4 2^5 2^7*2 . 2^9*3 . 2^12*6 . . .' },
    fill3: { slices: '0 . 6r . 6*3 . 10r 10r 14*4 . . . 2*8 . . .' },
  },
  sections: {
    wander: { pad: 0.8, bright: 0.3, bass: ['low'], drums: ['half', 'half2'], fills: ['half2', 'fill1'], theme: 'fragment', fx: { size: 3.5, delay: '1/8', fb: 0.35, crunch: 0.2 }, trim: -8 },
    key1: { pad: 0.85, bright: 0.45, bass: ['a2', 'low'], drums: ['plain', 'cut1'], fills: ['fill1'], theme: 'fragment', fx: { size: 3, delay: '1/8', fb: 0.32, crunch: 0.3 }, trim: -3.5 },
    key2: { pad: 0.9, bright: 0.55, bass: ['a1', 'a2'], drums: ['cut1', 'cut2', 'cut3'], fills: ['fill1', 'fill3'], counter: true, theme: 'full', fx: { size: 2.8, delay: '1/8', fb: 0.3, crunch: 0.35 }, trim: -3 },
    peak: { pad: 1, bright: 0.8, bass: ['a1', 'a3', 'a2'], drums: ['cut1', 'cut2', 'cut3', 'cut4', 'cut5', 'cut6'], fills: ['fill1', 'fill2', 'fill3'], counter: true, comp: 'pulse', theme: 'full', fx: { size: 3, delay: '1/8', fb: 0.35, crunch: 0.4 }, trim: -1.5 },
    runout: { pad: 0.85, bright: 0.3, bass: ['low'], drums: ['half'], theme: 'full', fx: { size: 6, delay: '1/8', fb: 0.45, crunch: 0.15 }, trim: -8 },
  },
  a: { midi: 69, voice: 'strings', every: 4, step: 0, len: 62, vel: 0.24 },
  layers: {
    crag: { kind: 'edit' },
    stone: { kind: 'gong', vel: 0.55, every: 4 },
    trig: { kind: 'arp', voice: 'psg', vel: 0.2, bars: ['0 . . 2 . . 4 . . 1 . . 3 . . .', '0 . . 2 . . 4 . . 5 . . 3 . 1 .'] },
  },
  ghost: 'cairngorm',
};
