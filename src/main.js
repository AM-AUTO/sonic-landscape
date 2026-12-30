/**
 * CONTOURS — integration.
 *
 * title → select (album tracklist) → unfold (the sheet is made) → play ⇄ pause / map / notes → record → complete.
 * Fixed-step simulation (1/60 s) with an accumulator; audio and renderer are fed
 * once per animation frame. Because the sim may step several times per frame,
 * the audio receives a state whose `events` is every event since the last frame.
 *
 * Query params (for testing): ?level=N jumps into track N (0-based, unlocks it),
 * ?autopilot=1 rolls the gate chain automatically, ?mute=1 skips audio,
 * ?fresh=1 ignores saved progress, ?speed=N runs the simulation N× faster.
 * N switches the sound off and on (remembered); the pause screen and a hidden tab hold it.
 * There are no between-track story screens (parked, see docs/PARKED.md); ?nostory=1 is accepted and ignored.
 */
import { LEVELS } from './world/levels/index.js';
import { ARTEFACT_NAMES, TYPE_LABEL, INTRO, PAUSE, BANNER, SOUND, MUSIC, fmt } from './text.js';
import { Game } from './game/sim.js';
import { serialize, deserialize, revealNote } from './game/progression.js';
import { Autopilot, planChainRoute } from './game/autopilot.js';
import { createInput } from './game/input.js';
import { Recorder, RecordShow, compactRoute } from './game/record.js';
import { createWorldLoader } from './game/worldloader.js';
import { primeWorld } from './world/terrain.js';
import { createRenderer } from './render/renderer.js';
import { SURVEY_KEYS } from './game/rules.js';
import { setProfileFromWorld } from './render/panels.js';
import { drawText, measureText } from './render/font.js';
import { PAL } from './render/palette.js';

const STEP = 1 / 60;
const SPEED = Math.max(1, Math.min(16, parseFloat(new URLSearchParams(location.search).get('speed')) || 1)); // test time-scale
const SAVE_KEY = 'contours.progress.v1';
const params = new URLSearchParams(location.search);

const canvas = document.getElementById('screen');
const renderer = createRenderer(canvas);
const input = createInput(window);

// ---------------------------------------------------------------- progress
function loadProgress() {
  if (params.has('fresh')) return null;
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    return raw ? deserialize(raw, LEVELS) : null;
  } catch { return null; }
}
let lastSave = -1e9;
let saveTimer = null;
function saveProgress() {
  lastSave = performance.now();
  try { localStorage.setItem(SAVE_KEY, serialize(game.progress)); } catch { /* storage unavailable */ }
}
/** Debounced save for knowledge changes: at most one write per 2 s, with a trailing write. */
function saveSoon() {
  const wait = 2000 - (performance.now() - lastSave);
  if (wait <= 0) { saveProgress(); return; }
  if (!saveTimer) saveTimer = setTimeout(() => { saveTimer = null; saveProgress(); }, wait);
}

const game = new Game({ levels: LEVELS, progress: loadProgress() });
const loader = createWorldLoader({
  makeWorker: typeof Worker === 'function' ? () => new Worker(new URL('./game/worldworker.js', import.meta.url), { type: 'module' }) : null,
});

// ---------------------------------------------------------------- audio
let audio = null;
let audioCtx = null;
let audioStarting = null;
const muted = params.has('mute');

// Two things quieten the game. The pause screen and a hidden tab *hold* the sound: it fades out and the context is
// suspended, so the music waits where it was. The N key switches it *off*: the music runs on at master volume 0.
const SOUND_KEY = 'contours.sound.v1';
const FADE_OUT = 0.3, FADE_IN = 0.2;           // seconds
const SETTLE = 0.4;                            // the master eases towards its level: let it arrive before suspending
const SOUND_LINE = 2;                          // how long the line saying so stays up
const MUSIC_KEY = 'contours.music.v1';
let music = 'rack';
try { if (localStorage.getItem(MUSIC_KEY) === 'score') music = 'score'; } catch { /* storage unavailable */ }
if (params.has('music')) music = params.get('music') === 'old' ? 'score' : 'rack';
let soundOff = false;
try { soundOff = localStorage.getItem(SOUND_KEY) === 'off'; } catch { /* storage unavailable */ }
let soundLineT = 0;
let soundFailed = false, noSoundT = 0, wasPlaying = false, soundLine = '';
let fade = 1;                                  // 1 sounding … 0 held
let silentFor = 0;                             // seconds at silence while held
let sentVolume = 1;                            // what the music was last told

const soundHeld = () => document.hidden || ui.screen === 'pause';
const suspendAudio = () => { if (audioCtx.state === 'running') audioCtx.suspend().catch(() => {}); };
const resumeAudio = () => { if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {}); };
function sendVolume() {
  const v = soundOff ? 0 : fade;
  if (audio && v !== sentVolume) { sentVolume = v; audio.setMasterVolume(v); }
}
/** Once a frame: fade and suspend while held, resume and fade up when not. */
function syncSound(dt) {
  if (!audioCtx) return;
  if (soundHeld()) {
    fade = Math.max(0, fade - dt / FADE_OUT);
    sendVolume();
    if (fade > 0) return;
    silentFor += dt;
    if (silentFor >= SETTLE) suspendAudio();
  } else {
    silentFor = 0;
    if (audioCtx.state !== 'running') { resumeAudio(); return; }
    fade = Math.min(1, fade + dt / FADE_IN);
    sendVolume();
  }
}
function toggleSound() {
  soundOff = !soundOff;
  try { localStorage.setItem(SOUND_KEY, soundOff ? 'off' : 'on'); } catch { /* storage unavailable */ }
  sendVolume();
  soundLineT = SOUND_LINE; soundLine = soundOff ? SOUND.off : SOUND.on;
}
/** Silence is never left unexplained: switched off on an earlier visit, not started, or held back by the browser. */
function explainSilence(dt) {
  const playing = ui.screen === 'play';
  if (playing && !muted) {
    if (!wasPlaying && soundOff) { soundLineT = 6; soundLine = SOUND.still; }
    noSoundT = audio && audioCtx.state === 'running' ? 0 : noSoundT + dt;
    if (soundFailed || noSoundT > 3) { soundLineT = 0.5; soundLine = soundFailed ? SOUND.failed : SOUND.waiting; }
  }
  wasPlaying = playing;
}
/** The pause sheet: with a line to change the music where a glen has both. */
function pauseItems() {
  const two = audio?.canSwitch?.(game.level?.id), items = [...PAUSE.items];
  if (two) items.push({ id: 'music', label: MUSIC[music] });
  return items;
}
function switchMusic() {
  music = music === 'rack' ? 'score' : 'rack';
  try { localStorage.setItem(MUSIC_KEY, music); } catch { /* storage unavailable */ }
  audio?.setMusic?.(music)?.catch?.((err) => console.error('audio.setMusic', err));
}
/** One short line at the top of whatever screen is up. */
function drawSoundLine() {
  const g = canvas.getContext('2d'), text = soundLine;
  const w = measureText(text, { spacing: 2 }) + 16, x = Math.round((canvas.width - w) / 2);
  const y = ui.screen === 'play' || ui.screen === 'pause' || ui.screen === 'complete' ? 15 : 3;   // under the HUD's top bar
  g.save();
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.fillStyle = PAL.ink; g.fillRect(x, y, w, 15);
  g.fillStyle = PAL.paper; g.fillRect(x + 1, y + 1, w - 2, 13);
  drawText(g, text, x + 8, y + 4, PAL.ink, { spacing: 2 });
  g.restore();
}

/** Create/resume the AudioContext. Must run inside a user-gesture handler. */
function startAudio() {
  if (muted) return;
  if (audioCtx) { if (!soundHeld()) resumeAudio(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  audioCtx = new AC({ latencyHint: 'playback' });
  audioStarting = import('./audio/index.js')
    .then((m) => m.createAudio(audioCtx, { seed: (Date.now() >>> 0) ^ 0x5eed, music }))
    .then((a) => {
      audio = a;
      sentVolume = 1;
      sendVolume();                              // switched off last visit, or already on the pause screen
      const level = loading ? loading.level : game.level;
      if (ui.screen !== 'title' && ui.screen !== 'select' && level) audio.setLevel(level);
    })
    .catch((err) => { soundFailed = true; console.error('audio failed to start', err); });
}
window.addEventListener('pointerdown', startAudio, { passive: true });
window.addEventListener('keydown', startAudio);

// ---------------------------------------------------------------- ui state
const ui = {
  screen: 'title',
  selected: 0,
  time: 0,
  message: '', messageT: 0, messageDur: 4, messageKind: 'note', messageSub: '', messageSub2: '',
  items: PAUSE.items.map((it) => it.label),
  notes: [],
  scroll: 0,
  next: null,
  fragmentCount: 0,
};

// ---------------------------------------------------------------- sheets ahead
// While the menus idle, every track's sheet is built one at a time: the tracklist gets true skylines and a track
// opens almost at once. While a record plays, the next sheet is made ready down to its printed map.
const WARM_ORDER = [0, 1, 2, 3, 4, 5, 6, 7];   // album order: the tracklist opens on I
const profiled = new Set();                    // tracks whose skyline has been handed to the panels
let warmClock = 0;
function profile(i, world) {
  if (profiled.has(i)) return false;
  profiled.add(i);
  setProfileFromWorld(i, world);
  return true;
}
function idleWarm(dt) {
  warmClock += dt;
  if (warmClock < 0.25) return;
  warmClock = 0;
  const built = WARM_ORDER.find((i) => !profiled.has(i) && loader.has(LEVELS[i]));
  if (built != null) { profile(built, loader.get(LEVELS[built])); return; }
  const first = ui.screen === 'select' ? ui.selected : Math.max(0, lastUnlocked());
  const want = [first, ...WARM_ORDER].find((i) => !loader.has(LEVELS[i]));
  if (want != null) loader.request(LEVELS[want]).catch((err) => console.error('sheet failed to build', err));
}

let ahead = null;               // the next sheet: {index, world} while the record and the cadence play
function prepareAhead(index) {
  if (!LEVELS[index]) return;
  const next = { index, world: null };
  ahead = next;
  loader.request(LEVELS[index]).then((world) => { next.world = world; }, (err) => console.error('sheet failed to build', err));
}
function stepAhead() {
  if (!ahead || !ahead.world) return;
  if (profile(ahead.index, ahead.world)) return;           // one thing a frame
  renderer.prepareWorld?.(ahead.world).step(4);
}

let autopilot = null;
let recorder = null;           // the run being cut
let show_ = null;              // the record being played back
let playbackNow = null;        // what the audio hears of it this frame
let recordTimer = 0;           // the gate has been crossed: seconds until the record plays
let hopWas = false;
const RECORD_DELAY = 2.2;
let tips = [];
const TIP_FIRST = 9, TIP_EVERY = 11, NOTE_AT = 20;      // seconds into the track
let pendingEvents = [];
let accumulator = 0;
let lastFrame = null;

// Messages are queued and shown one after another. Artefact banners pre-empt whatever is showing
// (the queued lines resume afterwards), so a field note is never lost under an artefact.
const messageQueue = [];
function show(m) {
  ui.message = m.text; ui.messageKind = m.kind; ui.messageSub = m.sub; ui.messageSub2 = m.sub2 || '';
  ui.messageDur = m.dur; ui.messageT = m.dur;
}
function say(text, { kind = 'note', sub = '', sub2 = '', dur = 4.5, now = false } = {}) {
  const m = { text, kind, sub, sub2, dur };
  if (now || ui.messageT <= 0) show(m);
  else messageQueue.push(m);
}
function clearMessages() { messageQueue.length = 0; ui.messageT = 0; ui.messageSub2 = ''; }

function unlockedIndex(i) {
  const id = LEVELS[i] && LEVELS[i].id;
  return game.progress.unlocked.includes(id);
}

// Parked: between-track story beats (intro, track entry, track/album complete). See docs/PARKED.md.
/** Enter a track. */
function enterLevel(index) {
  if (!LEVELS[index]) return null;
  return startLevel(index);
}

let loadSerial = 0;
let loading = null;             // {level} while a sheet unfolds
let away = false;               // the window lost focus
const AUDIO_WAIT_MS = 8000;     // the music never holds the game up for longer than this
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Put the level's record on; resolves when it can sound (or after AUDIO_WAIT_MS, or at once without audio). */
function levelSound(level) {
  if (muted || (!audio && !audioStarting)) return Promise.resolve();
  const on = (async () => {
    if (!audio) await audioStarting;
    if (audio && loading && loading.level === level) await audio.setLevel(level);
  })();
  return Promise.race([on, new Promise((resolve) => setTimeout(resolve, AUDIO_WAIT_MS))]).catch((err) => console.error('audio.setLevel', err));
}

/** Back out of a sheet that is still unfolding. */
function cancelLoad() {
  loadSerial++;
  loading = null;
  ui.screen = 'select';
}

/**
 * Unfold a track's sheet, then play it. Nothing here holds the page for long: the world is built by the loader,
 * the map is printed in slices and the music is waited for. A newer start, or backing out, drops this one.
 */
async function startLevel(index) {
  const level = LEVELS[index], serial = ++loadSerial;
  const stale = () => serial !== loadSerial;
  loading = { level };
  ahead = null;
  recordTimer = 0; show_ = null; playbackNow = null; ui.record = null;
  pendingEvents = []; accumulator = 0; autopilot = null; tips = [];
  clearMessages();
  ui.screen = 'unfold';
  ui.selected = index;
  ui.unfold = { p: 0, levelId: level.id };
  const at = (p) => { if (!stale()) ui.unfold.p = Math.max(ui.unfold.p, Math.min(1, p)); };

  const sound = levelSound(level);
  let world;
  try {
    world = await loader.request(level, { urgent: true, onProgress: (p) => at(0.55 * p) });
  } catch (err) {
    console.error('sheet failed to build', err);
    if (!stale()) cancelLoad();
    return;
  }
  if (stale()) return;
  at(0.55);
  await breathe();
  if (stale()) return;
  const job = renderer.prepareWorld?.(world);
  while (job && !job.step(14)) {
    at(0.55 + 0.4 * job.progress);
    await breathe();
    if (stale()) return;
  }
  at(0.95);
  await sound;
  if (stale()) return;
  await breathe();
  if (stale()) return;
  if (profile(index, world)) await breathe();
  if (stale()) return;

  loading = null;
  game.loadLevel(index, world);
  recorder = new Recorder();
  renderer.setWorld(game.world);
  // on the last track, the other sheets are wanted for the closing record
  if (index === LEVELS.length - 1) for (const l of LEVELS.slice(0, -1)) loader.request(l).catch(() => {});
  at(1);
  ui.screen = away || document.hidden ? 'pause' : 'play';
  if (ui.screen === 'pause') ui.selected = 0;
  const lvl = game.level;
  say(fmt(BANNER.levelStart.title, { name: lvl.name.toUpperCase() }), { kind: 'artefact', sub: fmt(BANNER.levelStart.sub, { subtitle: lvl.subtitle || '' }), dur: 5, now: true });
  // one box at the start; the rest comes a line at a time, once the stone is moving
  const first = index === 0 && !game.progress.completed.includes(lvl.id);
  if (first) INTRO.forEach((line, i) => tips.push({ at: TIP_FIRST + i * TIP_EVERY, text: line, dur: 4.5 }));
  // every sheet arrives with one field note in the stone's keeping
  if (!(lvl.fieldNotes || []).some((n) => game.progress.notes.includes(n))) tips.push({ at: first ? TIP_FIRST + INTRO.length * TIP_EVERY : NOTE_AT, note: true, dur: 6 });
  if (params.has('autopilot')) {
    await breathe();                                      // test runs only: planning the route costs a few frames
    if (stale()) return;
    autopilot = new Autopilot(game.world, planChainRoute(game.world, lvl));
  }
}

/** The next line due, if nothing else is being said. */
function sayTip() {
  if (!tips.length || ui.screen !== 'play' || ui.messageT > 0 || messageQueue.length || game.state.t < tips[0].at) return;
  const tip = tips.shift();
  if (!tip.note) { say(tip.text, { dur: tip.dur }); return; }
  const n = revealNote(game.progress, game.level);
  if (n) { say(fmt(BANNER.fieldNote, { note: n }), { dur: tip.dur }); saveProgress(); }
}

// ---------------------------------------------------------------- events → feedback
function handleEvents(events) {
  for (const ev of events) {
    switch (ev.type) {
      case 'contour':
        renderer.flashContour(ev.index, game.state.t, ev.dir);
        break;
      case 'land':
      case 'hit':
      case 'skim':
      case 'sink':
      case 'float':
      case 'hop':
        renderer.impact?.(ev);
        break;
      case 'gesture':
        renderer.gesture?.(ev);
        break;
      case 'poi': {
        const p = ev.poi;
        if (ev.full) {
          renderer.pulse(p.type);
          renderer.ripple(p.x + 0.5, p.y + 0.5, game.state.t, 'magenta');
          const art = ARTEFACT_NAMES[p.type];
          const sub = ev.inChain
            ? fmt(ev.keysSounding > 1 ? BANNER.keyWoken.sub : BANNER.keyWoken.first, { n: ev.keysSounding, N: ev.keysTotal, secs: game.state.resonanceSeconds })
            : fmt(BANNER.notKey.sub, { place: p.name || '' });
          say(fmt(BANNER.keyWoken.title, { artefact: art }), { kind: 'artefact', sub, dur: 5, now: true });
        } else {
          renderer.ripple(p.x + 0.5, p.y + 0.5, game.state.t, 'contour');
          say(fmt(BANNER.partial.title, { artefact: ARTEFACT_NAMES[p.type] }), {
            kind: 'partial', sub: ev.hint || '', sub2: (ev.plain || []).join(' '),
            dur: ev.plain && ev.plain.length ? 8 : 5, now: !ui.messageT || ui.messageKind !== 'artefact',
          });
        }
        if (ev.note) {
          // field note found at a bothy — queued behind the artefact banner
          say(fmt(BANNER.fieldNote, { note: ev.note }), { dur: 7 });
          saveProgress();
        } else saveSoon();   // knowledge (heard / woken / learned) changed
        break;
      }
      case 'bothy-guide':
        say(fmt(BANNER.fieldNote, { note: ev.text }), { dur: 8 });
        saveSoon();
        break;
      case 'survey':
        say(fmt(BANNER.survey.title, { pct: Math.round(100 * SURVEY_KEYS[ev.key - 1]) }), { kind: 'artefact', sub: fmt(BANNER.survey.sub, { n: ev.key, N: ev.of }), dur: 4 });
        break;
      case 'ear-hint':
        say(BANNER.earHint, { dur: 5 });
        break;
      case 'part':
        renderer.part?.(ev);
        saveSoon();                                       // what is broken stays broken
        break;
      case 'power':
        renderer.power?.(ev); if (ev.kind) showT = 0.9;
        break;
      case 'shock':
        renderer.shock?.(ev);
        saveSoon();
        break;
      case 'bothy-near':
        say(BANNER.bothyNear, { dur: 5 });
        break;
      case 'gate-near':
        if (ev.open) say(BANNER.gateOpen, { dur: 5 });
        else if (ev.opening) say(BANNER.gateWait, { dur: 5 });
        else if (game.state.rule === 'blank') say(BANNER.gateSurvey, { dur: 5 });
        else {
          const keys = ev.chain.map((t) => TYPE_LABEL[t] || t.toUpperCase()).join(' \u00b7 ');
          say(fmt(BANNER.gateStone.title, { keys }), { kind: 'artefact', sub: BANNER.gateStone.sub, dur: 6 });
        }
        break;
      case 'chain':
        if (ev.types && ev.types.length >= 2) say(BANNER.together.title, { kind: 'artefact', sub: fmt(BANNER.together.sub, { artefacts: ev.types.map((t) => ARTEFACT_NAMES[t]).join(' \u00b7 ') }), dur: 3.5, now: true });
        break;
      case 'gate-opening': {
        const g = game.world.gate;
        say(BANNER.gateOpening.title, { kind: 'artefact', sub: fmt(BANNER.gateOpening.sub, { name: g.name || '' }), dur: 5 });
        break;
      }
      case 'gate-open': {
        const g = game.world.gate;
        renderer.ripple(g.x + 0.5, g.y + 0.5, game.state.t, 'magenta');
        say(BANNER.gateUnlocks.title, { kind: 'artefact', sub: fmt(BANNER.gateUnlocks.sub, { name: g.name || '' }), dur: 6, now: true });
        break;
      }
      case 'level-complete': {
        saveProgress();
        const idx = game.levelIndex;
        ui.next = LEVELS[idx + 1] ? { name: LEVELS[idx + 1].name, subtitle: LEVELS[idx + 1].subtitle } : null;
        ui.fragmentCount = game.progress.fragments.length;
        // let the cadence ring, then play the record
        recordTimer = RECORD_DELAY;
        break;
      }
      default: break;
    }
  }
}

// ---------------------------------------------------------------- menu actions
function handleActions(actions) {
  for (let a of actions) {
    if (a === 'mute') { toggleSound(); continue; }
    if (a === 'click') { if (ui.screen === 'play' || ui.screen === 'unfold') continue; a = 'confirm'; }
    switch (ui.screen) {
      case 'title':
        if (a === 'confirm') { ui.screen = 'select'; ui.selected = Math.max(0, lastUnlocked()); }
        break;
      case 'select':
        if (a === 'up') ui.selected = (ui.selected + LEVELS.length - 1) % LEVELS.length;
        else if (a === 'down') ui.selected = (ui.selected + 1) % LEVELS.length;
        else if (a === 'confirm' && unlockedIndex(ui.selected)) enterLevel(ui.selected);
        else if (a === 'back' || a === 'pause') ui.screen = 'title';
        break;
      case 'play':
        if (a === 'pause') { ui.screen = 'pause'; ui.selected = 0; }
        else if (a === 'map') ui.screen = 'map';
        else if (a === 'notes') openNotes('play');
        break;
      case 'pause':
        if (a === 'up') ui.selected = (ui.selected + ui.items.length - 1) % ui.items.length;
        else if (a === 'down') ui.selected = (ui.selected + 1) % ui.items.length;
        else if (a === 'pause' || a === 'back') ui.screen = 'play';
        else if (a === 'confirm') {
          const item = pauseItems()[ui.selected]?.id;
          if (item === 'resume') ui.screen = 'play';
          else if (item === 'notes') openNotes('pause');
          else if (item === 'map') ui.screen = 'map';
          else if (item === 'music') switchMusic();
          else if (item === 'tracks') { ui.screen = 'select'; ui.selected = game.levelIndex; }
        }
        break;
      case 'map':
        if (a === 'map' || a === 'back' || a === 'pause' || a === 'confirm') ui.screen = 'play';
        break;
      case 'notes':
        if (a === 'up') ui.scroll = Math.max(0, ui.scroll - 1);
        else if (a === 'down') ui.scroll = Math.min(ui.scroll + 1, Math.max(0, ui.notes.length - 1));
        else if (a === 'notes' || a === 'back' || a === 'pause' || a === 'confirm') ui.screen = 'play';
        break;
      case 'unfold':
        if (a === 'back' || a === 'pause') cancelLoad();
        break;
      case 'record':
        if (a === 'confirm' || a === 'back' || a === 'pause') endRecord();
        break;
      case 'complete':
        if (a === 'confirm') {
          const nxt = game.levelIndex + 1;
          if (nxt < LEVELS.length) enterLevel(nxt);
          else { ui.screen = 'select'; ui.selected = game.levelIndex; }
        } else if (a === 'back' || a === 'pause') { ui.screen = 'select'; ui.selected = game.levelIndex; }
        break;
      default: break;
    }
  }
}

/** The record of the run just finished; after the last track, every sheet in turn. */
function startRecord() {
  if (game.levelIndex === LEVELS.length - 1) {
    for (const l of LEVELS.slice(0, -1)) if (loader.has(l)) primeWorld(l, loader.get(l));   // the closing record draws every sheet
    const routes = game.progress.routes || {};
    show_ = new RecordShow({ album: LEVELS.map((l) => ({ levelId: l.id, route: routes[l.id] || null })) });
  } else {
    // the music says how long the record needs to hear its peak out; without it, the usual length
    let seconds;
    try { seconds = audio?.recordSeconds?.(game.state); } catch (err) { console.error('audio.recordSeconds', err); }
    show_ = new RecordShow({ rec: recorder, seconds });
    prepareAhead(game.levelIndex + 1);
  }
  ui.screen = 'record';
  clearMessages();
  stepRecord(0, false);
}
function stepRecord(dt, skip) {
  let cue = null;
  if (show_.album) { try { cue = audio?.finaleCue?.() ?? null; } catch (err) { console.error('audio.finaleCue', err); } }
  const r = show_.update(dt, skip, cue);
  ui.record = r.ui;
  playbackNow = r.playback;
  if (r.done) endRecord();
}
function endRecord() {
  show_ = null; playbackNow = null;
  ui.screen = 'complete';
}

function openNotes() {
  ui.notes = game.progress.notes.slice();   // empty: the notes screen shows its own empty state
  ui.scroll = 0;
  ui.screen = 'notes';
}

/** Where the needle goes down: the first open track not yet finished, else the last open one. */
function lastUnlocked() {
  const { unlocked, completed } = game.progress;
  const next = LEVELS.findIndex((l) => unlocked.includes(l.id) && !completed.includes(l.id));
  if (next >= 0) return next;
  let last = 0;
  LEVELS.forEach((l, i) => { if (unlocked.includes(l.id)) last = i; });
  return last;
}

let touchSeen = false;
window.addEventListener('touchstart', () => { touchSeen = true; }, { passive: true, once: true });

// ---------------------------------------------------------------- loop
/** Beat phase (0..1) `ago` seconds before the audio clock's reading: the sim runs a little behind it. */
function beatAt(clock, ago) {
  const p = clock.phase - (ago * clock.bpm) / 60;
  return Number.isFinite(p) ? ((p % 1) + 1) % 1 : null;
}
/**
 * The slingshot. The pull is read against the view as it was when the stone was grabbed, and the view then swings round to
 * look along the shot, so the pull never has to be corrected for the turning. Straight back throws straight ahead.
 */
const DRAW_TIME = 0.22;        // how fast the world runs while a moving stone is held
let aimT = -1, aimPath = []; let aim = null, shot = null, slow = 1, showT = 0;
function readSling() {
  const s = input.sling();
  if (ui.screen !== 'play' || !game.state) { aim = null; shot = null; return; }
  if (!s.down && !s.fired) { aim = null; return; }
  if (!aim) aim = { yaw0: renderer.yaw };
  const yaw = aim.yaw0 + Math.atan2(-s.x, s.y), power = Math.min(1, Math.hypot(s.x, s.y));
  aim.hx = Math.sin(yaw); aim.hy = -Math.cos(yaw); aim.yaw = yaw; aim.power = power;
  if (s.fired) { shot = { hx: aim.hx, hy: aim.hy, power }; aim = null; }
}
/** a lean is given on the screen; the stone is told it on the map, whichever way the view is turned */
const byView = (i) => ((i.x || i.y) ? { ...i, ...renderer.lean(i.x, i.y) } : i);

function frame(now) {
  requestAnimationFrame(frame);
  const dtReal = lastFrame == null ? STEP : Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  ui.time += dtReal;

  handleActions(input.consume());
  readSling();
  if (aim && !(ui.time - aimT < 0.03)) { aimT = ui.time; aimPath = game.foresee(aim.hx, aim.hy, aim.power, 2.4); }
  if (aim) aim.path = aimPath; ui.aim = aim;
  ui.mood = audio && audio.mood ? audio.mood() : null;
  ui.clock = audio && typeof audio.clock === 'function' ? audio.clock() : null;   // beat phase for the sim and the renderer

  const playing = ui.screen === 'play' || ui.screen === 'complete';
  if (playing && game.state) {
    showT = Math.max(0, showT - dtReal);          // a stone just changed: a breath of slow time to see what it did
    slow += ((showT > 0 ? 0.35 : aim && game.player.speed > 0.6 && !game.player.airborne ? DRAW_TIME : 1) - slow) * Math.min(1, dtReal * 14);
    accumulator += dtReal * SPEED * slow;
    let steps = 0;
    const maxSteps = 8 * SPEED;
    while (accumulator >= STEP && steps < maxSteps) {
      const held = autopilot && !autopilot.done ? autopilot.input(game.state) : byView(input.state());
      let inp = ui.screen === 'complete' ? null : held;
      if (inp && ui.clock) inp = { ...inp, beat: beatAt(ui.clock, accumulator - STEP) };
      if (inp && (aim || shot)) inp = { ...inp, draw: aim, fire: shot };
      shot = null;
      game.step(inp, STEP);
      if (recorder && !recorder.closed) {
        recorder.push(game.state);
        if (recorder.closed) { (game.progress.routes || (game.progress.routes = {}))[game.level.id] = compactRoute(recorder); saveProgress(); }
      }
      if (game.state.events.length) {
        handleEvents(game.state.events);
        for (const e of game.state.events) pendingEvents.push(e);
      }
      accumulator -= STEP;
      steps++;
    }
    if (steps >= maxSteps) accumulator = 0;
  }

  if (recordTimer > 0 && ui.screen === 'play') {
    recordTimer -= dtReal * SPEED;
    if (recordTimer <= 0) startRecord();
  }
  // a fresh press of hop skips the record, as ENTER does
  const hopIs = ui.screen === 'record' && input.state().hop;
  if (show_ && ui.screen === 'record') stepRecord(dtReal, hopIs && !hopWas && show_.t > 0.6);
  hopWas = hopIs;

  const menus = ui.screen === 'title' || ui.screen === 'select';
  loader.setBackground(menus || ui.screen === 'record' || ui.screen === 'complete' || ui.screen === 'unfold');
  if (menus) idleWarm(dtReal);
  else if (ui.screen === 'record' || ui.screen === 'complete') stepAhead();

  if (ui.messageT > 0) ui.messageT = Math.max(0, ui.messageT - dtReal);
  if (ui.messageT <= 0 && messageQueue.length && ui.screen === 'play') show(messageQueue.shift());
  if (game.state) sayTip();

  syncSound(dtReal);
  // a suspended record is not fed: its clock stands still, and voices would pile up to burst out on resume
  const waiting = soundHeld() && audioCtx?.state !== 'running';
  if (audio && !waiting && game.state && ui.screen !== 'title' && ui.screen !== 'select' && ui.screen !== 'unfold') {
    const evs = pendingEvents;
    pendingEvents = [];
    const heard = Object.assign({}, game.state, { events: playbackNow ? [] : evs });
    if (playbackNow) heard.playback = playbackNow;
    try { audio.update(heard); }
    catch (err) { console.error('audio.update', err); }
  } else if (!waiting) {
    pendingEvents.length = 0;
  }

  ui.levels = LEVELS;
  if (ui.screen === 'pause') ui.items = pauseItems().map((it) => it.label);
  ui.touch = input.touch;
  ui.touchVisible = touchSeen;
  ui.unlocked = game.progress.unlocked;
  ui.completed = game.progress.completed;
  ui.progress = game.progress;
  renderer.draw(ui.screen === 'title' || ui.screen === 'select' || ui.screen === 'unfold' ? null : game.state, ui);
  explainSilence(dtReal);
  if (soundLineT > 0) { soundLineT -= dtReal; drawSoundLine(); }
}

// ---------------------------------------------------------------- boot
if (params.has('level')) {
  const n = Math.max(0, Math.min(LEVELS.length - 1, parseInt(params.get('level'), 10) || 0));
  for (let i = 0; i <= n; i++) if (!game.progress.unlocked.includes(LEVELS[i].id)) game.progress.unlocked.push(LEVELS[i].id);
  enterLevel(n);
}

window.addEventListener('blur', () => { away = true; if (ui.screen === 'play') ui.screen = 'pause'; });
window.addEventListener('focus', () => { away = false; });
document.addEventListener('visibilitychange', () => {
  if (!audioCtx) return;
  // frames stop in a hidden tab, so it is held at once; coming back it fades up, unless the pause screen is still up
  if (document.hidden) { fade = 0; sendVolume(); suspendAudio(); }
  else if (!soundHeld()) resumeAudio();
});

window.__contours = { game, get audio() { return audio; }, get audioReady() { return audioStarting; }, renderer, ui, enterLevel, startAudio };
requestAnimationFrame(frame);
