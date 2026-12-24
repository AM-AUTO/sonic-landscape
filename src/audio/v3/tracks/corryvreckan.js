/** I. Corryvreckan — 80 bpm, A mixolydian. A is the ROOT: every chord sits on an A pedal until the bridge.
 *  Warm wobbling FM pads, a slow swung break, tape hiss. The theme is the Contour Motif itself. */
import { chord as c } from './chord.js';

export default {
  id: 'corryvreckan', numeral: 'I', bpm: 80, swing: 0.6, lazy: 0.012, human: 0.004,
  tonic: 'A', scale: [9, 11, 1, 2, 4, 6, 7],
  kit: 'dusty',
  chords: {
    main: [
      c('Aadd9', 1, 'A2 E3 B3 C#4 E4', 'A1', 'C#4 E4 A4'),
      c('G/A', 1, 'A2 D3 G3 B3 D4', 'A1', 'B3 D4 G4'),
      c('D/A', 1, 'A2 D3 F#3 A3 F#4', 'A1', 'D4 F#4 A4'),
      c('Em9/A', 1, 'A2 E3 G3 B3 F#4', 'A1', 'G3 B3 D4 F#4'),
    ],
    bridge: [
      c('F#m7', 1, 'F#2 C#3 E3 A3 C#4', 'F#1', 'A3 C#4 E4'),
      c('Dmaj7', 1, 'D2 A2 F#3 C#4 E4', 'D2', 'F#3 C#4 E4'),
      c('G6', 1, 'G2 D3 G3 B3 E4', 'G1', 'B3 E4 G4'),
      c('Aadd9', 1, 'A2 E3 B3 C#4 E4', 'A1', 'C#4 E4 B4'),
    ],
  },
  parts: {
    pad: { voice: 'strings', vel: 0.55, wobble: true },
    pad2: { voice: 'fm', patch: 'warmPad', vel: 0.34 },
    bass: { voice: 'fm', patch: 'solidBass', vel: 0.8 },
    theme: { voice: 'fm', patch: 'glassEP', vel: 0.62 },
    comp: { voice: 'fm', patch: 'glassEP', vel: 0.38 },
    counter: { voice: 'fm', patch: 'hollowOrgan', vel: 0.34 },
    arp: { voice: 'fm', patch: 'metalPluck', vel: 0.34 },
  },
  theme: {
    call: [
      'A4 . . C#5 . . E5 . . . B4 . D5 . . .',
      '. . . . ~ ~ ~ ~ B4 . . . A4 . G4 .',
      'F#4 . . A4 . . D5 . . . . . C#5 . . .',
      'B4 . . . . . . . E4 . . F#4 . . G4 .',
    ],
    answer: [
      'E4 . . A4 . . C#5 . . . F#4 . B4 . . .',
      'D4 . . G4 . . B4 . . . . . A4 . . .',
      'F#4 . . A4 . . D4 . . . E4 . . . F#4 .',
      'B3 . . . . . A3 . . . . . . . . .',
    ],
  },
  counter: [
    'C#4 . . . . . . . . . . . B3 . . .',
    'D4 . . . . . . . . . . . C#4 . . .',
    'A3 . . . . . . . . . . . . . . .',
    'B3 . . . . . . . E4 . . . . . . .',
  ],
  bass: {
    pedal: ['1 . . . . . . . . . . . ~ ~ ~ ~', '1 . . . . . . . ~ ~ 5 . . . 4 .'],
    walk: ['1 . . 8 . . ~ . . . 1 . 5 . . .', '1 . ~ ~ . . 1 . . . -2 . . . -3 .'],
    push: ['1 . 1 . ~ . 5 . . . 1 . 7 . 5 .', '1 . . ~ 8 . . 1 ~ . 5 . . . -2 .'],
  },
  comp: {
    off: { kind: 'stab', bars: ['~ . . . . . S . ~ . . . . . . .', '~ . . . . . s . . . ~ . . . S .'] },
    sway: { kind: 'stab', bars: ['~ . . S . . ~ . . . s . ~ . . .', '~ . s . . . S . ~ . . . . . s .'] },
  },
  drums: {
    tide: { kick: 'x.........o.....', rim: '........o.......', hat: '..-...-...-...-.' },
    tide2: { kick: 'x...............', rim: '........o.....-.', hat: '..-...-.o.-...-.' },
    slow: { kick: 'x......x..x.....', snare: '....X.......X...', hat: 'x.o.x.o.x.o.x.o.', ghost: '.......-.-.....-' },
    slow2: { kick: 'x.....x...x...x.', snare: '....X.......X..o', hat: 'x.o.x.ooxxo.x.o.', ghost: '.-.....-.-......' },
    break1: { slices: '0 . 1 . 2 . 3 . 4 . 5 . 6 . 7 .' },
    break2: { slices: '8 . 9 . 10 . 11 . 12 . 13 . 14 . 15 .' },
    break3: { slices: '0 . 1 . 10 . 3 . 8 . 5 . 6 . 6v .' },
    fill1: { kick: 'x......x.x......', snare: '....X.....-.X.rr' },
    fill2: { kick: 'x..x......x.....', snare: '....X..-.-..X-oR', hat: 'x.o.x.o.x.o.....' },
    fill3: { slices: '0 . 1 . 2 . 11 . 8 . 6 . 6*3 . 14r .' },
  },
  sections: {
    wander: { pad: 0.8, pad2: 0.5, bright: 0.25, bass: ['pedal'], drums: ['tide', 'tide2'], fills: ['tide2'], theme: 'fragment', fx: { size: 5, delay: '3/16', fb: 0.5, crunch: 0.14 }, trim: -8.5 },
    key1: { pad: 0.85, pad2: 0.6, bright: 0.4, bass: ['walk', 'pedal'], drums: ['slow', 'break1'], fills: ['fill1', 'fill3'], comp: 'off', theme: 'fragment', fx: { size: 4.5, delay: '3/16', fb: 0.45, crunch: 0.2 }, trim: -4 },
    key2: { chords: 'bridge', pad: 0.9, pad2: 0.6, bright: 0.5, bass: ['walk', 'push'], drums: ['slow', 'slow2', 'break2'], fills: ['fill1', 'fill2'], comp: 'sway', counter: true, theme: 'fragment', fx: { size: 4.5, delay: '3/16', fb: 0.45, crunch: 0.22 }, trim: -3.5 },
    peak: { pad: 1, pad2: 0.8, bright: 0.8, bass: ['push', 'walk'], drums: ['break2', 'break3', 'slow2'], over: 'slow', fills: ['fill2', 'fill3', 'fill1'], comp: 'sway', counter: true, theme: 'full', hats: 0.3, fx: { size: 5, delay: '3/16', fb: 0.5, crunch: 0.3 }, trim: -1.5 },
    runout: { pad: 0.7, pad2: 0.5, bright: 0.35, bass: ['pedal'], drums: ['tide'], theme: 'fragment', fx: { size: 7, delay: '3/16', fb: 0.55, crunch: 0.12 }, trim: -8 },
  },
  a: { midi: 57, voice: 'fm', patch: 'warmPad', every: 2, step: 0, len: 28, vel: 0.26 },
  layers: {
    lochan: { kind: 'echo', voice: 'fm', patch: 'glassEP', vel: 0.34, bars: ['~ . . . . . . . . . 0 . . . . .', '~ . . . . . . . 1 . . . . . 3 .'] },
    cairn: { kind: 'kit', drums: ['break1', 'break2'] },
  },
  ghost: null,
};
