/**
 * The Cairngorm plateau, over "White-out" as it stands on the desk: wind made to ring at a pitch set by height, frozen whenever the stone
 * is off the ground. Nothing keeps time here but single blows a long way apart. The snowy owl is the choir. The peak is a silence with a
 * slam at the end of it.
 */
const A = [57, 64, 69, 73], G = [55, 62, 66, 71], D = [54, 57, 62, 69], Em = [52, 59, 66, 71], Bm = [54, 59, 62, 69], Bb = [53, 58, 62, 69];
const ch = (bass, pad) => ({ bass, pad });
export default {
  id: 'cairngorm', bpm: 60, plainStart: true, gain: { bed: 1.15, choir: 0.4, str: 0.15, kit: 0.65, tune: 0.2 }, heights: [320, 1200],
  owl: { file: 'owl-snowy.wav', hz: 470, steady: [[1.03, 1.28]], cries: { call: [0, 0.45], long: [0.5, 0.9], fall: [0.95, 1.38], chatter: [0, 1.86] } },
  keys: { summit: 'a', cairn: 'b', lochan: 'c' }, odd: ['void', 'stop', 'back', 'fall'],
  oddEvery: [16, 28],
  chords: { plain: [ch(33, A), ch(33, A), ch(31, G)], under: [ch(26, D), ch(33, A), ch(28, Em), ch(31, G)], dark: [ch(33, A), ch(34, Bb)], high: [ch(26, D), ch(28, Em), ch(35, Bm), ch(31, G), ch(33, A)] },
  tune: [[0, 81, 6], [16, 78, 14]], answer: [[8, 73, 16]], bass: ['x...............', '................', '................', '................'], rope: [0, 7, 12, 7, 0, 7, 12, 7, 0, 7, 12, 7, 0, 7, 12, 7], iron: 'X..............................',
  kits: { pulse: ['K...............', '................', '................'], steps: ['K.......k.......', '............s...', '................'] },
  scenes: {
    white: { bars: 5, bed: 1, storm: 0.05 },
    far: { lv: 0.65, bars: 2, bed: 0.8, choir: 0.5, hush: 1, storm: 0 },
    ledge: { bars: 4, bed: 1, str: 0.5, tune: 0.4, chords: 'under', storm: 0.15 },
    blows: { bars: 3, bed: 1, kit: 0.9, beat: 'pulse', beast: 0.6, bass: 0.9, chords: 'dark', storm: 0.7 },
    drift: { bars: 4, bed: 0.8, choir: 0.9, str: 0.7, tune: 0.6, bass: 0.6, chords: 'high', storm: 0.2 },
    blizzard: { bars: 3, bed: 1, maul: 0.8, iron: 0.8, beast: 0.7, grit: 1, choir: 0.4, chords: 'dark', storm: 1 },
    rise: { bed: 1, maul: 0.4, str: 0.8, choir: 0.6, chords: 'dark', storm: 0.6 },
    peakHush: { bars: 1, lv: 0.35, bed: 0.12, hush: 1, chords: 'plain', storm: 0 },
    peak: { bars: 5, lv: 1.2, bed: 1, maul: 0.6, str: 1, choir: 1, bass: 1, kit: 1, beat: 'steps', tune: 0.8, chords: 'high', storm: 1 },
    after: { bed: 1, hush: 1 },
  },
  stages: { bare: ['white', 'far'], k1: ['ledge', 'blows', 'far'], k2: ['drift', 'blizzard', 'far', 'blows'], k3: ['drift', 'blizzard', 'far'], rise: ['rise'], peak: ['peakHush', 'peak'], record: ['peak', 'peakHush', 'peak'], after: ['after'] },
};
