/**
 * IV. Rannoch Moor & Beinn a' Bhric (NN) — midwinter. Basin moor: a vast flat bowl of peat and granite,
 * a mosaic of frozen lochans, Loch Laidon lying long across the south-east, the whole ringed by distant
 * hills. Beinn a' Bhric, the Cailleach's deer hill, rises in the north-west above the south end of Loch
 * Treig; the West Highland line crosses the moor to the lonely halt at Corrour, and the track from there
 * runs north-east past Loch Ossian to the Bealach Dubh and the road to the Cairngorms.
 *
 * Native 384 sheet (designVersion 2, docs/LEVELS.md §IV). Route as a track:
 *   intro    spawn on the old road by the foot of Loch Laidon; open, low, quiet moor
 *   build    the lochan, slowly (dusk); the erratics field at night; the railway
 *   climax   up onto Beinn a' Bhric and down onto its shoulder cairn from above
 *   release  down to Corrour and away north-east past Loch Ossian to the gate
 * Names marked * are invented descriptive Gaelic, to be checked.
 */
import { slicedSculpt } from '../slices.js';
// the old road north across the moor to the halt (spawn sits on it, south of the lochan)
const oldRoad = [[190, 383], [186, 350], [174, 302], [164, 258], [160, 224], [166, 190], [186, 160], [214, 128], [236, 100], [240, 76]];
// Corrour and the track north-east along Loch Ossian to the Bealach Dubh (the gate)
const ossianTrack = [[240, 76], [264, 64], [292, 50], [318, 34], [336, 16], [346, 0]];
// the drove road west to Ba Bothy
const droveRoad = [[174, 302], [134, 294], [94, 290], [56, 286]];
// the stalkers' path from the halt up the shoulder to the top of Beinn a' Bhric
const stalkers = [[240, 76], [206, 78], [170, 84], [140, 86], [118, 80], [98, 68], [82, 60]];
// the West Highland line: in from Bridge of Orchy (south), across the moor, the halt, then up by Loch Treig
const railway = [[96, 383], [110, 336], [148, 288], [194, 252], [238, 208], [262, 162], [260, 116], [246, 84], [232, 66], [206, 40], [184, 18], [176, 0]];

export default {
  id: 'rannoch',
  index: 4,
  name: 'Rannoch Moor',
  gaelic: 'Mòinteach Raineach',
  gridLetters: 'NN',
  gridOrigin: [26, 70],
  subtitle: 'V. The Muir',
  seed: 1101,
  designVersion: 2,
  contourInterval: 10,
  elevation: { min: 288, max: 680 },

  season: { night: 0.66, dawn: 0.08, dusk: 0.08, startTime: 0.72, snowline: 450 },

  sculpt: slicedSculpt(function* (T) {
    const S = T.size, h = T.height;
    yield;
    T.fill(322);
    yield;
    yield* T.steps.addNoise({ scale: 130, amp: 12, octaves: 3, offset: 1 });
    yield;
    yield* T.steps.addNoise({ scale: 42, amp: 6, octaves: 3, offset: 2 });
    yield;
    yield* T.steps.addNoise({ scale: 14, amp: 3, octaves: 2, ridged: true, offset: 3 });   // hummocky moraine
    // the basin drains gently south-east into Loch Laidon
    yield;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] += (x - 192) * -0.05 + (y - 192) * -0.045;

    // the ring of distant hills
    yield;
    yield* T.steps.dome({ x: 80, y: 58, rx: 56, ry: 44, angle: 0.45, height: 330, steep: 0.22, warp: 0.3, jagged: 0.18 });   // Beinn a' Bhric
    yield;
    T.ridge({ points: [[82, 60, 120], [104, 70, 110], [126, 82, 70], [146, 88, 25]], width: 15, sharpness: 0.6, jagged: 0.15 });  // its east shoulder
    yield;
    yield* T.steps.dome({ x: 166, y: 50, radius: 12, height: 170, steep: 1.2, warp: 0.25, jagged: 0.4 });    // Creag Ghuanach
    yield;
    yield* T.steps.dome({ x: 262, y: 18, rx: 40, ry: 26, angle: 0.2, height: 270, steep: 0.25, warp: 0.3 });  // Beinn na Lap
    yield;
    yield* T.steps.dome({ x: 384, y: 92, rx: 62, ry: 54, height: 300, steep: 0.2, warp: 0.3, jagged: 0.15 }); // Càrn Dearg / Sgòr Gaibhre
    yield;
    yield* T.steps.dome({ x: -18, y: 226, rx: 70, ry: 96, height: 290, steep: 0.2, warp: 0.35, jagged: 0.2 }); // the Black Mount
    yield;
    yield* T.steps.dome({ x: -10, y: 120, rx: 40, ry: 40, height: 170, steep: 0.2, warp: 0.3 });
    yield;
    yield* T.steps.dome({ x: 140, y: 398, rx: 62, ry: 40, height: 230, steep: 0.25, warp: 0.3 });            // Màm Carraigh
    yield;
    yield* T.steps.dome({ x: 320, y: 394, rx: 96, ry: 52, height: 270, steep: 0.35, warp: 0.3, jagged: 0.15 }); // the hills south of Laidon
    yield;
    yield* T.steps.dome({ x: 402, y: 196, rx: 56, ry: 92, height: 220, steep: 0.25, warp: 0.3, jagged: 0.15 }); // distant hills east

    // low knolls dotted over the moor
    yield;
    for (let k = 0; k < 46; k++) {
      const x = T.rng.range(50, 350), y = T.rng.range(60, 350);
      yield* T.steps.dome({ x, y, radius: T.rng.range(5, 15), height: T.rng.range(6, 24), steep: 0.1, warp: 0.4 });
    }
    // the erratics: granite knuckles through the peat
    yield;
    for (let k = 0; k < 9; k++) {
      const a = T.rng.range(0, Math.PI * 2), r = T.rng.range(6, 36);
      yield* T.steps.dome({ x: 294 + Math.cos(a) * r, y: 172 + Math.sin(a) * r * 0.8, radius: T.rng.range(3, 6), height: T.rng.range(5, 12), steep: 0.6, warp: 0.3 });
    }
    yield;
    yield* T.steps.dome({ x: 150, y: 370, radius: 12, height: 26, steep: 0.3, warp: 0.25 });   // the knowe on the old road

    // Loch Treig's south end and Loch Ossian lie in glens
    yield;
    T.carveGlen({ points: [[150, -6, 300], [158, 12, 306], [168, 28, 318]], width: 16, profile: 'U', flat: 0.4, wobble: 0.3 });
    yield;
    T.carveGlen({ points: [[246, 92, 318], [270, 76, 316], [298, 60, 316], [326, 42, 320], [352, 14, 336], [360, -4, 344]], width: 18, profile: 'U', flat: 0.45, wobble: 0.35 });

    yield;
    T.smooth(1);
    yield;
    T.fitMax(680, 540);
    yield;
    T.peak({ x: 80, y: 58, height: 680, radius: 14, search: 10 });     // Beinn a' Bhric
    yield;
    T.peak({ x: 262, y: 18, height: 612, radius: 12, search: 10 });    // Beinn na Lap
    yield;
    T.clampTo(296, 680);

    // Loch Laidon: long, south-west to north-east across the south-east of the moor
    yield;
    T.loch({ points: [[214, 348], [244, 334], [278, 316], [316, 296], [352, 278], [392, 262]], width: 6.5, level: 301, depth: 10, shallow: 2, wobble: 0.6 });
    yield;
    T.loch({ points: [[150, -8], [158, 10], [166, 24]], width: 5, level: 304, depth: 9, wobble: 0.4 });       // Loch Treig
    yield;
    T.loch({ points: [[264, 86], [290, 70], [320, 52]], width: 4.2, level: 314, depth: 6, wobble: 0.45 });    // Loch Ossian
    yield;
    T.loch({ x: 90, y: 248, rx: 13, ry: 7, angle: 0.5, depth: 5, wobble: 0.5 });                             // Loch Bà
    // named lochans
    yield;
    T.loch({ x: 146, y: 216, rx: 8, ry: 5, angle: 0.3, depth: 3, kind: 'lochan' });   // Lochan Gaineamhach
    yield;
    T.loch({ x: 54, y: 196, rx: 6, ry: 4, angle: 1.1, depth: 3, kind: 'lochan' });     // Lochan na Stainge
    // the countless lochans
    const keep = [
      ...T.avoidAlong(oldRoad, 4), ...T.avoidAlong(ossianTrack, 4), ...T.avoidAlong(droveRoad, 3), ...T.avoidAlong(stalkers, 4),
      ...T.avoidAlong(railway, 3),
      { x: 292, y: 172, r: 10 }, { x: 150, y: 368, r: 14 }, { x: 52, y: 284, r: 8 }, { x: 302, y: 44, r: 8 },
      { x: 80, y: 58, r: 46 }, { x: 166, y: 50, r: 16 }, { x: 262, y: 18, r: 30 },
    ];
    yield;
    yield* T.steps.lochans({ count: 340, area: { x0: 30, y0: 40, x1: 372, y1: 368 }, rmin: 1.8, rmax: 9.5, avoid: keep, depth: 1.8, tries: 7, aspect: 2.4, spacing: 1.5 });

    yield;
    T.path(oldRoad);
    yield;
    T.path(ossianTrack);
    yield;
    T.path(droveRoad);
    yield;
    T.path(stalkers);

    yield;
    T.label(80, 58, 'Beinn a\' Bhric', 'peak');
    yield;
    T.label(262, 18, 'Beinn na Lap', 'peak');
    yield;
    T.label(356, 92, 'Càrn Dearg', 'peak');
    yield;
    T.label(20, 226, 'Clach Leathad', 'peak');
    yield;
    T.label(150, 372, 'Màm Carraigh', 'peak');
    yield;
    T.label(300, 304, 'Loch Laidon', 'water');
    yield;
    T.label(160, 12, 'Loch Treig', 'water');
    yield;
    T.label(292, 76, 'Loch Oisein', 'water');
    yield;
    T.label(90, 256, 'Loch Bà', 'water');
    yield;
    T.label(200, 214, 'Mòinteach Raineach', 'glen');
    yield;
    T.label(300, 150, 'Na Clachan Mòra', 'feature');   // * the erratics
    yield;
    T.label(128, 96, 'Gualainn na Cailliche', 'feature');   // * the hag's shoulder
    yield;
    T.label(352, 22, 'Bealach Dubh', 'glen');

    // Her shoulder runs down to the moor in an even apron. This glen is played by ear, steering straight at the
    // sound, so the cairn has to be reachable that way from every side.
    yield;
    const top = 530, up = 6.5, over = 14;      // metres at the cairn; metres per cell below it and above it
    for (let y = 30; y <= 126; y++) for (let x = 65; x <= 161; x++) {
      const d = Math.max(0, Math.hypot(x - 113, y - 78) - 9), i = y * S + x;
      T.height[i] = Math.min(Math.max(T.height[i], top - up * d), top + over * d);
    }
  }),

  cover: { treeline: 380, woodDensity: 0.05, woodMin: 300, bogFlatness: 0.05, bogMax: 400, bogAmount: 0.3, snowline: 450, rockline: 540, rockAmount: 0.4, cragSlope: 0.62, cragJitter: 0.14, cragStrata: 0.2, screeMinH: 420, streamThreshold: 1900, riverThreshold: 5200, fallDrop: 16 },

  zones: [
    { id: 'laidon', name: 'Loch Laidon', x: 252, y: 330, r: 74 },
    { id: 'moor', name: 'the open moor', x: 168, y: 232, r: 66 },
    { id: 'erratics', name: 'the erratics', x: 294, y: 172, r: 42 },
    { id: 'railway', name: 'the railway', x: 232, y: 112, r: 44 },
    { id: 'bhric', name: 'Beinn a\' Bhric', x: 96, y: 70, r: 56 },
    { id: 'ba', name: 'Ba Bothy', x: 58, y: 278, r: 44 },
  ],

  // iced lochans and frozen bog: momentum runs
  physics: { ice: true },
  rule: 'ear',                  // night: no key box, arrows or names; each sleeper calls (game/rules.js)

  spawn: { x: 188, y: 366 },
  pois: [
    // the rite: cross a lochan, ring the erratic, strike her cairn
    { id: 'lochan-gaineamhach', type: 'lochan', name: 'Lochan Gaineamhach', x: 154, y: 218, hint: 'Ice on the peat-black watter. Rin ontae it an slide across.' },
    { id: 'clach-cailliche', type: 'stone', name: 'Clach na Cailliche', x: 292, y: 172, hint: 'A granite stane fell oot her creel. Chap it three times.' },
    { id: 'carn-gualainn', type: 'cairn', name: 'Càrn na Gualainn', x: 113, y: 78, hint: 'Her cairn on the shouther. Come at it fast an dunt it.' },
    // the rest of the moor
    { id: 'trig-bhric', type: 'trig', name: 'Beinn a\' Bhric', x: 80, y: 58, hint: "The hinds' hill. Birl aw the wey roond the pillar." },
    { id: 'bothy-ba', type: 'bothy', name: "Black Mount Viaduct", x: 54, y: 284, form: 'viaduct', hint: "Row alang aneath the airches an hear them ring." },
    { id: 'bothy-ossian', type: 'bothy', name: 'Loch Ossian Boathouse', x: 304, y: 44, hint: 'A boathouse at the loch heid. Stop aside it twa seconds.' },
    { id: 'crag-ghuanach', type: 'crag', name: 'Creag Ghuanach', x: 166, y: 42, hint: 'Craig abune Loch Treig. Stot aff it hard.' },
    { id: 'lochan-stainge', type: 'lochan', name: 'Lochan na Stainge', x: 58, y: 198, hint: 'Lochan ablow the Black Mount. Slide richt ower the ice.' },
    { id: 'trig-carraigh', type: 'trig', name: 'Màm Carraigh', x: 150, y: 368, hint: 'A pillar on the knowe. Circle it aw the wey.' },
    { id: 'eas-dubh', type: 'waterfall', name: 'Eas Dubh', x: 330, y: 330, hint: 'A burn intae Laidon. Rin doun by it an SPACE ower the lip.' },   // * the black fall
    { id: 'summit-lap', type: 'summit', name: 'Beinn na Lap', x: 262, y: 18, hint: 'The hill o the bog. Touch the tap, syne row aw the wey doun.' },
  ],
  gate: { x: 346, y: 0, chain: ['lochan', 'stone', 'cairn'], name: 'Bealach Dubh' },

  fieldNotes: [
    "The auld wife o Beinn a' Bhric milks her hinds on the hill. Ye see them on the skyline at the gloamin.",
    "The lochans are iron-hard. Come wi speed an ye'll cross them.",
    'The ice set thae stanes doun on the muir. Chap yin three times an it minds.',
    'A cairn waukens for the stane that dunts it hard.',
  ],
  palette: { tint: '#7f8f9a', accent: 'ember', paper: '#e8eef0' },

  look: {
    paper: 'frost',
    light: { az: 180, el: 7, strength: 1.1 },
    signature: ['railway', 'iceLochans', 'boulders', 'squalls', 'deer', 'frostGlint'],
    railway: { points: railway, halts: [{ x: 242, y: 80, name: 'Corrour' }] },
    boulders: { x: 294, y: 172, r: 44 },
  },
};
