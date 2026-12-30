/**
 * Plays a glen: its bed (a patch from the desk, run on the same modules the desk uses) and the track over it, both led
 * by the stone. No Web Audio here: the worklet and the offline renderer both call feed(), event() and process().
 *
 *   form    which places are awake decides the stage; a stage is a list of four-bar scenes with real holes in it
 *   edits   waking a place catches the last beat and chops it finer and finer until it is a tone; the new stage lands on the bar
 *   places  each is made of something: water, struck stone, a wooden house, a cliff, falling water, a hill. Leave one with three or
 *           more of its parts struck and what you played goes on sounding, on the beat, for the rest of the track
 *   rouse   it begins almost out of hearing, through the ground, and comes up in half a minute, sooner if the stone is worked
 *   odd     every few bars, and sooner after a hard landing, something goes wrong: the tape stops, runs backwards, drags at half
 *           speed; the key falls; the bits fall out; the drums run up into a tone; or it all goes, but for one owl
 *   sling   drawn back and kept there, the last moment is taken hold of and slowly wound tighter until it is a note; let go, it breaks.
 *           A quick pull leaves the music alone (WIND)
 *   power   the stone has changed, so the whole mix goes through ../power.js
 *   stone   speed opens and thins the playing, the air takes the floor away, landing gives it back, the gulf bends everything
 */
import { Power } from '../power.js';
import { Rack } from '../../../desk/rack.js';
import { Plucks, Kit, Choir, Cry, Strings, Line, Hall, Tape, Beast, dice, clamp, tanh, hz } from './voices.js';

const LAYERS = ['bed', 'choir', 'str', 'tune', 'bass', 'rope', 'kit', 'pluck', 'grit', 'hush', 'dry', 'maul', 'iron', 'beast'];
const GAIN = { bed: 0.5, choir: 0.62, str: 0.2, tune: 0.25, bass: 0.46, rope: 0.24, kit: 0.42, pluck: 0.17, hall: 0.5, tape: 0.55, beast: 1.7, iron: 0.27 };
/** what waking a place does to the machine, by what the place is */
const DOES = { bothy: 'void', waterfall: 'drag', crag: 'back', stone: 'fall', trig: 'stop', summit: 'swarm', lochan: 'bits', cairn: 'run' };
/** drawing back: s before the music is touched, and s from there to fully wound */
export const WIND = { after: 0.8, over: 2.4 };
const ODD = ['stop', 'back', 'drag', 'void', 'fall', 'bits', 'run', 'swarm'];
const LOUD = { bare: 0.74, water: 0.95, stone: 0.95, rise: 0.8, peak: 1.25, record: 1.25, after: 0.9 };
const N = 128;

/** a hard landing does not bring the next odd event on within six seconds of the last */
const sr6 = (p) => p.sr * 6;

export class Performer {
  /** stock: the bed is one of the desk's own patches, played exactly as it stands there: no recording fed to its grains, no cable added */
  constructor(sr, { track, bed, beds = {}, stock = false, sample = null, seed = 1, solo = null }) {
    this.sr = sr; track = this.track = { bedCables: [], answer: [], iron: 'X......', odd: ODD, ...track }; this.G = { ...GAIN, ...track.gain }; this.beds = beds; this.bedName = null; this.rnd = dice(seed * 2654435761 + 97); this.solo = solo;
    this.rack = new Rack(sr); this.rack.patch({ knobs: bed.knobs, cables: [...bed.cables, ...track.bedCables] }, true); this.rack.sample = stock ? null : sample; this.rack.sync = true; this.lastTick = 0; this.tick = 0;
    this.plucks = new Plucks(sr); this.kit = new Kit(sr, this.rnd); this.choir = new Choir(sr, this.rnd, sample, track.owl); this.cry = new Cry(sr, sample); this.strings = new Strings(sr, this.rnd);
    this.bass = new Line(sr, { folded: true, hall: 0.02 }); this.rope = new Line(sr, { hall: 0.12, tape: 0.35 }); this.beast = new Beast(sr, this.rnd); this.hall = new Hall(sr); this.tape = new Tape(sr);
    const buf = () => new Float64Array(N); this.B = { l: buf(), r: buf(), hl: buf(), hr: buf(), tl: buf(), tr: buf() }; this.D = { l: buf(), r: buf(), hl: this.B.hl, hr: this.B.hr, tl: this.B.tl, tr: this.B.tr }; this.bl = buf(); this.br = buf(); this.ol = buf(); this.or = buf();
    this.ring = [new Float64Array(sr * 4 | 0), new Float64Array(sr * 4 | 0)]; this.rw = 0; this.edit = null;
    this.warp = [new Float64Array(8192), new Float64Array(8192)]; this.ww = 0; this.wp = 0;
    this.w = Object.fromEntries(LAYERS.map((k) => [k, 0])); this.w.bed = 0.0; this.to = { ...this.w, bed: 1 };
    this.six = 60 / track.bpm / 4 * sr; this.left = 0; this.n = -1; this.barAt = 0; this.t = 0; this.origin = 0;
    this.woken = new Set(); this.extra = new Set(); this.stage = 'bare'; this.queued = null; this.cycle = 0; this.sceneName = ''; this.scene = {}; this.chord = track.chords.plain[0];
    this.land = { height: 0, slope: 0, speed: 0, ground: 0, gulf: 0, air: 0 }; this.drive = 0; this.still = 0; this.air = 0; this.gulf = 0; this.slope = 0; this.open = -1; this.duck = 0; this.gain = 1; this.hp = [0, 0, 0, 0]; this.dc = [0, 0]; this.cut = 1; this.cutTo = 1; this.log = []; this.fade = 1;
    this.rouse = track.plainStart ? 1 : 0; this.lp = [0, 0, 0, 0]; this.visit = null; this.loops = []; this.spot = 0; this.odd = null; this.oddAt = 3; this.oddLast = []; this.shift = 0; this.shiftTo = 0; this.mute = 1; this.muted = 0; this.chop = 0; this.aloft = 0; this.wound = null; this.pullv = 0; this.held = 0; this.power = new Power(sr, { bpm: track.bpm, hz: hz(this.chord.bass), seed });
    this.pickScene(0); this.w.bed = 1; this.w.maul = this.to.maul; this.until = this.scene.bars || 4;
  }

  // ---- what the game says
  feed(land) { this.land = land; this.power.set(land.power || null); this.rack.land = { height: land.height, slope: land.slope, speed: land.speed, ground: land.ground, gulf: land.gulf, air: land.air }; }
  /** awake: chain types and other places already woken; used when the glen is joined part way through */
  join({ keys = [], others = [], open = false, done = false }) { for (const k of keys) this.woken.add(k); for (const o of others) this.extra.add(o); this.rouse = 1; this.enter(done ? 'after' : open ? 'peak' : this.formStage()); }
  event(name, d = {}) {
    if (name === 'contour') { this.rack.gate('contour', d.v ?? 0.6); if (d.major) this.toll(); }
    else if (name === 'knock') { this.rack.gate('knock', d.v ?? 0.5); this.knock(d.v ?? 0.5); }
    else if (name === 'land') { this.rack.gate('knock', d.v ?? 0.5); if ((d.v ?? 0) > 0.42) { if (d.v > 0.62 && this.stage !== 'bare' && !(this.track.oddEvery && this.t < (this.oddT || 0) + sr6(this))) this.oddAt = Math.min(this.oddAt, this.n + 8); this.kit.hit('kick', { amp: (this.stage === 'bare' ? 0.62 : 0.6) * (0.5 + 0.5 * d.v), tone: 0.72, dec: 2.6, hall: 0.35 }); this.air = 0; } }
    else if (name === 'sling') this.loose(d);
    else if (name === 'shock') { this.power.shock(d.v, d.kind, d.n); this.chop = 1; if (d.v > 0.6 && !(this.track.oddEvery && this.t < (this.oddT || 0) + sr6(this))) this.oddAt = Math.min(this.oddAt, this.n + 8); }
    else if (name === 'skim') this.plucks.play({ f: hz(this.chord.pad[(d.n || 0) % 4] + 12), amp: 0.4, dec: 0.25, index: 0.35, ratio: 3.01, fold: 0.1, pan: this.rnd() - 0.5, hall: 0.5, tape: 0.9 });
    else if (name === 'gesture') this.plucks.play({ f: hz(this.chord.pad[Math.min(3, d.n || 0)] + 12), amp: 0.3 + 0.1 * (d.n || 0), dec: 0.9, index: 0.12, ratio: 2.76, fold: 0.05, hall: 0.9, tape: 0.3 });
    else if (name === 'part') this.part(d);
    else if (name === 'enter') this.visit = { id: d.id, form: d.form, notes: [] };
    else if (name === 'leave') this.leave(d);
    else if (name === 'wake') this.wake(d);
    else if (name === 'opening') { this.open = 0; this.openFor = d.seconds || 18; this.enterAtBar('rise'); }
    else if (name === 'open') { this.open = -1; this.n = -1; this.left = 0; this.barAt = this.t; this.edit = null; this.cutTo = 1; this.cut = 1; this.enter('peak'); this.origin = this.t; this.slam(1); this.rephased = true; }
    else if (name === 'complete') { this.done = true; if (this.t - this.origin < this.six * 48) { this.stage = 'record'; } else this.enterAtBar('record'); }
    else if (name === 'end') this.runOut();
  }
  /** let go */
  loose({ v = 0.5 }) {
    const wound = this.wound ? this.wound.deep : 0; this.wound = null; this.held = 0; if (wound > 0.5) this.slam(0.75 * wound * v); this.snap(); this.rouse = Math.min(0.8, this.rouse + 0.05 * v) > this.rouse ? this.rouse + 0.05 * v : this.rouse; if (v < 0.16) { this.kit.hit('tick', { amp: 0.25, tone: 0.5, dec: 4, hall: 0.4 }); return; } const bare = this.stage === 'bare';
    this.kit.hit('kick', { amp: 0.35 + 0.6 * v, tone: 0.62 + 0.2 * v, dec: 2 + 2.5 * v, hall: 0.45 }); this.kit.hit('snare', { amp: 0.12 + 0.34 * v, tone: 0.32, dec: 4 + 5 * v, hall: 0.7, tape: 0.3 });
    if (v > 0.45 && this.t > (this.noRoar || 0)) { this.noRoar = this.t + this.sr * (bare ? 5 : 11); this.beast.roar(hz(this.chord.bass), (bare ? 0.75 : 0.45) * v, 0.5 + v, hz(this.chord.bass + 14)); }
    this.chop = 1;
  }
  /** what the player does is always heard: a strike pulls the machine out of whatever it had fallen into */
  snap() { if (this.odd && this.odd.mode !== 'bits') this.odd.n = Math.min(this.odd.n, this.odd.t + 180); if (this.edit && !this.queued) this.edit = null; if (this.muted && this.stage !== 'bare') { this.muted = 0; this.mute = 1; this.after = null; } }
  note(k, up = 1) { const p = this.chord.pad; return p[((k % 4) + 4) % 4] + 12 * (up + ((k >> 2) % 2)); }
  /** one part of a place, struck. The same call plays it again in the loop it leaves behind, further off */
  part(d, again = 0) {
    const { form, what } = d, v = clamp(d.v ?? 0.4, 0.15, 1), a = again || 0.55 + 0.6 * v, k = d.note || 0, pan = again ? (k % 5) / 2.5 - 0.8 : this.rnd() * 0.8 - 0.4, far = again ? 0.9 : 0.35, K = (kind, o) => this.kit.hit(kind, { pan, hall: far, ...o, amp: (o.amp ?? 0.5) * a }), P = (o) => this.plucks.play({ pan, hall: far, ...o, amp: (o.amp ?? 0.5) * a });
    if (!again && what !== 'dyke') { if (!d.chain) this.snap(); this.spot = 1; if (!this.visit || this.visit.id !== d.id) this.visit = { id: d.id, form, notes: [] }; if (this.visit.notes.length < 12) this.visit.notes.push({ t: this.t, d: { ...d } }); }
    const m = this.note(k), f = hz(m), own = (this.track.places || {})[d.id];
    if (own === 'whirl') { P({ f: f * 0.5, to: f, amp: 0.5, dec: 1.4, hold: 0.1, index: 0.55, ratio: 1.002, fold: 0.7, tape: 0.9 }); if (!again) this.cry.play(this.track.owl.cries.chatter, { rate: 0.35 + 0.08 * k, amp: 0.4 * a, tape: 0.9 }); }
    else if (what === 'dyke') { this.spot = Math.max(this.spot, 0.5); K('snare', { amp: 0.42, tone: 0.34 + 0.03 * k, dec: 0.8, hall: 0.12 }); K('tick', { amp: 0.4, tone: 0.3, dec: 2 }); P({ f: hz(this.note(k % 8)) * 0.5, amp: 0.5, dec: 0.2, index: 0.6, ratio: 1.71, fold: 0.4, hall: 0.2, tape: 0.35 }); if (!d.chain) K('kick', { amp: 0.7, tone: 0.9, dec: 1.4 }); }
    else if (what === 'lochan') { P({ f: f * 1.5, to: f, amp: 0.8, dec: 0.5, index: 0.1, ratio: 2, fold: 0, tape: 0.95, hall: 0.6 }); P({ f: f * 3.02, to: f * 2, amp: 0.16, dec: 0.16, index: 0.5, ratio: 3.7, fold: 0, tape: 0.6, at: this.six * 0.5 }); }
    else if (what === 'cairn') { K('metal', { amp: 0.6, tone: 0.5 * f / 220, dec: d.thrown ? 1.5 : 3.2 }); K('snare', { amp: 0.55, tone: 0.42, dec: 1.2 }); P({ f: f * 0.5, amp: 0.5, dec: 0.28, index: 0.75, ratio: 2.76, fold: 0.5 }); if (d.broke && !again) this.roll(6, 0.07, 0.3 * a, 1.16, 0.4); }
    else if (what === 'stone') { P({ f, amp: 0.66, dec: 2.2, index: 0.34, ratio: 2.756, fold: 0.12, hall: 0.8 }); P({ f: f * 2.74, amp: 0.2, dec: 0.9, index: 0.12, ratio: 1.97, fold: 0, hall: 0.8 }); K('tick', { amp: 0.6, tone: 0.35, dec: 2 }); }
    else if (what === 'bothy') { if (d.kind === 'door') { this.beast.roar(hz(this.chord.bass), 0.7 * a, 0.5, hz(this.chord.bass + 9)); K('kick', { amp: 0.8, tone: 1.4, dec: 1, hall: 0.02 }); } else { K('snare', { amp: 1, tone: 0.28, dec: 1.4, hall: 0.03 }); P({ f: f * 0.5, amp: 1.15, dec: 0.13, index: 0.9, ratio: 1.41, fold: 0.6, hall: 0.03 }); } }
    else if (what === 'waterfall') { for (let i = 0; i < 4; i++) P({ f: hz(this.note(k + 6 - i)), to: hz(this.note(k + 5 - i)), amp: 0.42 - 0.06 * i, dec: 0.3, index: 0.2, ratio: 3.01, fold: 0.1, tape: 0.5, at: i * this.six * 0.5 }); K('snare', { amp: 0.2, tone: 2.2, dec: 7, hall: 0.8 }); }
    else if (what === 'crag') { K('metal', { amp: 0.5, tone: f / 330, dec: 5, hall: 0.6, tape: 0.5 }); K('tick', { amp: 0.9, tone: 0.6, dec: 3 }); for (let i = 1; i < 5; i++) K('metal', { amp: 0.4 / i, tone: f / 330 * (1 + i * 0.12), dec: 1.4, at: i * this.six * 0.75, tape: 0.3 }); }
    else if (what === 'summit') { P({ f: f * 0.5, to: f * 0.75, amp: 0.6, dec: 1.2, hold: 0.15, index: 0.25, ratio: 0.5, fold: 0.45, tape: 0.4, hall: 0.7 }); this.cry.play(this.track.owl.cries.call, { rate: 0.5 * Math.pow(2, k / 12), amp: 0.3 * a, pan, tape: 0.5 }); }
    else P({ f, amp: 0.5, dec: 0.7, index: 0.3, ratio: 1.41, fold: 0.35, hall: 0.6, tape: 0.5 });
    if (d.broke && !again && what !== 'cairn' && what !== 'dyke') { K('kick', { amp: 0.95, tone: 0.55, dec: 4 }); K('metal', { amp: 0.6, tone: 0.21, dec: 6, hall: 0.8 }); this.roll(11, 0.035, 0.42 * a, 1.13, 0.36); }
  }
  /** what was played there, laid on the sixteenths of two bars, goes round from now on. Two places at most: the older gives way */
  leave({ id }) {
    const v = this.visit; this.visit = null; if (!v || v.id !== id || v.notes.length < 3) return; const t0 = v.notes[0].t, span = 32, at = new Map();
    for (const q of v.notes) { let s = Math.round((q.t - t0) / this.six); if (s >= span) s = (s * 3) % span; while (at.has(s)) s = (s + 1) % span; at.set(s, q.d); }
    this.loops = [...this.loops.filter((l) => l.id !== id), { id, at, turn: 0 }].slice(-2); this.log.push([+(this.t / this.sr).toFixed(2), 'loop', id]);
  }
  /** the stage for the number of keys awake (k1, k2 ..), or by which key it was in a glen that names them */
  formStage() { const S = this.track.stages; if (S.k1) { let n = this.woken.size; while (n && !S['k' + n]) n--; return n ? 'k' + n : 'bare'; } const a = this.woken.has('water'), b = this.woken.has('stone'); return b ? 'stone' : a ? 'water' : 'bare'; }
  wake({ key, id, type }) {
    if (key) this.woken.add(key); else this.extra.add(id);
    if (this.done || this.open >= 0 || this.stage === 'peak') { this.stutter(0.5, 3); return; }
    this.owl(key ? 'long' : 'fall', key ? 0.5 : 0.75, 0.55);
    this.rouse = Math.max(this.rouse, 0.75); if (key) this.enterAtBar(this.formStage()); else if (this.stage !== 'bare' && this.stage !== 'after' && !this.after && !this.queued) { this.snap(); this.goWrong(DOES[type]); } else this.stutter(0.75, 4);
  }
  /** the gate has shut behind the record: everything is pulled out at once, and the bed is left standing in the room */
  runOut() { if (this.stage === 'after') return; this.stutter(this.six * 4 / this.sr, 5); this.enter('after'); this.owl('fall', 0.5, 0.6); this.ended = this.t; }

  // ---- stages and scenes
  /** grind the last beat finer for two or three beats, leave a gap, and start the new stage from its first bar */
  enterAtBar(stage) { const beat = this.six * 4, wait = beat * 3 - ((Math.max(0, this.n) % 4) * this.six + (this.six - this.left)); this.stutter((wait - this.six) / this.sr, 7, wait); this.queued = { stage, at: this.t + wait }; }
  /** something goes wrong with the machine */
  goWrong(kind) {
    const beat = this.six * 4, T = this.track.owl.cries, left = beat * 4; if (!kind) { const from = this.track.odd.filter((k) => !this.oddLast.includes(k)); kind = from[this.rnd() * from.length | 0]; }
    this.oddT = this.t; this.oddLast = [...this.oddLast, kind].slice(-Math.min(4, Math.ceil(this.track.odd.length / 2))); this.log.push([+(this.t / this.sr).toFixed(2), 'odd', kind]); const tape = (mode, n, back) => { this.odd = { mode, n: Math.floor(n), t: 0, p: 0, start: this.rw - Math.floor(back) + this.ring[0].length * 2 }; };
    if (kind === 'stop') { tape('stop', beat * 3, beat * 1.5); this.after = { at: this.n + 12, do: 'slam' }; }
    else if (kind === 'back') tape('back', beat * 2, 1);
    else if (kind === 'drag') tape('drag', beat * 4, beat * 2);
    else if (kind === 'bits') this.odd = { mode: 'bits', n: Math.floor(left), t: 0, p: 0, a: 0, b: 0 };
    else if (kind === 'void') { this.mute = 0; this.muted = 1; this.cry.play(T.long, { rate: 0.25, amp: 0.7, hall: 0.8, tape: 0.9, at: beat * 1.25 }); this.after = { at: this.n + 14, do: 'back' }; }
    else if (kind === 'fall') { this.shiftTo = [-1, -4, 3, -6][this.rnd() * 4 | 0]; this.beast.roar(hz(this.chord.bass + this.shiftTo), 0.7, 2.4, hz(this.chord.bass + 7)); this.after = { at: this.n + 32, do: 'home' }; }
    else if (kind === 'run') { let at = 0, g = this.six / this.sr; for (let i = 0; at < left / this.sr - 0.12 && i < 90; i++) { if (i % 1 === 0) this.kit.hit('snare', { amp: 0.16 + 0.24 * at / (left / this.sr), at: at * this.sr, tone: 0.6 + 1.5 * at * this.sr / left, dec: 0.35, pan: Math.sin(i * 0.7) * 0.8, hall: 0.15 }); at += g; g = Math.max(0.03, g * 0.955); } this.dropKit = this.n + 16; this.after = { at: this.n + 16, do: 'slam' }; }
    else for (let i = 0; i < 5; i++) this.cry.play(T.chatter, { rate: 0.5 * Math.pow(2, i * 0.55 + (this.rnd() - 0.5) * 0.1), amp: 0.3, pan: i / 2 - 1, tape: 0.9, hall: 0.5, at: i * this.six * 1.5 });
    const E = this.track.oddEvery; if (E) this.oddAt = this.n + Math.max(24, Math.round((E[0] + (E[1] - E[0]) * this.rnd()) * this.sr / this.six / 4) * 4); else this.oddAt = this.n + (this.stage === 'peak' || this.stage === 'record' ? 64 : 40) + 8 * (this.rnd() * 6 | 0);
  }
  /** a stage can bring its own patch: the cables are pulled and put in again elsewhere while the last one rings */
  rewire(stage) { const name = (this.track.beds || {})[stage]; if (!name || name === this.bedName || !this.beds[name]) return; const first = this.bedName === null; this.bedName = name; if (!first || stage !== 'bare') this.rack.patch(this.beds[name]); this.log.push([+(this.t / this.sr).toFixed(2), 'patch', name]); }
  enter(stage) { this.rewire(stage); this.rack.sync = true; if (stage !== 'bare') this.rouse = 1; this.oddAt = Math.min(1e9, stage === 'bare' || stage === 'after' ? 1e9 : this.track.oddEvery ? Math.round(this.track.oddEvery[0] * 0.8 * this.sr / this.six / 4) * 4 : 56); this.shiftTo = 0; this.mute = 1; this.muted = 0; this.after = null; this.odd = null; this.stage = stage; this.cycle = 0; this.queued = null; this.pickScene(0, true); this.until = this.scene.bars || 4; }
  pickScene(i, now) {
    const list = this.track.stages[this.stage]; let name = list[i % list.length];
    const was = this.scene; this.scene = this.track.scenes[name]; this.sceneName = name; for (const k of LAYERS) this.to[k] = this.scene[k] ?? 0;
    if (this.extra.size && this.scene.tune) this.to.rope = Math.max(this.to.rope, 0.22 + 0.08 * this.extra.size);
    this.hardCut = now || (was.kit && !this.scene.kit); if (this.hardCut) for (const k of ['kit', 'bass', 'rope', 'tune']) this.w[k] = this.to[k];
    if (was.kit && !this.scene.kit) { this.cry.play(this.track.owl.cries.fall, { rate: 0.5, amp: 0.4, tape: 0.8 }); }
    this.variation = Math.floor(this.rnd() * 4); this.mutate(i); this.log.push([+(this.t / this.sr).toFixed(2), this.stage, name]);
  }
  /** the shift registers' part: every four bars a few notes and hits are thrown again, and what is thrown is remembered */
  mutate(i) {
    const T = this.track, rnd = this.rnd; if (!this.turn || i === 0) this.turn = T.tune.map(() => 0); this.turn = this.turn.map((v) => (rnd() < 0.2 ? [0, 0, -2, 2, 3, -5, 7][rnd() * 7 | 0] : v));
    const rows = T.kits[this.scene.beat || 'pulse'].map((r) => [...r]); for (let q = 0; i > 0 && q < 1 + i % 3; q++) { const r = rows[rnd() * 3 | 0], a = 1 + (rnd() * 15 | 0), b = 1 + (rnd() * 15 | 0); [r[a], r[b]] = [r[b], r[a]]; } this.rows = rows;
    this.line = T.rope.map((v) => (rnd() < 0.12 * (i % 4) ? T.rope[rnd() * 16 | 0] : v));
  }
  slam(v) { this.kit.hit('kick', { amp: v, tone: 0.8, dec: 4, hall: 0.4 }); this.kit.hit('metal', { amp: 0.5 * v, tone: 0.8, dec: 9, hall: 0.8, tape: 0.3 }); this.plucks.play({ f: hz(this.chord.bass), amp: 0.7 * v, dec: 0.9, index: 0.3, ratio: 0.5, fold: 0.5, hall: 0.4 }); }
  toll() { if (this.stage === 'after' || this.t < (this.noToll || 0)) return; this.noToll = this.t + this.six * (6 + this.rnd() * 14); const m = this.chord.pad[1 + (this.rnd() * 3 | 0)] + 12; this.plucks.play({ f: hz(m), to: hz(m) * 0.985, amp: 0.11, dec: 1.5, index: 0.22, ratio: 3.53, fold: 0, pan: this.rnd() - 0.5, hall: 1, tape: 0.35 }); }
  knock(v) { if (this.stage === 'bare' || this.stage === 'after' || this.w.kit < 0.1) return; if (v > 0.6 && !this.edit && this.t > (this.noEdit || 0)) { this.noEdit = this.t + this.six * 32; this.stutter(this.six * 2 / this.sr, 3); } else this.roll(5 + this.rnd() * 5 | 0, 0.05, v * 0.5); }
  roll(count, gap, amp, bend = 0.9, tone = 1) { let at = 0, g = gap; for (let i = 0; i < count; i++) { this.kit.hit('snare', { amp: amp * (0.55 + 0.45 * i / count), at: at * this.sr, tone: tone * (1 + i * 0.045), dec: 0.5, pan: (i / count - 0.5) * 0.9, hall: 0.12, tape: 0.1 }); at += g; g = Math.max(0.006, g * bend); } }
  stutter(secs, halvings, stop) { this.odd = null; this.wound = null; const len = Math.floor(Math.min(this.six * 4, this.ring[0].length * 0.4)); this.edit = { left: Math.floor(stop ?? secs * this.sr), quiet: Math.floor(stop ? Math.max(0, stop - secs * this.sr) : 0), len, start: (this.rw - len + this.ring[0].length) % this.ring[0].length, p: 0, h: 0, max: halvings, total: secs * this.sr }; }
  owl(name, rate, amp) { this.cry.play(this.track.owl.cries[name], { rate, amp, pan: this.rnd() * 1.2 - 0.6, hall: 1, tape: 0.7 }); }

  // ---- every sixteenth
  step() {
    const T = this.track, n = this.n, s = n & 15, bar = n >> 4, rnd = this.rnd, w = this.w, six = this.six;
    if (this.after && n >= this.after.at) { const d = this.after.do; this.after = null; if (d === 'slam') this.slam(0.85); else if (d === 'home') this.shiftTo = 0; else if (d === 'blow') { this.muted = 0; this.mute = 1; this.rouse = 1; this.slam(1); this.beast.roar(hz(33), 1, 1.8, hz(40)); } else { this.muted = 0; this.mute = 1; this.slam(1); } }
    // the approach: nothing at first but the ground, a voice a long way down, and something with a limp coming nearer. It stops. Then it is here
    if (this.stage === 'bare' && this.rouse < 1) {
      if (n === 28 || n === 100) this.cry.play(T.owl.cries.long, { rate: n === 28 ? 0.25 : 0.375, amp: 0.9, hall: 1, tape: 0.9 });
      if (this.sceneName === 'creep' && bar === this.until - 1 && s === 8) { this.muted = 1; this.mute = 0; this.after = { at: n + 8, do: 'blow' }; }
    }
    for (const l of this.loops) { const d = l.at.get(n & 31); if ((n & 31) === 0) l.turn++; if (d && !this.muted && this.stage !== 'after' && !(l.turn % 4 === 3 && rnd() < 0.5)) this.part(l.turn % 3 === 2 && rnd() < 0.3 ? { ...d, note: (d.note || 0) + 2 } : d, 0.34); }
    if (n >= this.oddAt && s % 4 === 0 && !this.edit && !this.odd && !this.queued && this.open < 0 && !this.after && !this.wound && this.stage !== 'bare' && this.stage !== 'after' && this.stage !== 'rise') this.goWrong();
    // iron: a machine with a limp, five against the bar, hauling the drone up and dropping it
    if (w.iron > 0.05 && !this.muted) { const hit = T.iron[n % T.iron.length]; if (hit !== '.' && (hit !== 'x' || rnd() < 0.75)) { const v = (hit === 'X' ? 1 : hit === 'x' ? 0.5 : 0.3) * w.iron * this.G.iron * (0.8 + 0.4 * rnd()); this.chop = Math.max(this.chop, hit === 'X' ? 1 : 0.6); if (hit === 'X') this.kit.hit('kick', { amp: v * 1.9, tone: 0.6 + 0.12 * rnd(), dec: 3.2, hall: 0.3 }); this.kit.hit(hit === 'o' ? 'tick' : 'metal', { amp: v * 1.2, tone: hit === 'X' ? 0.24 : 0.3 + 0.5 * rnd(), dec: hit === 'o' ? 5 : 3 + 6 * rnd(), pan: rnd() * 1.4 - 0.7, hall: 0.55, tape: rnd() < 0.3 ? 0.9 : 0.1 }); if (rnd() < 0.16) this.roll(5 + rnd() * 9 | 0, 0.04 + 0.05 * rnd(), v * 0.9, 0.8 + 0.3 * rnd(), 0.4); } }
    if (w.beast > 0.05 && s === 0 && !this.muted && (bar & 1) === 0) this.beast.roar(hz(this.chord.bass + (rnd() < 0.3 ? 1 : 0)), w.beast * (0.6 + 0.4 * rnd()), 0.8 + 1.4 * rnd(), hz(this.chord.bass + [0, 5, -5, 12][rnd() * 4 | 0]));
    if (s === 0) { if (bar && bar >= this.until && !this.queued) { this.pickScene(++this.cycle); this.until = bar + (this.scene.bars || 4); if (this.sceneName.startsWith('peak') && this.stage !== 'bare') this.slam(0.9); } const list = T.chords[this.scene.chords || 'plain']; this.shift = this.shiftTo; { const c = list[(bar >> 1) % list.length]; this.chord = this.shift ? { bass: c.bass + this.shift, pad: c.pad.map((x) => x + this.shift) } : c; } this.voice(); }
    this.hole = w.kit > 0.5 && bar === this.until - 1 && s >= 14 && this.stage !== 'rise'; const go = this.still > 1.6 && this.open < 0 && !this.done ? 0 : 1, d = this.open >= 0 || this.stage === 'record' ? 1 : this.drive, late = (s & 1) * six * 0.09;
    // the tune, passed between a struck voice and the owl itself; the answer an octave down
    if (w.tune > 0.05) for (const [list, up, pan] of [[T.tune, 0, -0.25], [T.answer, this.variation & 1 ? 0 : 12, 0.4]]) for (let q = 0; q < list.length; q++) { const [at, m, len] = list[q], second = (bar >> 1) & 1; if (at !== (n & 31) || (list === T.tune ? second && (at < 11 || w.tune < 0.6) : !second)) continue;
      if (rnd() < 0.1 * (1 - d)) continue; const midi = this.fit(m + (list === T.tune ? this.turn[q] : 0)) + up + (this.variation === 3 && at > 20 ? 12 : 0) - (this.stage === 'bare' ? 12 : 0);
      this.plucks.play({ f: hz(midi), amp: this.G.tune * w.tune * (0.75 + 0.25 * rnd()), dec: 0.28 + len * 0.13, hold: len * 0.05, index: 0.07 + 0.2 * d * w.tune, ratio: this.stage === 'peak' ? 1 : 1.41, fold: 0.04 + 0.22 * this.slope, pan, hall: 0.45, tape: this.woken.has('water') || this.stage === 'peak' ? 0.55 : 0.2, at: late });
    }
    if (w.tune > 0.3 && s === 12 && bar % 4 === 3 && rnd() < 0.7) this.cry.play(T.owl.cries[rnd() < 0.5 ? 'call' : 'long'], { rate: [0.5, 1, 1, 1.5][rnd() * 4 | 0], amp: 0.26 * w.tune, pan: rnd() - 0.5 });
    if (w.pluck > 0.05 && rnd() < (0.05 + 0.3 * d) * w.pluck) this.plucks.play({ f: hz(this.chord.pad[rnd() * 4 | 0] + 12 * (1 + (rnd() * 2 | 0))), amp: this.G.pluck * (0.4 + 0.6 * rnd()), dec: 0.12 + 0.5 * rnd(), index: 0.3 * rnd(), ratio: 2.76, fold: 0.1, pan: rnd() * 1.6 - 0.8, hall: 0.7, tape: 0.5, at: late });
    if (w.bass > 0.05) { const c = T.bass[(bar + this.variation) & 3][s]; if (c !== '.' && (go || s === 0)) this.bass.play({ f: hz(this.chord.bass + (c === 'o' ? 12 : 0)), acc: s === 0 ? 1 : 0.65, len: go ? 0.24 : 0.9, slide: c === 'o', at: late }); }
    if (w.rope > 0.05 && go) { const skip = rnd() > 0.45 + 0.5 * d; if (!skip) { const deg = this.line[(n + this.variation * 5) & 15]; this.rope.play({ f: hz(this.fit(this.chord.bass + 12 + deg)), acc: (n * 7 + this.variation) % 5 < 2 ? 1 : 0.35, len: 0.05 + 0.1 * rnd(), slide: rnd() < 0.22, at: late }); } }
    if (w.kit > 0.05 && go && !this.hole && !(this.dropKit > n)) this.beat(s, bar, d, late);
    if (this.open >= 0) this.rising(s);
  }
  /** nearest note the chord allows, so one tune crosses every harmony */
  fit(m) { const pcs = this.chord.pad.map((x) => x % 12).concat(this.chord.bass % 12), ok = this.shift ? pcs : pcs.concat([9, 4]); for (const o of [0, -1, 1, -2, 2]) if (ok.includes((m + o + 120) % 12)) return m + o; return m; }
  voice() { const c = this.chord.pad, lift = this.stage === 'peak' || this.stage === 'record' ? 12 : 0; this.choir.chord([hz(c[0]), hz(c[1] + lift), hz(c[2] + (this.variation & 1 ? 12 : 0)), hz(c[3] + (this.variation & 2 ? 12 : 0) + lift)]); this.strings.chord([hz(c[0] - 12), hz(c[1] - (this.variation & 1 ? 12 : 0)), hz(c[2]), hz(c[3])]); }
  beat(s, bar, d, late) {
    const [K, S, H] = this.rows, rnd = this.rnd, g = this.G.kit * this.w.kit * (0.62 + 0.38 * d), q = this.six, turn = bar % 4 === 3 && s >= 12, hall = this.scene.dry ? 0.02 : 0.1;
    const x = (row) => row[(s + (rnd() < 0.05 ? 1 : 0)) & 15];
    const k = x(K), sn = x(S), h = x(H);
    if (k !== '.' && this.air < 0.5 && !(turn && this.variation === 2)) this.kit.hit('kick', { amp: g * (k === 'K' ? 1.55 : 0.95) * (0.9 + 0.1 * rnd()), at: late });
    if (sn !== '.' && (sn === 'S' || rnd() < 0.35 + 0.55 * d)) {
      if (rnd() < (sn === 'S' ? 0.1 : 0.2) * (0.3 + d) || (turn && s === 12)) this.roll(4 + rnd() * 9 | 0, q / this.sr * [0.5, 0.33, 0.66][rnd() * 3 | 0], g * 0.95, 0.84 + rnd() * 0.14, 0.7 + rnd() * 0.9);
      else this.kit.hit('snare', { amp: g * (sn === 'S' ? 1.25 : 0.4), at: late, tone: 0.9 + 0.2 * rnd(), dec: sn === 'S' ? 1.4 : 0.6, pan: rnd() * 0.3 - 0.15, hall: sn === 'S' ? hall * 2.4 : hall, tape: 0.06 });
    }
    if (h !== '.' && rnd() < 0.4 + 0.6 * d) { const two = rnd() < 0.3 * d; this.kit.hit('tick', { amp: g * (0.3 + 0.3 * rnd()), at: late, tone: 0.8 + 0.4 * rnd(), dec: rnd() < 0.12 ? 5 : 1, pan: rnd() * 1.2 - 0.6, hall }); if (two) this.kit.hit('tick', { amp: g * 0.25, at: late + q / 2, pan: rnd() * 1.2 - 0.6, hall }); }
    if (rnd() < 0.03 + 0.05 * this.slope) this.kit.hit('metal', { amp: g * 0.55, at: late, tone: [0.5, 0.75, 1, 1.5][rnd() * 4 | 0], pan: rnd() * 1.4 - 0.7, hall: 0.5, tape: 0.6 });
  }
  rising(s) { const p = this.open, every = p < 0.35 ? 8 : p < 0.65 ? 4 : p < 0.85 ? 2 : 1; if (p > 0.97) return; if (s % every === 0) { this.kit.hit('snare', { amp: 0.1 + 0.32 * p, tone: 0.6 + 1.1 * p, dec: 0.5, hall: 0.3, pan: this.rnd() * 0.8 - 0.4 }); if (s % 4 === 0) this.kit.hit('kick', { amp: 0.35 + 0.35 * p, hall: 0.05 }); } if (s === 8) this.owl('long', 0.5 + p, 0.2 + 0.35 * p); }

  // ---- sound
  process(L, R, n) { for (let i = 0; i < n; i += N) this.block(L.subarray(i, Math.min(n, i + N)), R.subarray(i, Math.min(n, i + N))); }
  block(L, R) {
    const n = L.length, { sr, w, to, land, B, D } = this, dt = n / sr;
    if (this.queued && this.t >= this.queued.at) { this.edit = null; this.enter(this.queued.stage); this.n = -1; this.left = 0; this.rephased = true; this.slam(0.8); }
    // a patch with a clock of its own is the clock: the stone drives it, and the track goes with it
    const ck = this.rack.by.clock; if (ck.live) { const on = ck.o[1] > 0.5; if (on && !this.tick) { const gap = this.t - this.lastTick; this.lastTick = this.t; if (gap > sr * 0.03 && gap < sr * 0.6) this.six += (gap - this.six) * 0.3; this.n++; this.step(); } this.tick = on; this.left = Math.max(1, this.six - (this.t - this.lastTick)); }
    else { if (this.lastTick) { this.lastTick = 0; this.six = 60 / this.track.bpm / 4 * sr; } this.left -= n; if (this.left <= 0) { this.left += this.six; this.n++; this.step(); } }
    const ease = (v, x, up, down) => v + (x - v) * (1 - Math.exp(-dt / (x > v ? up : down)));
    this.drive = ease(this.drive, clamp((land.speed - 0.06) / 0.55, 0, 1), 0.5, 1.4); this.still = land.speed < 0.02 ? this.still + dt : 0; this.aloft = land.air ? this.aloft + dt : 0; this.air = ease(this.air, land.air * (this.aloft > 0.9 ? 0.4 : 1), 0.12, this.aloft > 0.9 ? 0.6 : 0.05); this.chop *= Math.exp(-dt / 0.42); this.wind(land.pull || 0, dt); this.slope = ease(this.slope, land.slope, 0.2, 0.3); this.gulf = ease(this.gulf, (this.track.warp ?? 1) * Math.pow(clamp((land.gulf - 0.45) / 0.5, 0, 1), 1.4), 0.4, 0.8);
    if (this.open >= 0) { this.open = Math.min(1, this.open + dt / this.openFor); this.cutTo = this.open > 0.975 ? 0 : 1; }
    if (this.rouse < 1) this.rouse = Math.min(this.stage === 'bare' ? 0.82 : 1, Math.max(this.rouse, this.rouse + dt * (0.017 + 0.012 * this.drive))); this.spot *= Math.exp(-dt / 0.28);
    for (const k of LAYERS) w[k] = ease(w[k], to[k], k === 'bed' ? 1.2 : 1.6, k === 'bed' ? 2.5 : 1.1);
    for (const k of ['l', 'r', 'hl', 'hr', 'tl', 'tr']) B[k].fill(0); D.l.fill(0); D.r.fill(0); this.ol.fill(0); this.or.fill(0);
    const on = (k) => !this.solo || this.solo.includes(k), quiet = this.done && this.stage === 'after' ? Math.max(0.45, 1 - (this.t - this.ended) / sr / 40) : 1;
    // the bed, always underneath; it swells when the stone is still and gives way to the kick
    const bl = this.bl.subarray(0, n), br = this.br.subarray(0, n); this.rack.process(bl, br, n); if (w.maul > 0.01) { const m = w.maul, k = 5 + 13 * this.slope + 9 * this.chop + 8 * this.pullv, g = m * 0.52 * Math.min(1, 0.25 + this.rouse) * (0.24 + 0.78 * this.chop); for (let i = 0; i < n; i++) { const a = bl[i] * k, b = br[i] * k; bl[i] = bl[i] * (1 - 0.55 * m) + tanh(Math.sin(a) * 1.6 + a * 0.3) * g; br[i] = br[i] * (1 - 0.55 * m) + tanh(Math.sin(b * 1.04) * 1.6 + b * 0.3) * g; } }
    const duck = (1 - 0.55 * this.duck) * (1 - 0.4 * this.spot), bg = on('bed') ? this.G.bed * w.bed * quiet * (1 + 0.15 * Math.min(1, this.still)) : 0;
    this.duck *= Math.exp(-dt / 0.11); this.kit.duck *= 0.5; if (this.kit.duck > this.duck) this.duck = Math.min(1, this.kit.duck);
    for (let i = 0; i < n; i++) { B.hl[i] += bl[i] * bg * 0.12; B.hr[i] += br[i] * bg * 0.12; }
    const rise = this.open >= 0 ? this.open : 0, breath = 0.75 + 0.25 * Math.sin(this.t / sr * 0.36), grit = clamp(w.grit * 0.7 + this.gulf * 0.8, 0, 1);
    if (on('choir')) this.choir.render(B, n, this.G.choir * w.choir * breath * (1 + rise * 0.6), grit);
    if (on('str')) this.strings.render(B, n, this.G.str * w.str * duck * (1 + rise), 260 + 1500 * this.drive * w.str + 1500 * land.height + 3000 * rise);
    if (on('tune')) this.plucks.render(B, n);
    if (on('bass')) this.bass.render(D, n, this.G.bass * w.bass * (1 - 0.35 * this.duck) * (1 - 0.9 * this.air), 210 + 500 * this.slope + 300 * this.drive, 0.15, 1.5 + this.slope);
    if (on('rope')) this.rope.render(B, n, this.G.rope * w.rope * (0.5 + 0.5 * this.drive + rise * 0.6), 170 + 900 * this.slope + 500 * this.drive + 2600 * rise, 0.74 + 0.16 * this.slope, 2.4);
    if (on('kit')) this.kit.render(D, n);
    if (on('beast')) this.beast.render(B, n, this.G.beast, this.slope * 0.6 + this.pullv);
    if (this.muted) { this.mu = (this.mu ?? 1) * 0.6; } else this.mu = 1; if (this.mu < 1) { const m = this.mu; for (let i = 0; i < n; i++) { B.l[i] *= m; B.r[i] *= m; B.hl[i] *= m; B.hr[i] *= m; B.tl[i] *= m; B.tr[i] *= m; D.l[i] *= m; D.r[i] *= m; bl[i] *= m; br[i] *= m; } }
    if (on('cry')) this.cry.render(B, n);
    const O = this.ol, P = this.or; this.tape.render(B.tl, B.tr, O, P, B.hl, B.hr, n, 60 / this.track.bpm * (this.variation & 1 ? 0.75 : 1.5), 0.42 + 0.22 * w.choir * (1 - w.dry), 0.4 + 0.4 * this.gulf, this.air > 0.6);
    for (let i = 0; i < n; i++) { O[i] = O[i] * this.G.tape + bl[i] * bg * duck + B.l[i]; P[i] = P[i] * this.G.tape + br[i] * bg * duck + B.r[i]; }
    const hg = this.G.hall * (1 - 0.7 * w.dry) * (1 + 0.5 * w.hush); for (let i = 0; i < n; i++) { B.hl[i] *= hg; B.hr[i] *= hg; } if (on('hall')) this.hall.render(B.hl, B.hr, O, P, n, 4.5 + 6 * w.hush + 2 * w.choir, 3200 + 2600 * w.hush);
    this.whirl(O, P, n); this.master(O, P, D, L, R, n); this.power.hz = hz(this.chord.bass); this.power.process(L, R, n); this.t += n;
  }
  /** near the whirlpool the whole of the music goes round: a delay line swung faster and further */
  whirl(l, r, n) {
    const { warp, sr } = this, g = Math.max(this.gulf, 0.32 * (1 - this.rouse)), M = 8191; const depth = sr * (0.0004 + 0.0075 * g), rate = 0.25 + 4.2 * g * g;
    for (let i = 0; i < n; i++) { warp[0][this.ww] = l[i]; warp[1][this.ww] = r[i]; this.wp += rate / sr; if (this.wp > 1) this.wp -= 1; const tap = (b, ph) => { const x = this.ww - depth * (1.1 + Math.sin((this.wp + ph) * 6.2832)) - 2 + 16384, k = Math.floor(x), f = x - k; return b[k & M] * (1 - f) + b[(k + 1) & M] * f; }; const a = tap(warp[0], 0), c = tap(warp[1], 0.25), m = 1 - g * 0.35 * (0.5 + 0.5 * Math.sin(this.wp * 12.566)); l[i] = a * m; r[i] = c * m; this.ww = (this.ww + 1) & M; }
  }
  /** drawn back: nothing for a while, then take hold of the last moment and wind it in halves, over WIND.over seconds, until it is one turn
   *  of the chord's lowest note. How far it goes is the time held and the strength of the pull together */
  wind(x, dt) {
    this.held = x > 0.16 ? this.held + dt : x === 0 ? 0 : this.held; const deep = clamp((this.held - WIND.after) / WIND.over, 0, 1) * (0.4 + 0.6 * clamp((x - 0.16) / 0.7, 0, 1));
    this.pullv += ((x > 0.16 ? x * deep : 0) - this.pullv) * 0.06; if (x <= 0.16 || this.held < WIND.after) { if (x === 0) this.wound = null; return; }
    if (!this.wound && !this.edit && !this.odd) this.wound = { end: this.rw - 1 + this.ring[0].length * 2, p: 0, g: 0, h: 16, deep: 0 }; const W = this.wound; if (W) { W.deep = deep; W.want = 2 ** Math.round(4 * (1 - deep)); W.one = this.sr / hz(this.chord.bass); }
  }
  master(l, r, D, L, R, n) {
    const lv = this.loud = (this.loud ?? 0.9) + ((this.stage === 'bare' && this.track.plainStart ? 1.05 : LOUD[this.stage] ?? 1) * (this.scene.lv ?? 1) - (this.loud ?? 0.9)) * (this.hardCut ? 0.2 : 0.01); const { sr, ring, lp } = this, Z = ring[0].length, up = this.rouse, near = up >= 1 ? 1 : 0.42 + 0.58 * up * up, lc = up >= 1 ? 1 : 1 - Math.exp(-6.2832 * 380 * 2 ** (up * 5.4) / sr), hc = 1 - Math.exp(-6.2832 * (25 + 420 * this.air * this.air + 260 * Math.max(0, this.open) ** 2) / sr), cc = 1 - Math.exp(-1 / (sr * 0.004));
    for (let i = 0; i < n; i++) {
      let a = (l[i] + tanh(D.l[i] * 1.25) * 0.9) * lv, b = (r[i] + tanh(D.r[i] * 1.25) * 0.9) * lv; this.hp[0] += (a - this.hp[0]) * hc; this.hp[1] += (b - this.hp[1]) * hc; a -= this.hp[0]; b -= this.hp[1];
      if (lc < 1) { lp[0] += (a - lp[0]) * lc; lp[1] += (lp[0] - lp[1]) * lc; lp[2] += (b - lp[2]) * lc; lp[3] += (lp[2] - lp[3]) * lc; a = lp[1] * near; b = lp[3] * near; }
      const Q = this.wound, O = this.odd; if (Q) {                       // the wound loop reads only what is already on the ring
        const len = Q.one * Q.h, k = Math.floor(Q.end - len + Q.p) % Z, w0 = Math.min(1, Math.min(Q.p, len - Q.p) / Math.min(120, len * 0.15)); Q.g += (1 - Q.g) * 0.0004; const m = Q.g * Q.deep ** 0.7 * 0.92; if (++Q.p >= len) { Q.p = 0; if (Q.want) Q.h = Q.want; }
        const x = tanh(ring[0][k] * w0 * (1.1 + 1.6 * this.pullv)), y = tanh(ring[1][k] * w0 * (1.1 + 1.6 * this.pullv)); a = a * (1 - 0.8 * m) + x * m; b = b * (1 - 0.8 * m) + y * m;
      } else if (O && !this.edit) {
        const u = O.t / O.n; if (O.mode === 'bits') { const hold = 1 + Math.floor(u * u * 46); if (O.t % hold === 0) { const q = 1 << Math.max(2, Math.round(9 - 7 * u)); O.a = Math.round(a * q) / q; O.b = Math.round(b * q) / q; } a = O.a * (1 - 0.25 * u); b = O.b * (1 - 0.25 * u); } else {
          const k = Math.floor(O.start + O.p), f = O.start + O.p - k, rd = (x) => x[k % Z] * (1 - f) + x[(k + 1) % Z] * f, w0 = Math.min(1, O.t / 200, (O.n - O.t) / 200); a = rd(ring[0]) * w0; b = rd(ring[1]) * w0; const v = O.mode === 'stop' ? Math.max(0, 1 - u * 1.12) : O.mode === 'back' ? -1 : 0.5; O.p += v; if (O.mode === 'stop') { const g = Math.min(1, v * 5); a *= g; b *= g; }
        }
        if (++O.t >= O.n) this.odd = null;
      }
      const e = this.edit; if (!e && (Q || (O && O.mode !== 'bits'))) { /* the ring is being read: leave it be */ } else if (!e) { ring[0][this.rw] = a; ring[1][this.rw] = b; if (++this.rw >= Z) this.rw = 0; } else {
        const k = (e.start + Math.floor(e.p)) % Z, W = Math.min(e.p, e.len - e.p) / Math.min(96, e.len * 0.2), g = Math.min(1, W) * (1 - 0.35 * e.h / 7), wet = e.left > e.quiet ? 1 : 0, bits = 1 << Math.max(4, 12 - e.h); a = wet * Math.round(ring[0][k] * g * bits) / bits + a * 0.1 * (1 - wet); b = wet * Math.round(ring[1][k] * g * bits) / bits + b * 0.1 * (1 - wet);
        if (++e.p >= e.len) { e.p = 0; e.c = (e.c || 0) + 1; const used = e.total - (e.left - e.quiet); if (used > e.total * (1 - Math.pow(0.62, e.h + 1)) && e.h < e.max) { e.h++; e.len = Math.max(sr * 0.0045, e.len * 0.5); } }
        if (--e.left <= 0) this.edit = null; }
      this.cut += (this.cutTo - this.cut) * cc; a *= this.cut; b *= this.cut;
      const pk = Math.max(Math.abs(a), Math.abs(b)), want = pk > 0.82 ? 0.82 / pk : 1; this.gain += (want - this.gain) * (want < this.gain ? 0.03 : 3 / sr); L[i] = tanh(a * this.gain * 1.05) * 0.93; R[i] = tanh(b * this.gain * 1.05) * 0.93;
    }
  }
  /** how wild it is now, 0 to 1, and what is going wrong with it: the picture follows this */
  get mood() { const s = this.scene, v = s.storm ?? clamp(0.5 * (s.kit || 0) + 0.3 * (s.maul || 0) + 0.2 * (s.iron || 0) + 0.2 * (s.rope || 0) + 0.15 * (s.bass || 0) - 0.35 * (s.hush || 0), 0, 1); return { storm: this.muted ? 0 : v, odd: this.muted ? 'void' : this.edit ? 'chop' : this.odd ? this.odd.mode : null, open: this.open }; }
  get bpmNow() { return 15 * this.sr / this.six; }
  get beatNow() { return (this.n * this.six + (this.six - this.left)) / (this.six * 4); }
}
