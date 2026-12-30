/**
 * Ben Nevis, the last side, over all five of the desk's patches as they stand there, one to a place: "Contour lines", then "The washtub",
 * "Peat acid", "Broken clock" and "White-out" as the four places wake. So the way up goes back through the record. When it is over the
 * last cables pulled are put back as they were at the very start: "skirt", Corryvreckan's bed, alone.
 */
const A = [57, 59, 64, 69], G = [55, 59, 62, 69], D = [50, 57, 62, 64], E = [52, 59, 64, 69], Fs = [54, 57, 61, 64], F = [53, 57, 60, 64];
const ch = (bass, pad) => ({ bass, pad });
export default {
  id: 'nevis', bpm: 80, plainStart: true, warp: 0.4, gain: { bed: 0.76, choir: 0.6, str: 0.2, kit: 0.42 }, heights: [0, 1050], near: ['carn-dearg-crag', 'polldubh-hut'],
  beds: { bare: 'contours', k1: 'washtub', k2: 'peat', k3: 'limp', k4: 'fret', peak: 'limp', record: 'contours', after: 'skirt' },
  owl: { file: 'owl-great-horned.wav', hz: 330, steady: [[4.95, 5.4]], cries: { call: [0, 3.4], long: [3.45, 6.9], fall: [4.9, 6.9], chatter: [0, 1.6] } },
  keys: { waterfall: 'a', bothy: 'b', crag: 'c', summit: 'd' }, odd: ['stop', 'back', 'drag', 'void', 'fall', 'bits', 'run', 'swarm'],
  oddEvery: [11, 20],
  chords: { plain: [ch(33, A), ch(33, A), ch(31, G), ch(26, D)], under: [ch(33, A), ch(28, E), ch(26, D), ch(31, G)], dark: [ch(33, A), ch(29, F)], home: [ch(26, D), ch(28, E), ch(33, A), ch(33, A), ch(26, D), ch(31, G), ch(30, Fs), ch(28, E)] },
  tune: [[0, 74, 1], [2, 76, 1], [4, 74, 1], [6, 71, 6], [16, 76, 5], [22, 71, 2], [24, 69, 8]], answer: [[3, 64, 6], [18, 62, 2], [22, 57, 10]], bass: ['x.....x.........', 'x.........o.....', 'x.....x...x.....', 'x..x............'], rope: [0, 12, 7, 0, 5, 0, 14, 7, 0, 12, 0, 7, 5, 7, 0, 12], iron: 'X....x..X...o....x.o.',
  kits: { pulse: ['K.........k.....', '................', '....h.......h...'], walk: ['K.....k...K.....', '....S..s....S..s', 'h.hh.hh.h.h..hhh'], climb: ['K..k......K..k..', '....S.s..s..S.ss', 'hhhhhhhhhhhhhhhh'] },
  scenes: {
    lines: { lv: 1.2, bars: 6, bed: 1, storm: 0.05 },
    low: { lv: 0.85, bars: 4, bed: 0.9, choir: 0.5, str: 0.3, storm: 0.1 },
    tub: { bars: 4, bed: 1, bass: 0.6, choir: 0.4, beast: 0.4, chords: 'plain', storm: 0.4 },
    tubDeep: { lv: 0.6, bars: 3, bed: 0.7, choir: 0.9, hush: 1, chords: 'dark', storm: 0 },
    peat: { bars: 6, bed: 1, bass: 0.9, kit: 0.7, beat: 'walk', chords: 'plain' },
    peatTune: { bars: 4, bed: 0.8, bass: 0.9, kit: 0.6, beat: 'pulse', tune: 0.7, str: 0.4, chords: 'under' },
    clock: { bars: 6, bed: 1, bass: 0.9, str: 0.6, tune: 0.5, chords: 'under', storm: 0.6 },
    clockHard: { bars: 4, bed: 1, maul: 0.5, bass: 1, kit: 0.9, beat: 'climb', iron: 0.5, chords: 'dark' },
    snow: { bars: 4, bed: 1, choir: 0.9, str: 0.7, chords: 'home', storm: 0.1 },
    snowBlow: { bars: 2, bed: 1, maul: 0.7, beast: 0.8, kit: 0.7, beat: 'pulse', chords: 'dark', storm: 0.9 },
    rise: { bed: 0.9, choir: 0.9, str: 0.8, chords: 'home', storm: 0.5 },
    peak: { bars: 6, bed: 0.85, choir: 1, str: 1, tune: 1, bass: 1, kit: 1, beat: 'climb', chords: 'home', storm: 0.9 },
    peakTop: { lv: 0.4, bars: 2, bed: 0.2, choir: 1, hush: 1, chords: 'home', storm: 0 },
    after: { bed: 1, hush: 0.4 },
  },
  stages: { bare: ['lines', 'low'], k1: ['tub', 'tubDeep'], k2: ['peat', 'peatTune'], k3: ['clock', 'clockHard'], k4: ['snow', 'snowBlow'], rise: ['rise'], peak: ['peak', 'peakTop', 'peak'], record: ['peak', 'peakTop', 'peak'], after: ['after'] },
};
