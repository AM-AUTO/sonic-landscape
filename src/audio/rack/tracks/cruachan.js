/**
 * Ben Cruachan, over "Broken clock" as it stands on the desk. The hollow mountain: the patch's two registers are the drums, its clock is
 * the clock, so the faster the stone goes the faster the whole of it runs. F sharp minor, out of the patch's own chords. The tune is the
 * screech owl's: one note, struck again sooner and sooner, and a fall. Its loudest thing is a door shutting.
 */
const Fs = [54, 61, 64, 69], A = [57, 61, 64, 66], D = [54, 57, 61, 66], E = [52, 59, 64, 66], G = [55, 59, 62, 66], B = [54, 57, 59, 66];
const ch = (bass, pad) => ({ bass, pad });
export default {
  id: 'cruachan', bpm: 120, plainStart: true, gain: { bed: 0.74, kit: 0.34, iron: 0.24, tune: 0.2 }, heights: [0, 700],
  owl: { file: 'owl-western-screech.wav', hz: 868, steady: [[4.85, 6.7]], cries: { call: [0, 2.58], long: [4.68, 6.88], fall: [2.63, 4.63], chatter: [5.6, 6.88] } },
  keys: { summit: 'top', waterfall: 'water' }, odd: ['run', 'stop', 'bits', 'void', 'back'],
  oddEvery: [12, 20],
  chords: { plain: [ch(30, Fs), ch(30, Fs), ch(33, A), ch(28, E)], under: [ch(30, Fs), ch(26, D), ch(33, A), ch(28, E), ch(30, Fs), ch(26, D), ch(35, B), ch(31, G)], dark: [ch(30, Fs), ch(31, G)] },
  tune: [[0, 73, 1], [4, 73, 1], [7, 73, 1], [9, 73, 1], [10, 73, 1], [11, 73, 1], [12, 69, 7], [20, 66, 9]], answer: [[2, 61, 2], [10, 64, 6], [22, 59, 8]],
  bass: ['x.......o.......', 'x.....x.........', 'x...........o.x.', 'x..x............'], rope: [0, 0, 7, 0, 0, 10, 0, 0, 3, 0, 0, 7, 0, 0, 12, 0], iron: 'X......x.o...x.',
  kits: { pulse: ['K...............', '................', '..h...h...h...h.'], slab: ['K.........K.....', '........S.......', '..h...h...h...hh'], teeth: ['K..k..K...k.K...', '....S..s.s..S.ss', 'hhhhhhhhhhhhhhhh'] },
  scenes: {
    clock: { bars: 8, bed: 1, storm: 0.1 },
    dynamo: { bars: 4, bed: 1, str: 0.35, storm: 0.5 },
    shaft: { lv: 0.6, bars: 4, bed: 0.5, choir: 0.7, hush: 1, chords: 'dark', storm: 0 },
    turn: { bars: 8, bed: 1, str: 0.5, bass: 0.7, chords: 'under' },
    press: { bars: 4, bed: 1, bass: 0.8, kit: 0.6, beat: 'slab', iron: 0.5, str: 0.3, chords: 'plain' },
    pulse: { bars: 8, bed: 0.95, str: 0.6, tune: 0.6, bass: 0.8, kit: 0.45, beat: 'slab', chords: 'under' },
    grind: { lv: 1.12, bars: 4, bed: 0.9, maul: 0.5, bass: 1, kit: 0.9, beat: 'teeth', iron: 0.8, chords: 'dark' },
    hall: { lv: 0.55, bars: 4, bed: 0.35, choir: 0.9, tune: 0.35, hush: 1, chords: 'dark', storm: 0 },
    rise: { bed: 0.9, str: 0.7, bass: 0.6, iron: 0.6, chords: 'dark' },
    peak: { bars: 4, bed: 0.9, str: 0.9, tune: 0.8, bass: 1, kit: 1, beat: 'teeth', iron: 0.6, maul: 0.3, chords: 'under' },
    shut: { lv: 0.4, bars: 1, bed: 0.15, hush: 1, chords: 'dark', storm: 0 },
    peakTeeth: { bars: 3, bed: 0.9, maul: 0.7, bass: 1, kit: 1, beat: 'teeth', iron: 1, beast: 0.6, chords: 'dark' },
    after: { bed: 0.9, hush: 0.5 },
  },
  stages: { bare: ['clock', 'dynamo', 'clock', 'shaft'], k1: ['turn', 'press', 'hall', 'press'], k2: ['pulse', 'grind', 'shaft', 'pulse', 'grind', 'hall'], rise: ['rise'], peak: ['peak', 'shut', 'peakTeeth', 'shut'], record: ['peak', 'shut', 'peakTeeth', 'peak'], after: ['after'] },
};
