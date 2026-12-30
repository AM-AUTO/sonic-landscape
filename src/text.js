/**
 * CONTOURS: every on-screen string, in one place. Pure data, no DOM.
 *
 * This is the single source of truth for UI text (the Scots rewrite). Level-specific text
 * (subtitle, place hints, field notes, map labels) lives in src/world/levels/*.js because it
 * is bound to the level's puzzle data; tests/text.test.js checks both against the font and
 * the layout, and tools/export-text.mjs dumps both as a review document.
 *
 * Conventions:
 *   {curly} words are format slots, filled with fmt().
 *   Strings shown in capitals are written in capitals here; sentences are written as shown.
 *   Data keys (dawn|day|dusk|night, trig|cairn|...) stay English; only their display words are here.
 */

/** Fill {slots} in a template. Unknown slots are left as written. */
export function fmt(template, vars = {}) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) => (k in vars && vars[k] != null ? String(vars[k]) : m));
}

export const ROMAN = Object.freeze(['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII']);

// ------------------------------------------------------------------ symbols and artefacts
/** Map label: legend, bealach stane message. */
export const TYPE_LABEL = Object.freeze({
  trig: 'TRIG PILLAR', cairn: 'CAIRN', lochan: 'LOCHAN', waterfall: 'LINN',
  bothy: 'BOTHY', stone: 'STAUNIN STANE', crag: 'CRAIG', summit: 'TAP',
});

/** Short label: HUD key bar and the sheet-map key (7 characters at most, small font). */
export const SHORT_LABEL = Object.freeze({
  trig: 'TRIG', cairn: 'CAIRN', lochan: 'LOCHAN', waterfall: 'LINN',
  bothy: 'BOTHY', stone: 'STANE', crag: 'CRAIG', summit: 'TAP',
});

/** Artefact name: banners and legend. */
export const ARTEFACT_NAMES = Object.freeze({
  trig: 'Meith', cairn: 'Rickle', lochan: 'Glisk', waterfall: 'Linn',
  bothy: 'Ingle', stone: 'Sough', crag: 'Dirl', summit: 'Lift',
});

export const TYPE_ROLE = Object.freeze({
  trig: 'survey pillar, a meith for the glen · row roon it, it winds up',
  cairn: 'a rickle o stanes · dunt it an the kit scatters',
  lochan: 'still watter · ilka skite a glisk',
  waterfall: "fa'in watter an the pool ablow · notes drappin",
  bothy: 'stane bield, never lockit · field notes an guidance',
  stone: 'stane set upricht by haun · chap it, a laich gong',
  crag: 'craig face · stot aff it an it dirls',
  summit: 'the heichest grund · touch it an drap',
});

/** Lowercase noun for a type in a sentence ("Wauken a trig pillar first"). Lowercase of the map label. */
export const TYPE_NOUN = Object.freeze({
  trig: 'trig pillar', cairn: 'cairn', lochan: 'lochan', waterfall: 'linn',
  bothy: 'bothy', stone: 'staunin stane', crag: 'craig', summit: 'tap',
});

// ------------------------------------------------------------------ gestures
/** Time-of-day words. Keys are data (dayPhase()); values are what the player reads. */
export const PHASE_WORD = Object.freeze({ dawn: 'daw', day: 'day', dusk: 'gloamin', night: 'nicht' });

/** Tags on the sheet map beside places once their gesture is learned. */
export const GESTURE_TAG = Object.freeze({
  orbit: 'ROON', strike: 'DUNT', skim: 'SKITE', fall: 'LOWP', bide: 'BIDE', ring: 'CHAP', ricochet: 'STOT', drop: 'DOUN',
  unknown: '?',
});

/** Plain instructions (the second line of a STILL SLEEPIN banner, bothy guidance). Say what to DO. */
export const HINT = Object.freeze({
  orbit: 'Swing fast roond it, ae fou turn.',
  strike: 'Tak a rin an dunt intae it hard.',
  skim: 'Hit the watter at a lick an skite ower it.',
  fall: 'Come ower the lip fast: SPACE, an get air.',
  bide: 'Haud SHIFT aside it an bide twa seconds.',
  ring: 'Dunt it three times, quick.',
  ricochet: 'Stot aff the rock face at a lick.',
  drop: 'Touch the tap, syne row doun fast.',
  fallback: 'Somethin aboot yer move isna richt yet.',
});

// ------------------------------------------------------------------ title and menus
export const TITLE = Object.freeze({
  masthead: 'TAE BE WALKIT',
  prompt: 'PRESS ENTER',
  promptTouch: 'TAP TO START',
  controlsKeys: 'HEIDPHONES · MOUSE: HARL BACK, LET GO · ARROWS NUDGE · M MAP · L NOTES',
  controlsTouch: 'HEIDPHONES · TOUCH: RICHT SIDE: HARL BACK, LET GO · LEFT: LEAN',
});

export const SELECT = Object.freeze({
  header: 'INDEX TAE THE TRACKS',
  headerRight: 'TAE BE WALKIT',
  locked: 'LOCKIT',
  chainHeading: 'CHAIN O YETTS',
  statusOpen: 'OPEN',
  statusDone: 'ROWED',    // not in the review doc: borrowed from "TRACK n ROWED"
  prompt: 'ENTER TAE ROW',
  footer: '↑↓ WALE    ENTER ROW    ESC BACK',
});

/** Pause menu: ids are what main.js acts on; labels are what the player reads. */
export const PAUSE = Object.freeze({
  heading: 'BIDE A WEE',
  items: Object.freeze([
    Object.freeze({ id: 'resume', label: 'ROW ON' }),
    Object.freeze({ id: 'notes', label: 'FIELD NOTES' }),
    Object.freeze({ id: 'map', label: 'THE SHEET' }),
    Object.freeze({ id: 'tracks', label: 'THE TRACKS' }),
  ]),
  footer: 'ESC ROW ON · N SOUND',
});

/** On the pause sheet of a glen with two musics: the bed and its track, or the first score. */
export const MUSIC = Object.freeze({ rack: 'MUSIC: NEW', score: 'MUSIC: AULD' });

/** The line shown when N switches the sound. */
export const SOUND = Object.freeze({ on: 'SOUND ON', off: 'SOUND AFF', still: 'SOUND IS AFF. N PITS IT ON', failed: 'NAE SOUND. RELOAD THE PAGE', waiting: 'NAE SOUND YET. CLICK THE MAP' });

export const NOTES = Object.freeze({
  heading: 'FIELD NOTES',
  count: '{n} FUND',
  empty: 'Yer pooch is toom. Folk leave notes in the bothies.',
  page: '{n}/{N}',
  footer: '\u2191\u2193 PAIGE   ESC STEEK',
});

export const COMPLETE = Object.freeze({
  banner: 'THE BEALACH STAUNS OPEN',
  line: 'TRACK {numeral} ROWED',
  motifCounter: 'SKELF {n}/8',
  motifDone: 'GAITHERT',
  nextHeading: 'NEIST TRACK',
  lastTrack: "AUCHT GLENS ROWED. THE ALBUM'S DUNE.",
  prompt: 'PRESS ENTER',
});

// ------------------------------------------------------------------ HUD and sheet map
export const HUD = Object.freeze({
  altitude: 'HEICHT {n}m',
  gate: 'BEALACH',
  gateOpen: 'OPEN',
  here: 'HERE',
  km: '{km}KM',
  seconds: '{n}S',
  resting: 'HARKENIN',
  timeSpeed: 'TIME X8',
  touchHop: 'HOP',
  touchGrip: 'GRIP',
  touchStick: 'HARL',
});

export const MAP = Object.freeze({
  legend: 'LEGEND',
  bothyRow: 'FIELD NOTES',
  keyHeading: 'KEY · WAUKEN THEGITHER',
  anyType: 'ONY {type}',
  gateLine: '{name} {n}/{N}',
  gateOpen: 'OPEN',
  learned: 'KENT',
  learnedEmpty: 'NAETHING YET. ILKA MISS LEARNS YE.',
  route: "YER ROAD: THE TRACK AS YE'VE PLAYED IT",
  you: 'YE {ref}',
  scaleBar: '1 KM',
  footer: 'M/ESC STEEK',
});

// ------------------------------------------------------------------ track I introduction
export const INTRO = Object.freeze([
  'HAUD THE MOUSE, HARL BACK, LET GO.',
  'THE HARDER YE HARL, THE FASTER IT ROWS.',
  'IT FLEES WHAUR THE LAND FLINGS IT.',
  'ARROWS NUDGE. SPACE HAPS. SHIFT BRAKES.',
  'WAUKEN THE THREE SIGNS, SYNE ROW THROUGH.',
  'M: THE SHEET.   L: NOTES.',
]);

// ------------------------------------------------------------------ event banners
export const BANNER = Object.freeze({
  levelStart: Object.freeze({ title: '{name}', sub: '{subtitle}' }),
  // `first` is the only key awake, which stays awake; with more, the oldest dozes off when the time runs out
  keyWoken: Object.freeze({ title: '{artefact}', sub: 'KEY {n}/{N} SOONDIN · {secs}s', first: 'KEY {n}/{N} SOONDIN · IT\'LL BIDE' }),
  notKey: Object.freeze({ title: '{artefact}', sub: "{place} · nae pairt o this bealach's key" }),
  partial: Object.freeze({ title: '{artefact} · STILL SLEEPIN' }),
  together: Object.freeze({ title: 'THEGITHER', sub: '{artefacts}' }),
  bothyNear: 'A BOTHY. THE LAST BODY THROUGH LEFT A NOTE.',
  fieldNote: 'FIELD NOTE: {note}',
  bothyGuide: 'A note preened tae the door: {place} — {plain}',
  gateStone: Object.freeze({ title: 'THE BEALACH STANE READS: {keys}', sub: 'Wauken them sae they soond thegither.' }),
  gateUnlocks: Object.freeze({ title: 'THE BEALACH UNSTEEKS', sub: '{name} — row through it' }),
  gateOpen: 'THE BEALACH STAUNS OPEN. ROW THROUGH.',
  gateOpening: Object.freeze({ title: 'THE BEALACH IS WAUKENIN', sub: 'Mak for {name}. She opens on the beat.' }),
  gateWait: 'SHE\'S NO OPEN YET. CIRCLE HER AN HEAR THE HUM.',
  survey: Object.freeze({ title: '{pct}% SURVEYED', sub: 'MARK {n}/{N}' }),
  // the four stones that change ours: its name, and what it does, in plain words
  power: Object.freeze({
    airn: Object.freeze({ name: 'IRON', does: 'SMASHES THROUGH WALLS', title: 'IRON', sub: 'Smash straight through walls.' }), gless: Object.freeze({ name: 'GLASS', does: 'SLIDES FOREVER. HIT HARD TO BURST', title: 'GLASS', sub: 'Slide without slowing. A hard hit bursts it.' }),
    howe: Object.freeze({ name: 'HOLLOW', does: 'BOUNCES HIGH. FLOATS ON WATER', title: 'HOLLOW', sub: 'Bounce high and roll over water.' }), thunner: Object.freeze({ name: 'THUNDER', does: 'EVERY PUSH FLATTENS THE RING', title: 'THUNDER', sub: 'Each push flattens all inside the ring.' }),
  }),
  earHint: 'A ROUGH RING\'S ON YER SHEET. LOOK AT THE MAP.',
  gateSurvey: 'THE PASS BIDES TILL NEAR HAUF THE SHEET IS PRENTED.',
});

/** Grouped view of everything above, for tests and tools/export-text.mjs. */
export const TEXT = Object.freeze({
  title: TITLE, select: SELECT, pause: PAUSE, sound: SOUND, notes: NOTES, complete: COMPLETE,
  hud: HUD, map: MAP, intro: INTRO, banner: BANNER, hint: HINT, gestureTag: GESTURE_TAG,
  phase: PHASE_WORD, typeLabel: TYPE_LABEL, shortLabel: SHORT_LABEL, artefact: ARTEFACT_NAMES,
  typeRole: TYPE_ROLE, typeNoun: TYPE_NOUN,
});

/** Every string in a tree, flattened to [path, string] pairs (arrays and objects walked). */
export function allStrings(node = TEXT, path = 'text') {
  if (typeof node === 'string') return [[path, node]];
  if (Array.isArray(node)) return node.flatMap((v, i) => allStrings(v, `${path}[${i}]`));
  if (node && typeof node === 'object') return Object.entries(node).flatMap(([k, v]) => allStrings(v, `${path}.${k}`));
  return [];
}
