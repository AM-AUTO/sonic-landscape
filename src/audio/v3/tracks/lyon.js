/** III. Glen Lyon — 60 bpm, D suspended. A is the FIFTH: a single struck string that keeps returning under frozen air.
 *  Prepared FM piano, hammer noise, detuned pairs. The F# is rationed: it appears once a phrase and means something. */
import { chord as c } from './chord.js';

export default {
  id: 'lyon', numeral: 'III', bpm: 60, swing: 0.5, lazy: 0.004, human: 0.009,
  tonic: 'D', scale: [2, 4, 6, 7, 9, 11, 1],
  kit: 'gabbro',
  chords: {
    main: [
      c('Dsus2', 2, 'D2 A2 E3 A3 D4', 'D2', 'E4 A4 D4'),
      c('Gmaj7', 2, 'G2 D3 F#3 B3 D4', 'G1', 'B3 D4 G4'),
      c('D/F#', 2, 'F#2 D3 A3 D4 E4', 'F#1', 'A3 D4 E4'),
      c('Asus4', 2, 'A2 E3 A3 D4 E4', 'A1', 'D4 E4 A4'),
    ],
    bridge: [
      c('Bm7', 2, 'B2 F#3 A3 D4', 'B1', 'D4 F#4 A4'),
      c('Gmaj7#11', 2, 'G2 D3 B3 C#4', 'G1', 'B3 C#4 D4'),
      c('Em9', 2, 'E2 B2 G3 D4 F#4', 'E2', 'G3 D4 F#4'),
      c('Asus4', 2, 'A2 E3 A3 D4 E4', 'A1', 'D4 E4 A4'),
    ],
  },
  parts: {
    pad: { voice: 'strings', vel: 0.34, dark: true },
    piano: { voice: 'keys', vel: 0.55 },
    bass: { voice: 'fm', patch: 'subBass', vel: 0.6 },
    theme: { voice: 'keys', vel: 0.82, pair: true },
    comp: { voice: 'keys', vel: 0.34 },
    counter: { voice: 'keys', vel: 0.4 },
    arp: { voice: 'keys', vel: 0.36 },
  },
  theme: {
    call: [
      'D4 . F#4 . A4 . . E4 . . G4 . . . . .',
      '~ . . . . . . . A3 . . . E4 . . .',
      'D4 . . . G4 . . . B4 . . A4 . . . .',
      '. . . . . . ~ . E4 . . . D4 . . .',
    ],
    answer: [
      'F#3 . A3 . D4 . . B3 . . E4 . . . . .',
      '~ . . . . . . . E3 . . . B3 . . .',
      'A3 . . . D4 . . . E4 . . G4 . . . .',
      'A4 . . . . . . . . . . . . . . .',
    ],
  },
  counter: [
    '~ . . . . . . . . . . . A3 . . .',
    'D3 . . . . . . . E3 . . . . . . .',
    '~ . . . . . . . . . E4 . D4 . . .',
    'B3 . . . . . . . A3 . . . . . . .',
  ],
  bass: {
    slow: ['1 . . . . . . . . . . . . . . .', '~ . . . . . . . . . . . . . . .'],
    step: ['1 . . . . . . . . . . . ~ ~ ~ ~', '~ ~ ~ ~ ~ ~ 5 . . . . . . . . .'],
    walk: ['1 . . . . . ~ . . . 1 . . . 5 .', '8 . . . . . 5 . . . . . -2 . . .'],
  },
  comp: {
    rip1: { kind: 'arp', base: 50, bars: ['0 . 2 . 3 . 4 . . . 3 . 2 . . .', '~ . . . . . . . 1 . 2 . 4 . 3 .'] },
    rip2: { kind: 'arp', base: 50, bars: ['0 2 3 2 4 3 2 . ~ . . . 5 4 3 2', '1 . 3 4 ~ . . . 0 2 4 5 4 . . .'] },
    rip3: { kind: 'arp', base: 50, bars: ['0 1 2 3 4 5 6 4 2 . . . . . . .', '~ . . . 6 5 4 3 2 3 4 . 1 . . .'] },
  },
  drums: {
    ticks: { rim: '...-.........-..', ghost: '..........-.....' },
    ticks2: { rim: '.......-..-.....', ghost: '..-..........-..' },
    ice: { kick: 'o.........-.....', rim: '....-..-....-.-.', ghost: '.......-......--' },
    ice2: { kick: 'o.....-.........', rim: '..-.....-..-....', snare: '........o.......', ghost: '....--......-...' },
    broke: { kick: 'x.....x...o.....', snare: '........X.......', rim: '..-.-..-..-.-.-.', ghost: '....-.-.....-...' },
    broke2: { kick: 'x..o......x.....', snare: '........X.....-o', rim: '--..-..--..-..-.', ghost: '......-....-....' },
    fill1: { kick: 'x...............', snare: '............rRRR' },
    fill2: { kick: 'x.......x.......', rim: '........rrrrRRRR', snare: '........X.......' },
  },
  sections: {
    wander: { pad: 0.5, bright: 0.2, bass: ['slow'], drums: ['ticks', 'ticks2'], fills: ['ticks2'], comp: 'rip1', theme: 'fragment', fx: { size: 8, delay: '3/8', fb: 0.4, crunch: 0 }, trim: -7 },
    key1: { pad: 0.55, bright: 0.3, bass: ['step'], drums: ['ticks', 'ice'], fills: ['ticks2'], comp: 'rip1', theme: 'fragment', fx: { size: 7, delay: '3/8', fb: 0.38, crunch: 0.05 }, trim: -3.5 },
    key2: { pad: 0.65, bright: 0.45, bass: ['step', 'walk'], drums: ['ice', 'ice2'], fills: ['fill1'], comp: 'rip2', counter: true, theme: 'fragment', fx: { size: 6, delay: '3/8', fb: 0.38, crunch: 0.1 }, trim: -3 },
    key3: { chords: 'bridge', pad: 0.7, bright: 0.5, bass: ['walk'], drums: ['ice2', 'broke'], fills: ['fill1', 'fill2'], comp: 'rip2', counter: true, theme: 'fragment', fx: { size: 6, delay: '3/8', fb: 0.4, crunch: 0.12 }, trim: -2.5 },
    peak: { pad: 0.9, bright: 0.7, bass: ['walk', 'step'], drums: ['broke', 'broke2'], fills: ['fill1', 'fill2'], comp: 'rip3', counter: true, theme: 'full', fx: { size: 7, delay: '3/8', fb: 0.45, crunch: 0.15 }, trim: -1 },
    runout: { pad: 0.5, bright: 0.2, bass: ['slow'], drums: ['ticks'], comp: 'rip1', theme: 'fragment', fx: { size: 9, delay: '3/8', fb: 0.5, crunch: 0 }, trim: -7.5 },
  },
  a: { midi: 45, voice: 'keys', every: 4, step: 0, len: 32, vel: 0.62 },
  layers: {
    waterfall: { kind: 'cascade', voice: 'keys', vel: 0.34 },
    stone: { kind: 'gong', vel: 0.55, every: 2 },
    bothy: { kind: 'double', voice: 'fm', patch: 'glassEP', vel: 0.34, octave: -12 },
  },
  ghost: 'cruachan',
};
