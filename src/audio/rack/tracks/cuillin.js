/**
 * The Cuillin, over "The washtub" as it stands on the desk. That patch tears as it nears a whirlpool; here there are three, and they are
 * magnets: the gabbro of the Pinnacle, Sgurr Alasdair and Blaven. Near one the drone folds, the crusher opens and the whole mix bends.
 * F lydian over the patch's A and E. Half-time and very heavy; the drums are few and enormous.
 */
const F = [53, 60, 64, 69], G = [55, 59, 64, 69], A = [57, 59, 64, 67], Em = [52, 59, 67, 71], Bb = [50, 58, 65, 69], Dm = [53, 57, 62, 64];
const ch = (bass, pad) => ({ bass, pad });
export default {
  id: 'cuillin', bpm: 120, plainStart: true, warp: 0.8, gain: { bed: 0.8, kit: 0.5, beast: 1.9, tune: 0.2 }, heights: [0, 650], near: ['crag-pinnacle', 'summit-alasdair', 'summit-bla-bheinn'],
  owl: { file: 'owl-eastern-screech.wav', hz: 845, steady: [[0.15, 1.05]], cries: { call: [0, 1.3], long: [1.35, 2.75], fall: [2.8, 4.05], chatter: [0.2, 1.3] } },
  keys: { crag: 'a', cairn: 'b', lochan: 'c', stone: 'd' }, odd: ['fall', 'stop', 'drag', 'swarm', 'bits'],
  oddEvery: [13, 22],
  chords: { plain: [ch(33, A), ch(33, A), ch(29, F), ch(29, F)], under: [ch(29, F), ch(31, G), ch(33, A), ch(28, Em)], dark: [ch(33, A), ch(34, Bb)], high: [ch(29, F), ch(31, G), ch(28, Em), ch(33, A), ch(29, F), ch(26, Dm), ch(31, G), ch(34, Bb)] },
  tune: [[0, 76, 10], [12, 71, 3], [16, 72, 12]], answer: [[6, 64, 8], [18, 67, 12]], bass: ['x...............', 'x.......o.......', 'x...............', 'x.....x.........'], rope: [0, 0, 0, 12, 0, 0, 7, 0, 0, 0, 1, 0, 0, 12, 0, 6], iron: 'X..........x.....',
  kits: { pulse: ['K...............', '........S.......', '................'], weight: ['K.........k.....', '........S......s', '....h.......h...'], fall: ['K.....K...K.k...', '........S...s.s.', '..h...h...h...hh'] },
  scenes: {
    field: { bars: 8, bed: 1, storm: 0.1 },
    lean: { bars: 8, bed: 1, beast: 0.5, str: 0.25, storm: 0.5 },
    ledge: { bars: 8, bed: 0.8, str: 0.5, tune: 0.5, bass: 0.5, chords: 'under', storm: 0.2 },
    weight: { bars: 8, bed: 0.9, bass: 1, kit: 0.9, beat: 'weight', str: 0.3, chords: 'plain' },
    gap: { lv: 0.55, bars: 4, bed: 0.4, choir: 0.9, hush: 1, chords: 'dark', storm: 0 },
    drag: { bars: 8, bed: 0.8, maul: 0.7, iron: 0.8, bass: 0.8, kit: 0.8, beat: 'pulse', beast: 0.8, chords: 'dark' },
    glare: { bars: 8, bed: 0.8, str: 0.8, tune: 0.8, bass: 0.9, kit: 0.9, beat: 'weight', choir: 0.4, chords: 'high' },
    rise: { bed: 1, maul: 0.6, beast: 0.8, str: 0.6, chords: 'dark' },
    peak: { bars: 8, bed: 0.9, maul: 0.5, str: 1, tune: 0.9, bass: 1, kit: 1, beat: 'fall', choir: 0.6, chords: 'high' },
    peakTorn: { bars: 6, lv: 1.1, bed: 1, maul: 1, iron: 1, beast: 1, kit: 1, beat: 'pulse', bass: 1, chords: 'dark' },
    after: { bed: 1, hush: 0.6 },
  },
  stages: { bare: ['field', 'lean'], k1: ['ledge', 'weight'], k2: ['weight', 'gap', 'drag'], k3: ['ledge', 'glare', 'drag', 'gap'], k4: ['glare', 'drag', 'gap', 'glare'], rise: ['rise'], peak: ['peak', 'peakTorn'], record: ['peak', 'peakTorn', 'peak'], after: ['after'] },
};
