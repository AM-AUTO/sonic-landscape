/**
 * Glen Coe, over two of the desk's patches as they stand there. It opens on "The washtub", which tears near the lochan of blood and the
 * Buachaille; the first place woken pulls those cables out and plugs in "Broken clock". Two speeds at once from then on: drums far too fast
 * and a lament far too slow. The barn owl screams at the joins. At the peak the drums stop and the lament does not.
 */
const Dm = [53, 57, 62, 69], A = [57, 61, 64, 69], Bb = [50, 58, 62, 69], Gm = [55, 58, 62, 69], Fs = [54, 57, 61, 64], D = [54, 57, 62, 64], E = [52, 59, 64, 66];
const ch = (bass, pad) => ({ bass, pad });
export default {
  id: 'coe', bpm: 160, plainStart: true, warp: 0.5, gain: { bed: 1.05, str: 0.27, kit: 0.36, tune: 0.24, bass: 0.42 }, heights: [0, 900], near: ['lochan-fola', 'buachaille-crag'],
  beds: { bare: 'washtub', k1: 'limp', k2: 'limp', k3: 'limp' },
  owl: { file: 'owl-barn.wav', hz: 440, steady: [[0.2, 1.1]], cries: { call: [0, 1.48], long: [1.53, 2.71], fall: [2.76, 3.82], chatter: [0.2, 1.3] } },
  keys: { crag: 'a', stone: 'b', trig: 'c' }, odd: ['stop', 'run', 'void', 'back', 'fall', 'bits'],
  oddEvery: [9, 16],
  chords: { plain: [ch(33, A), ch(34, Bb)], under: [ch(26, D), ch(33, A), ch(30, Fs), ch(28, E)], dark: [ch(33, A), ch(34, Bb), ch(31, Gm), ch(33, A)], lament: [ch(26, D), ch(26, D), ch(30, Fs), ch(30, Fs), ch(31, Gm), ch(31, Gm), ch(33, A), ch(33, A)] },
  tune: [[0, 69, 14], [16, 66, 12], [28, 64, 6]], answer: [[4, 74, 12], [20, 73, 14]], bass: ['x.......x.......', 'x...........o...', 'x.......x...x...', 'x...............'], rope: [0, 0, 1, 0, 0, 0, 7, 0, 0, 1, 0, 0, 10, 0, 0, 1], iron: 'X..x....x..',
  kits: { pulse: ['K...............', '........S.......', '................'], chase: ['K..k....K..k....', '....S..s.s..S..s', 'h.hhh.hhh.hhh.hh'], rout: ['K.k..K..k.K..K.k', 'ss..S.ss.sS.ssSs', 'hhhhhhhhhhhhhhhh'] },
  scenes: {
    rain: { bars: 12, bed: 1, storm: 0.15 },
    mourn: { lv: 0.7, bars: 8, bed: 0.8, str: 0.8, chords: 'dark', storm: 0.1 },
    chase: { bars: 8, bed: 0.9, kit: 0.8, beat: 'chase', bass: 0.8, str: 0.6, chords: 'under' },
    stand: { lv: 0.6, bars: 8, bed: 0.5, str: 1, tune: 0.6, hush: 0.7, chords: 'lament', storm: 0 },
    rout: { lv: 1.15, bars: 8, bed: 0.9, maul: 0.5, kit: 1, beat: 'rout', bass: 1, iron: 0.5, grit: 0.7, str: 0.4, chords: 'dark', storm: 1 },
    both: { bars: 8, bed: 0.7, kit: 0.9, beat: 'chase', bass: 0.9, str: 1, tune: 0.8, chords: 'lament' },
    rise: { bed: 0.9, maul: 0.5, str: 0.8, beast: 0.5, chords: 'dark' },
    peakRout: { bars: 8, bed: 0.9, maul: 0.6, kit: 1, beat: 'rout', bass: 1, str: 1, tune: 0.7, iron: 0.6, chords: 'lament', storm: 1 },
    peakLament: { lv: 0.7, bars: 8, bed: 0.25, str: 1.3, tune: 1, bass: 0.5, hush: 0.8, chords: 'lament', storm: 0 },
    after: { bed: 0.7, str: 0.3, hush: 1, chords: 'lament' },
  },
  stages: { bare: ['rain', 'mourn'], k1: ['chase', 'stand'], k2: ['chase', 'rout', 'stand', 'both'], k3: ['both', 'rout', 'stand', 'rout'], rise: ['rise'], peak: ['peakRout', 'peakLament'], record: ['peakRout', 'peakLament'], after: ['after'] },
};
