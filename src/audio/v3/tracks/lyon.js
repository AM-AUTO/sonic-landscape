/** Glen Lyon (side 3) — 60 bpm, D. A is the FIFTH: an A and D held while the bass walks down under them,
 *  D - C - B - Bb - A. Prepared FM piano. Shape: the piano states the tune alone, the band gathers, and at the
 *  peak everyone leaves it again. */
import { chord as c } from './chord.js';

export default {
  id: 'lyon', bpm: 60, swing: 0.5, lazy: 0.004, human: 0.009,
  tonic: 'D', scale: [2, 4, 6, 7, 9, 11, 1],
  kit: 'gabbro', signature: 'ice2',
  chords: {
    main: [
      c('Dsus2', 2, 'D2 A2 E3 A3 D4', 'D2', 'E4 A4 D4'),
      c('D/C', 1, 'C3 A3 D4 F#4', 'C2', 'A3 D4 F#4', { scale: [2, 4, 6, 7, 9, 11, 0] }),
      c('Gadd9/B', 2, 'B2 G3 A3 D4', 'B1', 'G3 A3 D4'),
      c('Gmadd9/Bb', 1, 'Bb2 G3 A3 D4', 'Bb1', 'G3 A3 D4', { scale: [7, 9, 10, 0, 2, 4, 6] }),
      // the way down breaks its step here: Bb, up to Eb, then the A
      c('Ebmaj7#11', 1, 'Eb2 Bb2 G3 A3 D4', 'Eb2', 'G3 A3 D4', { scale: [3, 5, 7, 9, 10, 0, 2] }),
      c('A7sus4', 1, 'A2 E3 G3 D4', 'A1', 'G3 D4 E4', { scale: [9, 11, 1, 2, 4, 6, 7] }),
    ],
  },
  // its own way of winding up: the gesture, its length in bars (seconds at the gate), and what it lands on
  noise: { kind: 'fall', bars: 1, open: 6, land: 'silence' },
  parts: {
    pad: { voice: 'strings', vel: 0.34, dark: true },
    bass: { voice: 'fm', patch: 'subBass', vel: 0.6 },
    theme: { voice: 'keys', vel: 0.86, pair: true },
    theme2: { voice: 'fm', patch: 'stringsFM', vel: 0.6 },
    theme3: { voice: 'fm', patch: 'stoneMallet', vel: 0.66 },
    comp: { voice: 'keys', vel: 0.34 },
    counter: { voice: 'keys', vel: 0.4 },
    arp: { voice: 'keys', vel: 0.36 },
  },
  theme: {
    call: [
      'A4 . . A4 . . . . D4 . E4 . . . . .',
      '~ . . . . . B4 . . . A4 . . . E4 .',
      'F#4 . . F#4 . . . . D4 . A3 . . . . .',
      '~ . . . . . G4 . . . . . . . . .',
    ],
    answer: [
      'B4 . . B4 . . . . A4 . D4 . . . . .',
      '~ . . . Bb4 . . . . . A4 . . . G4 .',
      'D4 . . D4 . . . . Bb3 . A3 . . . . .',
      '~ . . . . . . . E4 . . . A4 . . .',
    ],
  },
  counter: [
    '~ . . . . . . . . . . . A3 . . .',
    'D3 . . . . . . . E3 . . . . . . .',
    '~ . . . . . . . . . A4 . D4 . . .',
    'D4 . . . . . . . A3 . . . . . . .',
  ],
  bass: {
    slow: ['1 . . . . . . . . . . . . . . .', '~ . . . . . . . . . . . . . . .'],
    step: ['1 . . . . . . . . . . . ~ ~ ~ ~', '1 . . . . . ~ ~ ~ ~ ~ ~ 8 . . .'],
    walk: ['1 . . . . . ~ . . . 1 . . . 5 .', '8 . . . . . 5 . . . . . 1 . . .'],
  },
  comp: {
    rip1: { kind: 'arp', base: 50, bars: ['0 . 2 . 3 . 4 . . . 3 . 2 . . .', '~ . . . . . . . 1 . 2 . 4 . 3 .'] },
    rip2: { kind: 'arp', base: 50, bars: ['0 2 3 2 4 3 2 . ~ . . . 5 4 3 2', '1 . 3 4 ~ . . . 0 2 4 5 4 . . .'] },
    rip3: { kind: 'arp', base: 45, bars: ['0 . . . ~ . . . . . . . . . . .', '~ . . . . . . . 2 . . . . . . .'] },
  },
  drums: {
    ticks: { rim: '...-.........-..', ghost: '..........-.....' },
    ice2: { kick: 'o.....-.........', rim: '..-.....-..-....', snare: '........o.......', ghost: '....--......-...' },
    broke: { kick: 'x.....x...o.....', snare: '........X.......', rim: '..-.-..-..-.-.-.', ghost: '....-.-.....-...' },
    broke2: { kick: 'x..o......x.....', snare: '........X.....-o', rim: '--..-..--..-..-.', ghost: '......-....-....' },
    fill1: { kick: 'x...............', snare: '............rRRR' },
    fill2: { kick: 'x.......x.......', rim: '........rrrrRRRR', snare: '........X.......' },
  },
  sections: {
    // the piano alone, close and dry, says the whole tune
    wander: { pad: 0, bright: 0.3, theme: 'full', fx: { size: 3, delay: '3/8', fb: 0.3, crunch: 0 }, trim: -5 },
    // bowed voices take the tune; the piano turns to figures; frost underfoot
    key1: { lead: 'theme2', pad: 0.55, bright: 0.3, bass: ['step'], drums: ['ticks'], fills: ['ticks'], comp: 'rip1', theme: 'full',
      brk: { at: 4, bars: 4, every: 16, keep: ['theme'], after: { comp: 'rip2' } }, fx: { size: 9, delay: '3/8', fb: 0.42, crunch: 0.05 }, trim: -7.5 },
    // the thaw: glass piano, a broken beat, walking bass: the loudest this record gets
    key2: { lead: 'theme3', pad: 0.85, bright: 0.55, bass: ['walk'], drums: ['ice2', 'broke', 'ice2', 'broke2'], fills: ['fill1', 'fill2'], comp: 'rip2', counter: true, theme: 'full',
      swell: { at: 2, bars: 3, every: 16 }, fx: { size: 6, delay: '3/8', fb: 0.4, crunch: 0.15 }, trim: -3.5 },
    key3: { lead: 'theme2', pad: 0.7, bright: 0.5, bass: ['walk', 'step'], drums: ['broke', 'broke2'], fills: ['fill1', 'fill2'], comp: 'rip2', counter: true, theme: 'full', fx: { size: 7, delay: '3/8', fb: 0.42, crunch: 0.15 }, trim: -3.5 },
    // the piano alone again, loud now, with the whole room open behind it (one blow from the band on the Bb)
    peak: { pad: 0, bright: 0.9, comp: 'rip3', theme: 'full', from: 3, double: 12,
      brk: { at: 0, bars: 2, keep: ['theme'], grains: false, after: { pad: 0.85, comp: 'rip2', bass: ['walk'], drums: ['broke', 'broke2'], fills: ['fill1', 'fill2'], counter: true } }, fx: { size: 12, delay: '3/8', fb: 0.5, crunch: 0 }, trim: 0 },
    runout: { pad: 0.5, bright: 0.2, bass: ['slow'], theme: 'fragment', fx: { size: 12, delay: '3/8', fb: 0.5, crunch: 0 }, trim: -9 },
  },
  surprise: { kind: 'onehit', on: 'Gmadd9/Bb' },
  a: { midi: 45, voice: 'keys', every: 4, step: 0, len: 32, vel: 0.62 },
  layers: {
    waterfall: { kind: 'cascade', voice: 'keys', vel: 0.34 },
    stone: { kind: 'gong', vel: 0.55, every: 2 },
    bothy: { kind: 'double', voice: 'fm', patch: 'glassEP', vel: 0.34, octave: -12 },
  },
};
