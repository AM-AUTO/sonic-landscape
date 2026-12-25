/** Cruachan (side 2) — 120 bpm, F# minor. A is the MINOR THIRD, held by the turbine pump deep in the hollow mountain.
 *  Machine dub techno. The upper voicing is frozen (A C# E G#) and only the bass moves under it, F# - F - D.
 *  Shape: starts running at full, drops to a kickless hall, rebuilds with the kick in the wrong place. */
import { chord as c } from './chord.js';

export default {
  id: 'cruachan', bpm: 120, swing: 0.52, lazy: 0.002, human: 0.0015,
  tonic: 'F#', scale: [6, 8, 9, 11, 1, 2, 4],
  kit: 'electro', signature: 'skew',
  chords: {
    main: [
      c('F#m9', 3, 'F#2 C#3 A3 E4 G#4', 'F#1', 'A3 C#4 E4 G#4'),
      c('Fmaj7#5#9', 2, 'F2 C#3 A3 E4 G#4', 'F1', 'A3 C#4 E4 G#4', { scale: [5, 8, 9, 11, 1, 2, 4] }),
      c('Dmaj9#11', 3, 'D2 C#3 A3 E4 G#4', 'D2', 'A3 C#4 E4 G#4'),
    ],
  },
  // its own way of winding up: the gesture, its length in bars (seconds at the gate), and what it lands on
  noise: { kind: 'gate', bars: 4, open: 8, land: 'blow' },
  parts: {
    pad: { voice: 'fm', patch: 'choir', vel: 0.42 },
    pad2: { voice: 'strings', vel: 0.28 },
    bass: { voice: 'fm', patch: 'growl', vel: 0.8 },
    theme: { voice: 'fm', patch: 'stab', vel: 0.5 },
    theme2: { voice: 'fm', patch: 'turbine', vel: 0.5 },
    theme3: { voice: 'psg', vel: 0.4, vib: true },
    comp: { voice: 'fm', patch: 'hollowOrgan', vel: 0.34 },
    counter: { voice: 'psg', vel: 0.24 },
    arp: { voice: 'fm', patch: 'metalPluck', vel: 0.42 },
  },
  theme: {
    call: [
      '~ . . . . . G#4 . . . . . A4 . . .',
      'E5 . . . . . . . . . C#5 . . . . .',
      '~ . . . . . G#4 . . . . . A4 . . .',
      'C#5 . . . . . . . . . . . B4 . . .',
    ],
    answer: [
      'A4 . . . . . F4 . . . . . . . . .',
      '~ . . . . . E4 . . . . . F#4 . . .',
      'C#5 . . . . . . . . . A4 . . . . .',
      'G#4 . . . . . E4 . . . . . . . . .',
    ],
  },
  counter: [
    '~ . . . . . . . C#4 . . . E4 . . .',
    '~ . . . . . . . . . . . F#4 . E4 .',
    '~ . . . . . . . A3 . . . C#4 . . .',
    '~ . . . G#3 . . . B3 . . . . . . .',
  ],
  seq: { notes: 'A3 C#4 E4 G#3 B3' },
  bass: {
    dub: ['1 . . ~ ~ ~ ~ 1 ~ ~ 1 . . ~ ~ ~', '~ ~ ~ 1 . . ~ ~ 8 ~ ~ 1 . . ~ ~'],
    pumped: ['1 . ~ 1 . ~ ~ 1 ~ 8 1 . ~ ~ 1 5', '~ ~ ~ 1 . . 1 . ~ ~ 1 . ~ 7 8 5'],
    deep: ['1 . . . . . ~ ~ ~ ~ ~ ~ ~ ~ ~ ~', '~ ~ ~ 1 . . . . ~ ~ ~ ~ ~ ~ ~ ~'],
  },
  comp: {
    chug: { kind: 'stab', bars: ['~ . . s ~ . . . ~ . s . ~ . . .', '~ . . s ~ . . . ~ . . . ~ . s .'] },
  },
  drums: {
    run: { kick: 'x...x...x...x...', open: '..o...o...o...o.', hat: '-.-.-.-.-.-.-.-.' },
    run2: { kick: 'x...x...x...x...', rim: '...o..o..o..o..o', open: '..o...o...o...o.' },
    hall: { rim: '..x....x..x.x...', hat: '-.--.-.-.-.--.-.' },
    skew: { kick: 'X..x..x...X..x..', snare: '........X.......', hat: '-.xx-.x.-.xx-.x-', rim: '..x....x..x.x...' },
    skew2: { kick: 'X..x..x...X.....', snare: '........X.....-.', hat: '-.xx-.xx-.xx-.x-', rim: '..x....x..x.x..x' },
    drive: { kick: 'X...X...X...X...', snare: '....X.......X...', open: '..x...x...x...x.', hat: 'xx.xxx.xxx.xxx.x', ride: 'o.o.o.o.o.o.o.o.' },
    fill1: { kick: 'x...x...x...x.x.', snare: '............r.RR' },
    fill2: { kick: 'x...x...x.......', tom: '........x.x.xxxx' },
    fill3: { kick: 'x...x...x...x...', open: '..x...x...x.....', snare: '.......-.-..xxrr' },
  },
  sections: {
    // the machine is already running: kick, the figure in five, the pump; the tune arrives on the ninth bar
    wander: { pad: 0, pad2: 0, bright: 0.4, bass: ['dub'], drums: ['run', 'run2'], fills: ['fill1'], seq: 0.7, theme: 'full', stateAt: 8,
      swell: { at: 20, bars: 8, every: 32 }, brk: { at: 16, bars: 4, every: 32, keep: ['bass'], after: { comp: 'chug', drums: ['run2', 'skew'], trim: -5.5 } },
      fx: { size: 3, delay: '3/16', fb: 0.5, crunch: 0.2 }, trim: -3.5 },
    // the kick stops: a hall inside the mountain, choir and organ, the tune in full
    key1: { lead: 'theme2', pad: 1, pad2: 0.7, bright: 0.3, bass: ['deep'], drums: ['hall'], fills: ['hall'], seq: 0.3, theme: 'full', counter: true,
      fx: { size: 9, delay: '3/8', fb: 0.62, crunch: 0.1 }, trim: -9 },
    // the dub beat: a square wave has the tune now
    key2: { lead: 'theme3', pad: 0.6, bright: 0.55, bass: ['dub', 'pumped'], drums: ['skew', 'skew2'], fills: ['fill1', 'fill2'], seq: 0.8, comp: 'chug', theme: 'full',
      fx: { size: 3.5, delay: '3/16', fb: 0.5, crunch: 0.3 }, trim: -3.5 },
    peak: { pad: 0.9, pad2: 0.6, bright: 0.85, bass: ['pumped', 'dub'], drums: ['drive', 'skew', 'drive', 'skew2'], fills: ['fill1', 'fill2', 'fill3'], seq: 1, comp: 'chug', counter: true, theme: 'full', double: -12,
      swell: { at: 14, bars: 6, every: 24 }, fx: { size: 5, delay: '3/16', fb: 0.55, crunch: 0.35 }, trim: -0.3 },
    runout: { pad: 0.7, lead: 'theme2', bright: 0.3, bass: ['deep'], drums: ['hall'], seq: 0.4, theme: 'fragment', fx: { size: 8, delay: '3/16', fb: 0.6, crunch: 0.1 }, trim: -9 },
  },
  // surprise: at the peak the kick goes and the figure carries it; it comes back three sixteenths late, stays wrong
  // for eight bars, then snaps back
  surprise: { kind: 'latekick', at: 2, gone: 2, late: 8, steps: 3 },
  a: { midi: 45, voice: 'fm', patch: 'turbine', every: 1, step: 0, len: 6, vel: 0.46, again: [8] },   // the turbine pump
  layers: {
    summit: { kind: 'swell', voice: 'strings', vel: 0.5, notes: ['C#5', 'C#5', 'E5'] },
    waterfall: { kind: 'cascade', voice: 'fm', patch: 'metalPluck', vel: 0.32 },
  },
};
