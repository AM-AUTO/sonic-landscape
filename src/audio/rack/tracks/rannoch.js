/**
 * Rannoch Moor, over "Peat acid" as it stands on the desk. The squelching line leads from the first second, its filter is the gradient and
 * its clock hurries with the stone. The track under it is dub: a bass with a lot of nothing round it, and an echo that keeps what falls in.
 * The short-eared owl has no note, only a bark, so it is a drum. The peak takes the line away and leaves the bog.
 */
const Em = [52, 59, 62, 67], Am = [57, 60, 64, 67], D = [50, 57, 62, 66], C = [48, 55, 59, 64], Bm = [47, 54, 62, 66], F = [53, 57, 60, 64];
const ch = (bass, pad) => ({ bass, pad });
export default {
  id: 'rannoch', bpm: 90, plainStart: true, gain: { bed: 0.78, bass: 0.55, kit: 0.4, str: 0.15, tape: 0.8 }, heights: [290, 560],
  owl: { file: 'owl-short-eared.wav', hz: 440, steady: [[0.5, 0.75]], cries: { call: [0, 0.4], long: [0.45, 0.87], fall: [0.92, 1.26], chatter: [0, 1.61] } },
  keys: { lochan: 'a', stone: 'b', cairn: 'c' }, odd: ['drag', 'bits', 'void', 'run', 'stop'],
  oddEvery: [12, 22],
  chords: { plain: [ch(33, Am), ch(33, Am), ch(28, Em), ch(28, Em)], under: [ch(28, Em), ch(24, C), ch(33, Am), ch(26, D)], dark: [ch(28, Em), ch(29, F)] },
  tune: [[6, 71, 2], [14, 67, 8], [28, 64, 3]], answer: [[3, 59, 3], [19, 62, 10]], bass: ['x.....x.........', '..........o.....', 'x.....x...x.....', '................'], rope: [0, 0, 12, 0, 0, 7, 0, 0, 0, 10, 0, 0, 12, 0, 0, 3], iron: 'X.....o.....x....o.',
  kits: { pulse: ['K.........K.....', '................', '....h.......h...'], dub: ['K.........k.....', '........S.......', '..h...h...h...h.'], wade: ['K..k......K.k...', '........S....s..', 'h.h.h.hhh.h.h.hh'] },
  scenes: {
    acid: { bars: 8, bed: 1, storm: 0.25 },
    acidDeep: { bars: 4, bed: 1, bass: 0.6, storm: 0.55 },
    fog: { lv: 0.55, bars: 4, bed: 0.35, str: 0.8, hush: 1, chords: 'dark', storm: 0 },
    dub: { bars: 8, bed: 0.85, bass: 1, kit: 0.7, beat: 'dub', chords: 'plain' },
    echo: { lv: 0.75, bars: 4, bed: 0.4, bass: 1, kit: 0.6, beat: 'dub', tune: 0.7, pluck: 0.5, chords: 'under', storm: 0.2 },
    wade: { bars: 8, bed: 0.95, bass: 1, kit: 0.9, beat: 'wade', str: 0.5, tune: 0.5, chords: 'under' },
    sour: { bars: 4, bed: 1, maul: 0.6, kit: 0.9, beat: 'wade', bass: 0.8, iron: 0.4, chords: 'dark' },
    rise: { bed: 1, maul: 0.3, bass: 0.5, str: 0.5, chords: 'dark', storm: 0.6 },
    peak: { bars: 8, bed: 1, maul: 0.4, bass: 1, kit: 1, beat: 'wade', str: 0.8, tune: 0.8, iron: 0.4, chords: 'under' },
    peakBog: { lv: 0.7, bars: 4, bed: 0.1, bass: 1, str: 1, kit: 0.5, beat: 'pulse', beast: 0.8, hush: 0.8, chords: 'dark', storm: 0.1 },
    after: { bed: 0.9, hush: 0.6 },
  },
  stages: { bare: ['acid', 'acidDeep', 'fog'], k1: ['dub', 'echo'], k2: ['dub', 'wade', 'echo', 'fog'], k3: ['wade', 'sour', 'echo', 'wade', 'fog'], rise: ['rise'], peak: ['peak', 'peakBog'], record: ['peak', 'peakBog', 'peak'], after: ['after'] },
};
