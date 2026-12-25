/** The Cuillin (side 4) — 120 bpm, F lydian and borrowed. A is the MAJOR THIRD of the home chord and then everything
 *  else in turn. Metallic Mega Drive FM funk: a falling-thirds cell answered by a two-note knock.
 *  Shape: the full groove from the first bar; it strips, sticks and snaps. */
import { chord as c } from './chord.js';

export default {
  id: 'cuillin', bpm: 120, swing: 0.56, lazy: 0.003, human: 0.002,
  tonic: 'F', scale: [5, 7, 9, 10, 0, 2, 4],
  kit: 'gabbro', signature: 'funk1',
  chords: {
    main: [
      c('Fmaj9', 2, 'F2 C3 E3 G3 A3', 'F1', 'A3 C4 E4 G4'),
      c('Dbmaj7#5', 1, 'Db3 F3 A3 C4 F4', 'Db2', 'F3 A3 C4 F4', { scale: [1, 3, 5, 7, 9, 10, 0] }),
      c('C6/9', 1, 'C3 E3 A3 D4 G4', 'C2', 'A3 D4 E4 G4'),
      c('Bbmaj9', 2, 'Bb2 F3 A3 C4 D4', 'Bb1', 'A3 C4 D4 F4'),
      c('A7#5', 1, 'A2 G3 C#4 F4', 'A1', 'G3 C#4 F4', { scale: [9, 11, 1, 2, 4, 5, 7] }),
      c('Eb9#11', 1, 'Eb3 G3 Db4 F4 A4', 'Eb2', 'G3 Db4 F4 A4', { scale: [3, 5, 7, 9, 10, 0, 1] }),
    ],
  },
  // its own way of winding up: the gesture, its length in bars (seconds at the gate), and what it lands on
  noise: { kind: 'crush', bars: 2, open: 4, land: 'blow' },
  parts: {
    pad: { voice: 'fm', patch: 'brass', vel: 0.2 },
    pad2: { voice: 'strings', vel: 0.3 },
    bass: { voice: 'fm', patch: 'slapBass', vel: 0.82 },
    theme: { voice: 'fm', patch: 'metalPluck', vel: 0.7 },
    theme2: { voice: 'fm', patch: 'chipLead', vel: 0.46 },
    theme3: { voice: 'fm', patch: 'brass', vel: 0.55 },
    comp: { voice: 'fm', patch: 'brass', vel: 0.42 },
    counter: { voice: 'psg', vel: 0.22 },
    arp: { voice: 'fm', patch: 'clank', vel: 0.26 },
  },
  theme: {
    call: [
      'A4 . ~ A4 . C5 . ~ E5 . . . . . D5 .',
      'C5 . A4 . ~ . G4 . . . . . ~ . E4 G4',
      'A4 . . . . . F4 . C#5 . . . . . C5 .',
      '~ . . . D5 . ~ D5 . E5 . . D5 . G4 .',
    ],
    answer: [
      'A4 . ~ A4 . C5 . ~ D5 . . . . . C5 .',
      'A4 . F4 . ~ . D4 . . . . . ~ . F4 G4',
      'A4 . . . . . F4 . C#5 . . . . . B4 .',
      '~ . . . A4 . ~ A4 . C#5 . . A4 . F4 .',
    ],
  },
  seq: { notes: 'A4 E4 G4 C5 E4' },
  counter: [
    '~ . . . . . . . . . E4 . G4 . . .',
    '~ . . . . . . . D4 . . . . . . .',
    '~ . . . . . . . . . A3 . D4 . . .',
    '~ . . . E4 . . . . . . . A3 . . .',
  ],
  bass: {
    clip: ['1 . . . ~ ~ ~ 8 ~ . 1 . ~ . . .', '1 . ~ . ~ ~ 5 . ~ . . . 8 ~ . .'],
    funk3: ['1! . 8 ~ 1 ~ ~ 8! ~ 1 1 . ~ 8/ ~ 1!', '1! . 8 ~ 1 ~ ~ 8! ~ 1 1 . ~ 5 8 1!'],
    funk2: ['1 ~ ~ 1 8 ~ 1 ~ 8 8 ~ 5 ~ 1 1 8', '1 . ~ 1 ~ 8 5 ~ 1 ~ 8/ . 5 1 8 ~'],
  },
  comp: {
    stab1: { kind: 'stab', bars: ['~ . S . ~ s . . ~ . s . S ~ . .', 'S ~ . . S ~ . . ~ . . S ~ . s ~'] },
    stab2: { kind: 'stab', bars: ['~ . S ~ . . S ~ . s ~ . S ~ . .', '~ . s . S ~ ~ . . . S ~ s ~ S ~'] },
  },
  drums: {
    walk: { kick: 'x..x....x.x.....', snare: '....X..-.-..X..-', hat: 'x.o.x.o.x.o.x.o.' },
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
    // everything that makes the groove, at once, with the hook on top
    // it starts with half the hats and grows: at 32 s the struck-metal figure walks in (five against four)
    wander: { pad: 0.6, bright: 0.45, bass: ['funk3'], drums: ['walk', 'clip2'], fills: ['fill1'], comp: 'stab1', theme: 'full',
      rise: { at: 16, set: { drums: ['funk1', 'clip2'], counter: true, seq: 0.8, bright: 0.65, pad: 0.75 } },
      brk: { at: 24, bars: 4, every: 32, keep: ['bass'], after: { seq: 0.6, drums: ['funk1', 'funk2'], trim: -6.5 } }, fx: { size: 2.4, delay: '3/16', fb: 0.35, crunch: 0.35 }, trim: -9 },
    // the band drops to a clipped tick and a square chip lead: small, dry, close
    key1: { lead: 'theme2', pad: 0, bright: 0.45, bass: ['clip'], drums: ['clip2'], fills: ['fill1'], theme: 'full',
      brk: { at: 8, bars: 4, every: 16, keep: ['theme'], after: { drums: ['funk1'], bass: ['funk3'] } }, fx: { size: 1.4, delay: '3/16', fb: 0.3, crunch: 0.45 }, trim: -8 },
    // brass takes the tune over the open hats
    key2: { lead: 'theme3', pad: 0.75, pad2: 0.7, bright: 0.65, bass: ['funk3', 'funk2'], drums: ['funk1', 'funk2'], fills: ['fill1', 'fill2'], comp: 'stab1', theme: 'full',
      fx: { size: 2.2, delay: '3/16', fb: 0.35, crunch: 0.4 }, trim: -5.5 },
    // bass and grains only, then the hook back with a second voice an octave under it
    key3: { pad: 0.8, pad2: 0.8, bright: 0.7, bass: ['funk2'], drums: ['funk2', 'funk1'], fills: ['fill2', 'fill3'], comp: 'stab2', theme: 'full', double: -12,
      brk: { at: 0, bars: 4, every: 24, keep: ['bass'], after: {} }, fx: { size: 2.2, delay: '3/16', fb: 0.38, crunch: 0.42 }, trim: -3.5 },
    key4: { lead: 'theme2', pad: 0.85, pad2: 0.8, bright: 0.8, bass: ['funk3', 'funk2'], drums: ['shine', 'funk2'], fills: ['fill2', 'fill3'], comp: 'stab2', theme: 'full', fx: { size: 2.2, delay: '3/16', fb: 0.38, crunch: 0.42 }, trim: -2.5 },
    peak: { pad: 1, pad2: 1, bright: 1, bass: ['funk3', 'funk2'], drums: ['shine', 'shine2'], fills: ['fill1', 'fill2', 'fill3'], comp: 'stab2', theme: 'full', double: -12,
      swell: { at: 8, bars: 6, every: 16 }, fx: { size: 2.6, delay: '3/16', fb: 0.42, crunch: 0.5 }, trim: -0.3 },
    runout: { pad: 0.7, pad2: 0.6, lead: 'theme2', bright: 0.4, bass: ['clip'], drums: ['clip2'], theme: 'fragment', fx: { size: 5, delay: '3/16', fb: 0.5, crunch: 0.2 }, trim: -8 },
  },
  // surprise: the cartridge sticks: the Db bar goes round seven times, worse each time, then carries on
  surprise: { kind: 'stick', on: 'Dbmaj7#5', times: 7 },
  a: { midi: 69, voice: 'fm', patch: 'bell', every: 1, step: 14, len: 7, vel: 0.46, only: 'runout' },   // silent until the way out
  layers: {
    crag: { kind: 'edit' },
    cairn: { kind: 'kit', drums: ['clip2', 'funk1'] },
    lochan: { kind: 'echo', voice: 'fm', patch: 'metalPluck', vel: 0.28, bars: ['~ . . . . . . . . . . . 4 . . .', '~ . . . . . 2 . . . . . 3 . . .'] },
    stone: { kind: 'gong', vel: 0.5, every: 4 },
  },
};
