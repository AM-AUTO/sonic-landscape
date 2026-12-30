/**
 * Glen Lyon, over "Contour lines" as it stands on the desk. The slow one: sixty to the minute and no drums at all. Every line the stone
 * crosses still plays the patch; the track is what gathers round those notes. The long-eared owl's one pure hoot is the choir. The peak
 * gets wider and never harder, and in the middle of it nearly everything stops.
 */
const A = [57, 62, 64, 71], G = [55, 59, 62, 69], C = [55, 60, 64, 71], F = [53, 60, 64, 69], D = [50, 57, 64, 69], E = [52, 59, 62, 69];
const ch = (bass, pad) => ({ bass, pad });
export default {
  id: 'lyon', bpm: 60, plainStart: true, gain: { bed: 1.5, choir: 0.5, str: 0.18, tune: 0.22, pluck: 0.2 }, heights: [180, 900],
  owl: { file: 'owl-long-eared.wav', hz: 389, steady: [[0.12, 0.5], [0.87, 1.25]], cries: { call: [0, 0.7], long: [0.75, 1.45], fall: [1.5, 2.25], chatter: [0, 1.45] } },
  keys: { waterfall: 'a', stone: 'b', bothy: 'c' }, odd: ['drag', 'void', 'back', 'swarm', 'fall'],
  oddEvery: [18, 32],
  chords: { plain: [ch(33, A)], under: [ch(33, A), ch(31, G), ch(26, D), ch(28, E)], wide: [ch(29, F), ch(31, G), ch(33, A), ch(24, C), ch(26, D), ch(28, E)], dark: [ch(33, A), ch(34, [58, 62, 65, 69])] },
  tune: [[0, 69, 8], [10, 71, 5], [16, 64, 14]], answer: [[4, 62, 6], [14, 67, 4], [20, 59, 12]], bass: ['x...............', '................', 'x...............', '........o.......'], rope: [0, 7, 12, 14, 7, 0, 12, 7, 0, 7, 12, 14, 19, 12, 7, 0],
  kits: { pulse: ['................', '................', '................'] },
  scenes: {
    lines: { lv: 0.75, bars: 6, bed: 1, storm: 0 },
    breath: { lv: 0.8, bars: 3, bed: 0.95, choir: 0.4, storm: 0 },
    drip: { bars: 4, bed: 0.9, choir: 0.5, pluck: 0.8, tune: 0.35, hush: 0.6, chords: 'under' },
    moss: { bars: 4, bed: 0.9, choir: 0.7, str: 0.4, tune: 0.6, chords: 'under' },
    seam: { bars: 4, bed: 0.8, choir: 0.6, str: 0.7, bass: 0.7, tune: 0.7, chords: 'wide', storm: 0.3 },
    press: { bars: 2, bed: 1, maul: 0.5, beast: 0.5, choir: 0.5, grit: 0.7, chords: 'dark', storm: 0.7 },
    deep: { lv: 0.6, bars: 3, bed: 0.4, choir: 0.9, hush: 1, chords: 'dark', storm: 0 },
    rise: { bed: 0.8, choir: 0.9, str: 0.6, chords: 'wide', storm: 0.4 },
    peak: { bars: 6, bed: 0.75, choir: 1, str: 1, tune: 0.9, bass: 0.9, pluck: 0.6, chords: 'wide', storm: 0.6 },
    alone: { bars: 2, lv: 0.55, bed: 0.3, tune: 0.5, hush: 1, chords: 'plain', storm: 0 },
    after: { bed: 1, hush: 0.6 },
  },
  stages: { bare: ['lines', 'breath'], k1: ['drip', 'lines', 'moss'], k2: ['moss', 'press', 'deep', 'seam'], k3: ['seam', 'press', 'moss', 'deep'], rise: ['rise'], peak: ['peak', 'alone', 'peak'], record: ['peak', 'alone', 'peak'], after: ['after'] },
};
