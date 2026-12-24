/** V. Cairngorm — 60 bpm, Bb lydian, no kit. A is the MAJOR SEVENTH: the ghost note at the top of the white-out,
 *  almost the tonic and never quite. Wind, sub, slow chords four bars deep; only fragments of the theme survive. */
import { chord as c } from './chord.js';

export default {
  id: 'cairngorm', numeral: 'V', bpm: 60, swing: 0.5, lazy: 0, human: 0.01,
  tonic: 'Bb', scale: [10, 0, 2, 4, 5, 7, 9],
  kit: null, wind: 1,
  chords: {
    main: [
      c('Bbmaj7#11', 4, 'Bb2 F3 D4 A4 E5', 'Bb1', 'D4 E4 A4'),
      c('Fmaj9/A', 4, 'A2 F3 C4 E4 G4', 'A1', 'C4 E4 G4'),
      c('Gm9', 4, 'G2 D3 Bb3 F4 A4', 'G1', 'Bb3 F4 A4'),
      c('Bbmaj7#11', 4, 'Bb2 F3 A3 D4 E4', 'Bb1', 'A3 D4 E4'),
    ],
  },
  parts: {
    pad: { voice: 'strings', vel: 0.6 },
    pad2: { voice: 'fm', patch: 'darkPad', vel: 0.36 },
    bass: { voice: 'fm', patch: 'subBass', vel: 0.65 },
    theme: { voice: 'fm', patch: 'choir', vel: 0.55 },
    counter: { voice: 'fm', patch: 'bell', vel: 0.24 },
    comp: { voice: 'fm', patch: 'bell', vel: 0.22 },
    arp: { voice: 'fm', patch: 'bell', vel: 0.24 },
  },
  theme: {
    call: [
      'Bb3 . . . . . . . D4 . . . . . . .',
      'F4 . . . . . . . . . . . ~ . . .',
      'C4 . . . . . . . E4 . . . . . . .',
      '. . . . ~ . . . . . . . . . . .',
    ],
    answer: [
      'D4 . . . . . . . F4 . . . . . . .',
      'A4 . . . . . . . . . . . . . . .',
      'G4 . . . . . . . E4 . . . . . . .',
      'D4 . . . . . . . . . . . . . . .',
    ],
  },
  counter: [
    '~ . . . . . . . . . . . . . . .',
    '~ . . . . . . . . . . . F3 . . .',
    '~ . . . . . . . . . . . . . . .',
    '~ . . . E3 . . . D3 . . . . . . .',
  ],
  bass: {
    sub: ['1 . . . . . . . . . . . . . . .', '. . . . . . . . . . . . . . . .'],
    breathe: ['1 . . . . . . . . . . . . . . .', '. . . . . . . . ~ ~ ~ ~ ~ ~ ~ ~', '1 . . . . . . . 5 . . . . . . .', '. . . . . . . . . . . . ~ ~ ~ ~'],
  },
  comp: {
    far: { kind: 'arp', base: 50, bars: ['~ . . . . . . . . . . . . . . .', '~ . . . . . . . 2 . . . . . . .', '~ . . . . . . . . . . . . . . .', '~ . . . . . . . . . . . 3 . . .'] },
  },
  drums: {},
  sections: {
    wander: { pad: 0.55, bright: 0.15, bass: ['breathe'], theme: 'fragment', wind: 0.55, fx: { size: 15, delay: '1/2', fb: 0.6, crunch: 0 }, trim: -10 },
    key1: { pad: 0.7, pad2: 0.6, bright: 0.3, bass: ['breathe'], theme: 'fragment', comp: 'far', wind: 0.7, fx: { size: 15, delay: '1/2', fb: 0.62, crunch: 0 }, trim: -5.5 },
    key2: { pad: 0.8, pad2: 0.75, bright: 0.45, bass: ['sub'], theme: 'full', comp: 'far', counter: true, wind: 0.8, fx: { size: 15, delay: '1/2', fb: 0.62, crunch: 0 }, trim: -4 },
    key3: { pad: 0.85, pad2: 0.8, bright: 0.55, bass: ['sub'], theme: 'full', comp: 'far', counter: true, wind: 0.9, fx: { size: 15, delay: '1/2', fb: 0.65, crunch: 0.05 }, trim: -3 },
    peak: { pad: 1, pad2: 1, bright: 0.85, bass: ['sub'], theme: 'full', double: 12, comp: 'far', counter: true, wind: 1, fx: { size: 15, delay: '1/2', fb: 0.68, crunch: 0.1 }, trim: 0.5 },
    runout: { pad: 0.6, pad2: 0.5, bright: 0.2, bass: ['sub'], theme: 'fragment', wind: 0.4, fx: { size: 15, delay: '1/2', fb: 0.6, crunch: 0 }, trim: -9 },
  },
  a: { midi: 69, voice: 'fm', patch: 'choir', every: 4, step: 32, len: 40, vel: 0.3 },
  layers: {
    summit: { kind: 'swell', voice: 'strings', vel: 0.4, notes: ['E5', 'C5', 'D5', 'D5'] },
    cairn: { kind: 'gong', vel: 0.4, every: 2 },
    lochan: { kind: 'echo', voice: 'fm', patch: 'bell', vel: 0.3, bars: ['~ . . . . . . . 1 . . . . . . .', '~ . . . . . . . . . . . 3 . . .'] },
  },
  ghost: 'corryvreckan',
};
