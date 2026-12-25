/** Corryvreckan (side 1) — 80 bpm, A mixolydian. A is the ROOT: an A pedal under everything until the bridge.
 *  Tape-dark: warm wobbling pads, long decays, a lurching swung break. The theme is the Contour Motif itself.
 *  Shape: one of the two records that still builds. */
import { chord as c } from './chord.js';

export default {
  id: 'corryvreckan', bpm: 80, swing: 0.6, lazy: 0.012, human: 0.004,
  tonic: 'A', scale: [9, 11, 1, 2, 4, 6, 7],
  kit: 'dusty', signature: 'lurch1',
  chords: {
    main: [
      c('Aadd9', 1, 'A2 E3 B3 C#4 E4', 'A1', 'C#4 E4 A4'),
      c('G/A', 1, 'A2 D3 G3 B3 D4', 'A1', 'B3 D4 G4'),
      c('D/A', 1, 'A2 D3 F#3 A3 F#4', 'A1', 'D4 F#4 A4'),
      c('Em9/A', 1, 'A2 E3 G3 B3 F#4', 'A1', 'G3 B3 D4 F#4'),
    ],
    bridge: [
      c('F#m7', 1, 'F#2 C#3 E3 A3 C#4', 'F#1', 'A3 C#4 E4', { bridge: true }),
      c('Dmaj7', 1, 'D2 A2 F#3 C#4 E4', 'D2', 'F#3 C#4 E4', { bridge: true }),
      // borrowed: the theme's F# and C# are bent to G and D over it
      c('Gm6', 1, 'G2 D3 G3 E4 Bb4', 'G1', 'D4 E4 Bb4', { scale: [7, 9, 10, 0, 2, 4, 5], bridge: true }),
      c('Aadd9', 1, 'A2 E3 B3 C#4 E4', 'A1', 'C#4 E4 B4', { bridge: true }),
    ],
  },
  // its own way of winding up: the gesture, its length in bars (seconds at the gate), and what it lands on
  noise: { kind: 'surge', bars: 4, open: 12, land: 'blow' },
  parts: {
    pad: { voice: 'strings', vel: 0.55, wobble: true },
    pad2: { voice: 'fm', patch: 'warmPad', vel: 0.34 },
    bass: { voice: 'fm', patch: 'solidBass', vel: 0.8 },
    theme: { voice: 'fm', patch: 'glassEP', vel: 0.62 },
    theme2: { voice: 'fm', patch: 'reed', vel: 0.5 },
    theme3: { voice: 'strings', vel: 0.8 },
    comp: { voice: 'fm', patch: 'glassEP', vel: 0.38 },
    counter: { voice: 'fm', patch: 'stringsFM', vel: 0.26 },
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
  // over the bridge the tune takes its own bars where the loop's would rub (by phrase and bar, from 0)
  overBridge: {
    call: { 2: 'G4 . . Bb4 . . D5 . . . . . C5 . . .' },
    answer: {
      1: 'D4 . . F#4 . . B4 . . . . . A4 . . .',
      2: 'G4 . . Bb4 . . D5 . . . C5 . . . Bb4 .',
      3: 'A4 . . . . . E4 . . . . . . . . .',
    },
  },
  counter: [
    'C#4 . . . . . . . . . . . B3 . . .',
    'D4 . . . . . . . . . . . C#4 . . .',
    'A3 . . . . . . . . . . . . . . .',
    'B3 . . . . . . . E4 . . . . . . .',
  ],
  seq: { notes: 'A3 E4 C#4 B3 F#4' },
  bass: {
    pedal: ['1 . . . . . . . . . . . ~ ~ ~ ~', '1 . . . . . . . ~ ~ 5 . . . 4 .'],
    walk: ['1 . . 8 . . ~ . . . 1 . 5 . . .', '1 . ~ ~ . . 1 . . . -2 . . . -3 .'],
    push: ['1 . . 1 ~ . . . ~ ~ 5 . . . 8 .', '1 . . ~ 8 . . 1 ~ . 5 . . . -2 .'],
  },
  comp: {
    off: { kind: 'stab', bars: ['~ . . . . . S . ~ . . . . . . .', '~ . . . . . s . . . ~ . . . S .'] },
    sway: { kind: 'stab', bars: ['~ . . S . . ~ . . . s . ~ . . .', '~ . s . . . S . ~ . . . . . s .'] },
  },
  drums: {
    tide: { kick: 'x.........o.....', rim: '........o.......', hat: '..-...-...-...-.' },
    tide2: { kick: 'x...............', rim: '........o.....-.', hat: '..-...-.o.-...-.' },
    lurch1: { kick: 'x..x......xx....', snare: '....X..-.-..X..-', hat: 'x-.xx-.xo-.xx-.x' },
    lurch2: { kick: 'x......x.x...x..', snare: '....X....-.-X.--', hat: 'x.-xx.-xx.-xxo..' },
    lurch3: { slices: '0 . 1 1v 2 . . 3 . 4 5 . 6 . . 7' },
    lurch4: { slices: '8 . . 9 10 . 3v . . 5 . 5 14 . 7v 7' },
    fill1: { kick: 'x......x.x......', snare: '....X.....-.X.rr' },
    fill2: { kick: 'x..x......x.....', snare: '....X..-.-..X-oR', hat: 'x.o.x.o.x.o.....' },
    fill3: { slices: '0 . 1 . 2 . 11 . 8 . 6 . 6*3 . 14r .' },
  },
  sections: {
    // glass piano states the tune at once over a quiet tide; the break is a long way off
    wander: { pad: 0.8, pad2: 0.5, bright: 0.2, bass: ['pedal'], drums: ['tide', 'tide2'], fills: ['tide2'], theme: 'full', swell: { at: 20, bars: 4, every: 32 },
      brk: { at: 28, bars: 4, every: 32, keep: ['theme'], after: { seq: 0.5, drums: ['tide', 'lurch2'], trim: -6 } },
      fx: { size: 10, delay: '3/16', fb: 0.55, crunch: 0.14, damp: 2600, tone: 1900 }, trim: -9 },
    // the organ takes it, the break arrives and lurches, the answer falls onto the bridge
    key1: { chords: ['main', 'bridge'], lead: 'theme2', pad: 0.6, pad2: 0.6, bright: 0.35, bass: ['walk', 'pedal'], drums: ['lurch1', 'lurch2'], fills: ['fill1'], comp: 'off', theme: 'full',
      swell: { at: 8, bars: 4, every: 24 }, brk: { at: 12, bars: 2, every: 24, keep: ['bass'], after: { comp: 'sway', drums: ['lurch2', 'lurch3'] } },
      fx: { size: 7, delay: '3/16', fb: 0.48, crunch: 0.22, damp: 3400, tone: 2400 }, trim: -4.5 },
    // strings carry it, high and slow, over the chopped break
    key2: { chords: ['bridge', 'main'], lead: 'theme3', pad2: 0.8, bright: 0.45, bass: ['walk', 'push'], drums: ['lurch3', 'lurch4'], fills: ['fill1', 'fill2'], comp: 'sway', counter: true, theme: 'full',
      fx: { size: 7, delay: '3/16', fb: 0.45, crunch: 0.25, damp: 3800, tone: 2600 }, trim: -3 },
    peak: { chords: ['bridge', 'main'], pad: 1, pad2: 0.8, bright: 0.75, bass: ['push', 'walk'], drums: ['lurch1', 'lurch3', 'lurch4', 'lurch2'], fills: ['fill2', 'fill3', 'fill1'], comp: 'sway', counter: true, theme: 'full', double: 12,
      swell: { at: 4, bars: 4, every: 16 }, fx: { size: 8, delay: '3/16', fb: 0.5, crunch: 0.32, damp: 4500, tone: 2800 }, trim: -0.3 },
    runout: { pad: 0.7, pad2: 0.5, lead: 'theme2', bright: 0.3, bass: ['pedal'], drums: ['tide'], theme: 'fragment', fx: { size: 12, delay: '3/16', fb: 0.6, crunch: 0.12, damp: 2400, tone: 1600 }, trim: -8 },
  },
  // surprise: at the peak the break comes in half a bar out while the tune and bass hold; it only lines up in the run-out
  surprise: { kind: 'offset', steps: 8 },
  a: { midi: 57, voice: 'fm', patch: 'warmPad', every: 2, step: 0, len: 28, vel: 0.26 },
  layers: {
    lochan: { kind: 'echo', voice: 'fm', patch: 'glassEP', vel: 0.34, bars: ['~ . . . . . . . . . 0 . . . . .', '~ . . . . . . . 1 . . . . . 3 .'] },
    cairn: { kind: 'kit', drums: ['lurch3', 'lurch4'] },
  },
};
