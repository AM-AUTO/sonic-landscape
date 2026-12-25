/** Cairngorm (side 6) — 60 bpm, Bb lydian and borrowed, no kit. A is the MAJOR SEVENTH, the ghost at the top of the
 *  white-out. Sixteen bars of chords (5+3+5+3) under an eight-bar tune, so the same C# lands first as a fifth and
 *  then as a third. A and E sound in every chord. */
import { chord as c } from './chord.js';

const PEAK_TUNE = {
  call: [
    'E4 . . . . . . . . . . . . . . .',
    '. . . . . . . . D4 . . . . . . .',
    'A4 . . . . . . . . . . . . . . .',
    '. . . . . . . . C#5 . . . . . . .',
  ],
  answer: [
    'D5 . . . . . . . . . . . . . . .',
    '. . . . . . . . Bb4 . . . . . . .',
    'B4 . . . . . . . . . . . . . . .',
    '. . . . . . . . E5 . . . . . . .',
  ],
};
const PEAK_WHISTLE = [
  '~ . . . E6 . . . . . . . . . . .',
  '. . . . . . . . F6 . . . E6 . . .',
  'G#6 . . . . . . . . . . . . . . .',
  '. . . . . . . . C#6 . . . . . . .',
  'Bb6 . . . . . . . . . . . . . . .',
  '. . . . A6 . . . . . . . . . . .',
  'C#7 . . . . . . . . . . . . . . .',
  '. . . . . . . . B6 . . . . . . .',
];

export default {
  id: 'cairngorm', bpm: 60, swing: 0.5, lazy: 0, human: 0.01,
  tonic: 'Bb', scale: [10, 0, 2, 4, 5, 7, 9],
  kit: null, wind: 1,
  chords: {
    main: [
      c('Bbmaj7#11', 5, 'Bb2 F3 D4 A4 E5', 'Bb1', 'D4 E4 A4'),
      c('F#m7', 3, 'F#2 C#3 A3 E4', 'F#1', 'A3 C#4 E4', { scale: [6, 8, 9, 11, 1, 2, 4] }),
      c('Gm6/9', 5, 'G2 D3 Bb3 E4 A4', 'G1', 'Bb3 E4 A4', { scale: [7, 9, 10, 0, 2, 4, 5] }),
      c('Aadd9no3', 3, 'A2 E3 B3 E4 A4', 'A1', 'B3 E4 A4', { scale: [9, 11, 1, 2, 4, 6, 8] }),
    ],
  },
  // its own way of winding up: the gesture, its length in bars (seconds at the gate), and what it lands on
  noise: { kind: 'howl', bars: 3, open: 14, land: 'blow' },
  parts: {
    pad: { voice: 'strings', vel: 0.6 },
    pad2: { voice: 'fm', patch: 'darkPad', vel: 0.36, detune: -14 },
    bass: { voice: 'fm', patch: 'subBass', vel: 0.65 },
    theme: { voice: 'fm', patch: 'choir', vel: 0.66 },
    theme2: { voice: 'fm', patch: 'stringsFM', vel: 0.56 },
    theme3: { voice: 'fm', patch: 'bell', vel: 0.34 },
    comp: { voice: 'fm', patch: 'bell', vel: 0.22 },
    counter: { voice: 'fm', patch: 'bell', vel: 0.24 },
    arp: { voice: 'fm', patch: 'bell', vel: 0.24 },
  },
  theme: {
    call: [
      'E4 . . . . . . . . . . . . . . .',
      '. . . . . . . . D4 . . . . . . .',
      'A4 . . . . . . . . . . . . . . .',
      '~ . . . . . . . F4 . . . . . . .',
    ],
    answer: [
      'E4 . . . . . . . . . . . ~ . . .',
      'C#4 . . . . . . . . . . . . . . .',
      '. . . . . . . . B3 . . . . . . .',
      'E4 . . . . . . . . . . . . . . .',
    ],
  },
  // the second lead, over all sixteen bars: it falls by tritones, leans off pitch and never lands where the tune does
  whistle: [
    '~ . . . E6 . . . . . . . . . . .',
    '. . . . . . . . F6 . . . E6 . . .',
    'Bb5 . . . . . . . . . . . . . . .',
    '. . . . . . . . . . . . A6 . . .',
    'G6 . . . . . . . E6 . . . . . . .',
    'G#6 . . . . . . . . . . . . . . .',
    '. . . . . . . . D6 . . . . . . .',
    '~ . . . . . . . C#6 . . . . . . .',
    'Bb6 . . . . . . . . . . . . . . .',
    '. . . . A6 . . . . . . . . . . .',
    'E6 . . . . . . . . . . . . . . .',
    '. . . . . . . . . . . . F6 . . .',
    'D6 . . . . . . . . . . . . . . .',
    'C#7 . . . . . . . . . . . . . . .',
    '. . . . . . . . B6 . . . . . . .',
    'G#6 . . . . . . . E6 . . . ~ . . .',
  ],
  counter: [
    '~ . . . . . . . . . . . . . . .',
    '~ . . . . . . . . . . . F4 . . .',
    '~ . . . . . . . . . . . . . . .',
    '~ . . . E4 . . . D4 . . . . . . .',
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
    // no dim intro: the whole white-out is already there, and a choir names the tune across it
    wander: { whistle: 0.55, pad: 0.8, pad2: 0.5, bright: 0.35, bass: ['sub'], theme: 'full', wind: 0.7, fx: { size: 14, delay: '1/2', fb: 0.6, crunch: 0 }, trim: -8 },
    // the pads thin to a single bowed line and the sub: nearer, emptier
    key1: { whistle: 0.85, lead: 'theme2', pad: 0.45, pad2: 0, bright: 0.25, bass: ['breathe'], theme: 'full', comp: 'far', wind: 0.35,
      swell: { at: 4, bars: 3, every: 16 }, fx: { size: 10, delay: '1/2', fb: 0.55, crunch: 0 }, trim: -8.5 },
    key2: { whistle: 0.75, leadOct: 12, lead: 'theme3', pad: 0.75, pad2: 0.8, bright: 0.55, bass: ['sub'], theme: 'full', comp: 'far', counter: false, wind: 0.85,
      brk: { at: 4, bars: 2, every: 16, keep: ['theme'], after: {} }, fx: { size: 14, delay: '1/2', fb: 0.62, crunch: 0.05 }, trim: -5 },
    key3: { whistle: 0.85, leadOct: 12, pad: 0.75, pad2: 0.8, bright: 0.55, bass: ['sub'], theme: 'full', comp: 'far', wind: 0.9, fx: { size: 14, delay: '1/2', fb: 0.65, crunch: 0.05 }, trim: -4 },
    // the peak walks all four chords, two bars each, with its own line: the step from Bb to B natural is the event.
    // The second lead stays out until the void has passed, so that its return lands
    peak: { barsPerChord: 2, whistle: 0.75, whistleFrom: 4, whistleLine: PEAK_WHISTLE, tune: PEAK_TUNE, pad: 0.85, pad2: 0.7, bright: 0.9, bass: ['sub'], theme: 'full', double: 12, comp: 'far', wind: 1, fx: { size: 14, delay: '1/2', fb: 0.68, crunch: 0.15 }, trim: 1.5 },
    runout: { whistle: 0.45, pad: 0.6, pad2: 0.5, bright: 0.2, bass: ['sub'], theme: 'fragment', wind: 0.4, fx: { size: 14, delay: '1/2', fb: 0.6, crunch: 0 }, trim: -9 },
  },
  // surprise: in the middle of the peak everything but the A stops for two bars; it comes back a quarter-tone flat against it
  surprise: { kind: 'drone', at: 2, bars: 2, flat: 8 },
  openingSet: { whistle: 0 },
  a: { midi: 69, voice: 'fm', patch: 'choir', every: 4, step: 32, len: 40, vel: 0.3 },
  layers: {
    summit: { kind: 'swell', voice: 'strings', vel: 0.4, notes: ['E5', 'C#5', 'D5', 'E5'] },
    cairn: { kind: 'gong', vel: 0.4, every: 2 },
    lochan: { kind: 'echo', voice: 'fm', patch: 'bell', vel: 0.3, bars: ['~ . . . . . . . 1 . . . . . . .', '~ . . . . . . . . . . . 3 . . .'] },
  },
};
