/**
 * Corryvreckan, 80 bpm, over a bed patched by hand on the desk (beds/corryvreckan.js): an A drone, a sub, and an owl in
 * the grains. The owl gives the track its material. Its long note is an E, the fifth of the drone; it falls to B and G.
 * Those three notes over A are the harmony, its call ("who cooks for you, who cooks for you all") is the rhythm of the
 * tune, and the choir is that long E transposed on to every chord.
 */
const A = [57, 64, 67, 71], F = [53, 60, 64, 69], D = [54, 62, 64, 69], G = [55, 59, 62, 69], Bb = [58, 65, 69, 76], E = [52, 59, 62, 67], C = [52, 60, 67, 71];
const ch = (bass, pad) => ({ bass, pad });
export const OWL = { file: 'corryvreckan.wav', hz: 652, steady: [[4.52, 4.86], [13.72, 14.02]], cries: { call: [2.15, 3.1], long: [4.45, 5.4], fall: [13.55, 14.6], chatter: [11.0, 12.3] } };
export default {
  id: 'corryvreckan', bpm: 80, owl: OWL,
  // the land bends the drone, which in the bed as saved nothing reaches
  bedCables: [['land.slope', 'oscB.fold', 0.4], ['land.speed', 'oscB.index', 0.16], ['land.gulf', 'oscB.fold', 0.25]],
  keys: { lochan: 'water', cairn: 'stone' },
  // two bars to a chord. `plain` belongs to the drone; `under` moves the floor from beneath it; `dark` sets B flat against the owl's E
  chords: {
    plain: [ch(33, A), ch(33, A), ch(29, F), ch(31, G)],
    under: [ch(33, A), ch(29, F), ch(30, D), ch(31, G), ch(33, A), ch(28, C), ch(29, F), ch(28, E)],
    dark: [ch(34, Bb), ch(33, A), ch(29, F), ch(28, E)],
    high: [ch(29, F), ch(31, G), ch(33, A), ch(28, C), ch(29, F), ch(30, D), ch(34, Bb), ch(33, A)],
  },
  // the call, in sixteenths over two bars: [step, midi, length]
  tune: [[0, 74, 1], [2, 76, 1], [4, 74, 1], [6, 71, 3], [11, 76, 1], [13, 76, 1], [14, 74, 1], [16, 76, 5], [22, 71, 2], [24, 67, 5]],
  answer: [[3, 69, 2], [6, 71, 1], [9, 67, 4], [18, 64, 2], [21, 67, 1], [23, 62, 6]],
  bass: ['x.....x...o.....', 'x..o......x..o..', 'x.....o.x.......', 'x..x..o...x...o.'],
  rope: [0, 12, 7, 0, 10, 0, 14, 7, 0, 12, 0, 19, 10, 7, 0, 5],
  // the one place found nowhere else on the record: the Cailleach's tub, played by the whirlpool
  places: { 'sgriob-caillich': 'whirl' },
  // the opening's machine: X a blow that hauls the drone up, x iron, o a tick. Twenty-one steps, so it never sits on the bar
  iron: 'X....x..X...o....x.o.',
  // k kick, s snare, h tick; capitals are loud
  kits: {
    pulse: ['K.........k.....', '..............h.', '....h.......h...'],
    limp: ['K.....k...K.....', '....S..s.s..S..s', 'h.hh.hh.h.h..hhh'],
    broken: ['K..k......K..k..', '....S.s..s..S.ss', 'hh.hhh.hh.hhh.hh'],
    drill: ['K.....K..k..K...', '..s.S..ss..sS.ss', 'hhhhhhhhhhhhhhhh'],
  },
  // Four bars each unless `bars` says otherwise; `lv` trims the whole scene. Levels: bed, choir, str(ings), tune, bass, rope, kit. A stage plays its list round, from the top each time it begins.
  scenes: {
    // the approach, heard through the ground: thirty seconds from nothing to the blow
    murk: { bars: 3, bed: 1, maul: 0.1, choir: 0.15, grit: 1, hush: 1, chords: 'dark' },
    stir: { bars: 4, bed: 1, maul: 0.35, iron: 0.45, choir: 0.3, grit: 0.8, hush: 0.6, chords: 'dark' },
    creep: { bars: 4, bed: 1, maul: 0.75, iron: 0.8, beast: 0.7, str: 0.3, choir: 0.35, grit: 1, chords: 'dark' },
    // the opening: the drone torn and hauled about by something broken, with a voice in it, and holes
    blow: { bars: 2, lv: 1.2, bed: 1, maul: 1, iron: 0.8, beast: 0.5 },
    maw: { bars: 3, lv: 1.05, bed: 1, maul: 0.9, iron: 1, beast: 1, choir: 0.2, grit: 1, chords: 'dark' },
    hole: { bars: 2, lv: 0.75, bed: 0.35, choir: 0.35, pluck: 0.4, hush: 1, grit: 1, chords: 'dark' },
    far: { bars: 3, bed: 0.8, maul: 0.35, iron: 0.35, choir: 0.6, grit: 0.7, pluck: 0.5, chords: 'dark' },
    haul: { bars: 3, bed: 0.8, maul: 0.8, iron: 0.9, beast: 0.5, str: 0.4, tune: 0.45, chords: 'dark' },
    call: { bed: 0.8, choir: 0.5, tune: 0.55, str: 0.2, pluck: 0.5, chords: 'plain' },
    floor: { bed: 0.75, choir: 0.45, str: 0.45, bass: 0.5, tune: 0.35, kit: 0.3, beat: 'pulse', chords: 'plain' },
    smear: { bed: 0.65, choir: 0.7, str: 0.45, tune: 0.8, bass: 0.55, rope: 0.35, kit: 0.35, beat: 'pulse', chords: 'under' },
    drift: { bed: 0.7, choir: 0.95, tune: 0.5, grit: 0.8, chords: 'under' },
    limp: { bed: 0.6, choir: 0.3, bass: 0.85, kit: 0.8, beat: 'limp', rope: 0.25, str: 0.2, chords: 'plain' },
    limpTune: { bed: 0.55, choir: 0.45, bass: 0.85, kit: 0.85, beat: 'broken', tune: 0.65, str: 0.35, chords: 'under' },
    bone: { bars: 2, bed: 0.85, kit: 0.7, beat: 'limp', bass: 0.6, pluck: 0.4, dry: 1, chords: 'dark' },
    hollow: { lv: 0.8, bed: 0.5, choir: 1, pluck: 0.6, hush: 1, chords: 'dark' },
    both: { bed: 0.5, choir: 0.6, str: 0.6, tune: 0.8, bass: 0.9, rope: 0.5, kit: 0.9, beat: 'broken', chords: 'under' },
    tear: { bed: 0.6, choir: 0.4, bass: 1, rope: 0.8, kit: 1, beat: 'drill', grit: 1, chords: 'dark' },
    rise: { bed: 0.5, choir: 0.6, str: 0.5, bass: 0.5, rope: 0.7, kit: 0.4, beat: 'pulse', chords: 'dark' },
    peak: { bed: 0.45, choir: 1, str: 0.9, tune: 1, bass: 1, rope: 0.55, kit: 1, beat: 'broken', chords: 'high' },
    peakTear: { bed: 0.45, choir: 0.8, str: 0.7, tune: 0.8, bass: 1, rope: 0.85, kit: 1, beat: 'drill', grit: 0.5, chords: 'high' },
    // the eye of the whirlpool: two bars with the floor gone, in the middle of the loudest thing on the record
    eye: { bed: 0.9, choir: 0.8, pluck: 0.5, hush: 1, bars: 2, lv: 0.7, chords: 'dark' },
    after: { bed: 0.8, choir: 0.3, hush: 1 },
  },
  stages: {
    bare: ['murk', 'stir', 'creep', 'blow', 'maw', 'hole', 'haul', 'far', 'maw', 'call', 'hole', 'haul', 'floor'],
    water: ['smear', 'drift', 'smear', 'both', 'hollow', 'both', 'drift', 'floor'],
    stone: ['limp', 'limpTune', 'bone', 'limpTune', 'tear', 'hollow', 'both', 'tear'],
    rise: ['rise'],
    peak: ['peak', 'eye', 'peakTear', 'hollow', 'peak'],
    record: ['peak', 'eye', 'peakTear', 'peak'],
    after: ['after'],
  },
};
