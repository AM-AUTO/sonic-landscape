/** VII. The Cuillin — 120 bpm, F lydian. A is the MAJOR THIRD: the album's first true arrival, held at the end of the
 *  phrase. Bright metallic Mega Drive FM funk, clipped gabbro percussion, square-wave light. */
import { chord as c } from './chord.js';

export default {
  id: 'cuillin', numeral: 'VII', bpm: 120, swing: 0.56, lazy: 0.003, human: 0.002,
  tonic: 'F', scale: [5, 7, 9, 11, 0, 2, 4],
  kit: 'gabbro',
  chords: {
    main: [
      c('Fmaj7', 1, 'F2 C3 E3 A3 C4', 'F1', 'A3 C4 E4'),
      c('G/F', 1, 'F2 D3 G3 B3 D4', 'F1', 'B3 D4 G4'),
      c('Em7', 1, 'E2 B2 D3 G3 B3', 'E1', 'G3 B3 D4'),
      c('Am9', 1, 'A2 E3 G3 B3 C4', 'A1', 'G3 B3 C4 E4'),
    ],
    bridge: [
      c('Dm9', 1, 'D2 A2 F3 C4 E4', 'D2', 'F3 C4 E4'),
      c('Em7', 1, 'E2 B2 D3 G3 B3', 'E1', 'G3 B3 D4'),
      c('Fmaj9', 1, 'F2 C3 E3 G3 A3', 'F1', 'A3 C4 G4'),
      c('G6', 1, 'G2 D3 G3 B3 E4', 'G1', 'B3 E4 G4'),
    ],
  },
  parts: {
    pad: { voice: 'fm', patch: 'brass', vel: 0.2 },
    pad2: { voice: 'strings', vel: 0.3 },
    bass: { voice: 'fm', patch: 'slapBass', vel: 0.82 },
    theme: { voice: 'fm', patch: 'metalPluck', vel: 0.66 },
    comp: { voice: 'fm', patch: 'brass', vel: 0.42 },
    counter: { voice: 'psg', vel: 0.22 },
    arp: { voice: 'fm', patch: 'clank', vel: 0.26 },
  },
  theme: {
    call: [
      'F4 . A4 C5 . . G4 . B4 . . A4 . . . .',
      '~ . . . C5 . D5 . E5 . . C5 . . A4 .',
      'G4 . . B4 . . E4 . D4 . . E4 . . . .',
      'C5 . . B4 . . G4 . A4 . . . . . . .',
    ],
    answer: [
      'D4 . F4 A4 . . E4 . G4 . . F4 . . . .',
      '~ . . . A4 . B4 . C5 . . A4 . . F4 .',
      'G4 . . D4 . . B3 . C4 . . D4 . . E4 .',
      'A4 . . . . . . . . . . . . . . .',
    ],
  },
  counter: [
    '~ . . . . . . . . . E4 . G4 . . .',
    '~ . . . . . . . D4 . . . . . . .',
    '~ . . . . . . . . . B3 . D4 . . .',
    '~ . . . E4 . . . . . . . A3 . . .',
  ],
  bass: {
    clip: ['1 . . . ~ ~ ~ 8 ~ . 1 . ~ . . .', '1 . ~ . ~ ~ 5 . ~ . . . 8 ~ . .'],
    funk1: ['1 . ~ 8 ~ ~ 5 1 ~ 1 . 3 ~ 5 ~ 7', '1 ~ 1 8 ~ 5 ~ 1 . ~ 8 . 7 ~ 5 3'],
    funk2: ['1 ~ ~ 1 8 ~ 1 ~ 7 8 ~ 5 ~ 3 4 5', '1 . ~ 1 ~ 8 5 ~ 1 ~ 8/ . 5 7 8 ~'],
  },
  comp: {
    stab1: { kind: 'stab', bars: ['~ . S . ~ s . . ~ . s . S ~ . .', 'S ~ . . S ~ . . ~ . . S ~ . s ~'] },
    stab2: { kind: 'stab', bars: ['~ . S ~ . . S ~ . s ~ . S ~ . .', '~ . s . S ~ ~ . . . S ~ s ~ S ~'] },
  },
  drums: {
    clip: { kick: 'x.......x.......', rim: '....x..o....x...', hat: '..o...o...o...o.' },
    clip2: { kick: 'x.......x.x.....', rim: '....x..o....x..o', hat: '..o...o...o..oo.' },
    funk1: { kick: 'x..x....x.x.....', snare: '....X..-.-..X..-', hat: 'xxoxxxoxxxoxxxox' },
    funk2: { kick: 'x.x...x...x..x..', snare: '....X....-..X-o.', hat: 'x.oxx.oxx.oxx.ox', open: '..............x.' },
    shine: { kick: 'X..x..x.X..x..x.', snare: '....X..-....X.-o', hat: 'xxxxxxxxxxxxxxxx', rim: '..x....x..x....x', ride: 'x...x...x...x...' },
    shine2: { kick: 'X.x....xX.x.....', snare: '....X.-..-..X..r', hat: 'x.xxx.xxx.xxx.xx', ride: '..x...x...x...x.' },
    fill1: { kick: 'x.......x.......', snare: '....X.....xxrrRR', tom: '........x.x.....' },
    fill2: { kick: 'x..x..x..x......', tom: '............xxxx', snare: '....X.......X...' },
    fill3: { slices: '0 . 2 . 1*2 . 2 2 . 10 . 14 15*3 . 2^7*4 .' },
  },
  sections: {
    wander: { pad: 0.7, pad2: 0.6, bright: 0.45, bass: ['clip'], drums: ['clip', 'clip2'], fills: ['clip2'], theme: 'fragment', fx: { size: 3, delay: '3/16', fb: 0.4, crunch: 0.3 }, trim: -7.5 },
    key1: { pad: 0.7, pad2: 0.6, bright: 0.55, bass: ['funk1', 'clip'], drums: ['funk1', 'clip2'], fills: ['fill1'], comp: 'stab1', theme: 'fragment', fx: { size: 2.4, delay: '3/16', fb: 0.35, crunch: 0.38 }, trim: -3.5 },
    key2: { pad: 0.75, pad2: 0.7, bright: 0.65, bass: ['funk1', 'funk2'], drums: ['funk1', 'funk2'], fills: ['fill1', 'fill2'], comp: 'stab1', counter: true, theme: 'fragment', fx: { size: 2.2, delay: '3/16', fb: 0.35, crunch: 0.4 }, trim: -3 },
    key3: { chords: 'bridge', pad: 0.8, pad2: 0.8, bright: 0.7, bass: ['funk2'], drums: ['funk2', 'funk1'], fills: ['fill2', 'fill3'], comp: 'stab2', counter: true, theme: 'full', fx: { size: 2.2, delay: '3/16', fb: 0.38, crunch: 0.42 }, trim: -2.5 },
    key4: { pad: 0.85, pad2: 0.8, bright: 0.8, bass: ['funk1', 'funk2'], drums: ['shine', 'funk2'], fills: ['fill2', 'fill3'], comp: 'stab2', counter: true, theme: 'full', fx: { size: 2.2, delay: '3/16', fb: 0.38, crunch: 0.42 }, trim: -2.2 },
    peak: { pad: 1, pad2: 1, bright: 1, bass: ['funk2', 'funk1'], drums: ['shine', 'shine2'], fills: ['fill1', 'fill2', 'fill3'], comp: 'stab2', counter: true, theme: 'full', double: 12, fx: { size: 2.6, delay: '3/16', fb: 0.42, crunch: 0.45 }, trim: -1.5 },
    runout: { pad: 0.7, pad2: 0.6, bright: 0.4, bass: ['clip'], drums: ['clip'], theme: 'fragment', fx: { size: 5, delay: '3/16', fb: 0.5, crunch: 0.2 }, trim: -8 },
  },
  a: { midi: 69, voice: 'fm', patch: 'bell', every: 1, step: 14, len: 5, vel: 0.34 },
  layers: {
    crag: { kind: 'edit' },
    cairn: { kind: 'kit', drums: ['clip2', 'funk1'] },
    lochan: { kind: 'echo', voice: 'fm', patch: 'metalPluck', vel: 0.28, bars: ['~ . . . . . . . . . . . 4 . . .', '~ . . . . . 2 . . . . . 3 . . .'] },
    stone: { kind: 'gong', vel: 0.5, every: 4 },
  },
  ghost: 'coe',
};
