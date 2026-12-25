/**
 * The eight POI instruments (docs/ALBUM.md). Each place is played twice: the gesture itself sounds the instant it happens
 * and follows the player's progress; completing it wins a composed set piece that starts on the next bar, four or eight
 * bars by how hard it was performed, in the chord of the moment and in the track's own orchestration. A miss is the same
 * instrument, dulled.
 */
import { ladder, fold, sliceBar, pc } from './notation.js';

const fm = (patch, vel = 0.5) => ({ voice: 'fm', patch, vel });
const KEYS = { voice: 'keys', vel: 0.6 }, PSG = { voice: 'psg', vel: 0.34 }, STR = { voice: 'strings', vel: 0.55 };

/** who plays each place, track by track: mallet (small notes), lead (the tune), held (sustained), kit (stones), shift (semitones) */
export const ORCHESTRA = Object.freeze({
  corryvreckan: { mallet: fm('glassEP'), lead: fm('glassEP', 0.6), held: STR, warm: fm('glassEP', 0.5), kit: 'dusty', low: 0 },
  cruachan:     { mallet: fm('metalPluck'), lead: fm('brass', 0.5), held: fm('turbine', 0.34), warm: fm('hollowOrgan', 0.4), kit: 'electro', low: 0 },
  lyon:         { mallet: KEYS, lead: KEYS, held: STR, warm: KEYS, kit: 'gabbro', low: -12 },
  rannoch:      { mallet: fm('droplet', 0.44), lead: PSG, held: fm('darkPad', 0.4), warm: fm('glassEP', 0.42), kit: 'broken', low: 0 },
  cairngorm:    { mallet: fm('bell', 0.34), lead: fm('choir', 0.5), held: fm('darkPad', 0.45), warm: fm('choir', 0.45), kit: null, low: -12 },
  coe:          { mallet: PSG, lead: STR, held: STR, warm: fm('reed', 0.42), kit: 'drill', low: 0 },
  cuillin:      { mallet: fm('clank', 0.44), lead: fm('metalPluck', 0.55), held: fm('brass', 0.3), warm: fm('chipLead', 0.34), kit: 'gabbro', low: 0 },
  nevis:        { mallet: fm('stoneMallet'), lead: fm('brass', 0.55), held: fm('choir', 0.45), warm: KEYS, kit: 'dusty', low: 0 },
});

const ARP_SHAPES = [[0, 1, 2, 3, 4, 3, 2, 1], [0, 2, 1, 3, 2, 4, 3, 5], [5, 4, 3, 2, 1, 0, 2, 4], [0, 4, 1, 5, 2, 6, 3, 7]];
const STONES = ['0 . 2r . 4 . 2*2 . 8 . 6 . 10*3 . 14 .', '13 . 5 5 2 . 6r . 9 . 10*2 . 14*4 . . .', '0 . 0 . 6 . 2r 2r 8 . 10 . 2^5 . 2^7 .', '8 . 2*3 . 13 13 6*4 . . . 2r . 14 . 3r .'];

export class Pieces {
  constructor(rig, { log = () => {}, hush = () => {} } = {}) {
    this.rig = rig; this.log = log; this.hush = hush;
    this.seq = null; this.track = null; this.active = []; this.kit = null;
    this.gest = null; this.riser = null; this.cascade = null; this.near = null;
    this.stones = STONES.map(sliceBar);
    this.freezeUntil = 0; this.dullUntil = 0; this.bothyUntilBar = -1; this.lastHit = {};
  }

  setTrack(track, seq) {
    this.riser && this.riser.stop && this.riser.stop(this.rig.ctx.currentTime);
    this.track = track; this.seq = seq; this.active = []; this.gest = null; this.riser = null; this.cascade = null;
    this.bothyUntilBar = -1; this.summitPrimedT = null;
    this.o = ORCHESTRA[track.id] || ORCHESTRA.corryvreckan;
    this.kit = this.o.kit ? this.rig.kit(this.o.kit, track.bpm, 'kitp') : null;
  }

  // ------------------------------------------------------------------ shared material

  chord() { return (this.seq && this.seq.chord) || this.track.chords.main[0]; }
  notes(from = 52, n = 12) { return ladder(this.chord().pad, from, n); }
  root() { return fold(this.chord().bass, 33, 44); }
  /** the fifth the sounding chord can bear over its bass (borrowed chords may sharpen or flatten it) */
  fifth(c = this.chord()) { const sc = c.scale || this.track.scale; return [7, 8, 6].find((d) => sc.includes(pc(c.bass + d))) ?? 0; }
  n(role, part, midi, t, dur, vel, opts) { this.rig.note(role, part, midi, t, dur, vel ?? part.vel, opts); }
  get sd() { return this.seq.sd; }
  grid(t) { return this.seq.nextGrid(t, 1); }

  // ------------------------------------------------------------------ the gesture, as it happens

  gesture(ev, t) {
    if (!this.seq) return;
    const kind = poiKind(ev);
    const n = ev.n ?? Math.max(1, Math.round((ev.progress || 0) * 8));
    const p = Math.max(0, Math.min(1, ev.progress ?? 0));
    this.log({ t, kind: 'gesture', type: kind, n, progress: p });
    const O = this.o, g = this.grid(t + 0.01);
    if (kind === 'trig') {
      // winding up: a note each eighth of the circle, higher and harder, with its echo
      const lad = this.notes(52, 10);
      const m = fold(lad[(n - 1) % lad.length], 52, 76);
      this.n('piece', O.mallet, m, g, this.sd * 2, 0.3 + 0.35 * p);
      this.n('piece2', O.mallet, m, g + this.sd * 3, this.sd * 2, 0.16 + 0.2 * p);
    } else if (kind === 'cairn') this.scatter(t, 3 + Math.round(p * 5), 0.5 + 0.4 * p);
    // on open water each skip has its own event; on ice the gesture is all there is
    else if (kind === 'lochan') { if (!(this.lastHit.skim && t - this.lastHit.skim.t < 0.4)) this.skim({ n }, t); }
    else if (kind === 'waterfall') { if (!this.cascade) this.cascade = { i: 0, next: g, until: t + 3 }; }
    else if (kind === 'bothy') {
      if (p < 0.05 || (this.bothyNoteT && t - this.bothyNoteT < 4)) return;
      this.bothyNoteT = t;
      const c = this.chord();
      this.n('piece', O.warm, fold(c.stab[0], 55, 69), g, this.seq.barDur, 0.34);
    } else if (kind === 'stone') { if (!(this.lastHit.stone && t - this.lastHit.stone.t < 0.3)) this.gong(t, n); }
    else if (kind === 'crag') this.ricochet(t, p || 0.6);
    else if (kind === 'summit') this.prime(t);
  }

  hit(ev, t) {
    if (!this.seq) return false;
    const impact = Math.max(0.15, Math.min(1, ev.impact ?? 0.5));
    const k = ev.kind;
    if (k === 'stone') {
      const h = this.lastHit.stone;
      const n = h && t - h.t < 12 ? h.n + 1 : 1;
      this.lastHit.stone = { t, n };
      this.gong(t, n, impact);
      return true;
    }
    if (k === 'cairn') { this.scatter(t, 3 + Math.round(impact * 5), 0.45 + 0.5 * impact); this.lastHit.cairn = { t }; return true; }
    if (k === 'crag') { this.ricochet(t, impact); this.lastHit.crag = { t }; return true; }
    return false;
  }

  /** stones scatter: one break slice per stone, spreading out as they settle */
  scatter(t, count, vel) {
    if (this.lastHit.scatter && t - this.lastHit.scatter < 0.4) return;
    this.lastHit.scatter = t;
    const rng = this.seq.rng;
    let at = t + 0.005;
    for (let i = 0; i < count; i++) {
      const v = vel * (1 - (i / count) * 0.45);
      if (this.kit) this.rig.slice(this.kit, rng.pick([0, 2, 5, 6, 8, 9, 10, 13, 14]), at, v, { rate: Math.pow(2, rng.int(-5, 5) / 12), dur: 0.09 + i * 0.012, pan: rng.range(-0.7, 0.7), reverse: rng.chance(0.15) });
      else this.n('piece', this.o.mallet, fold(this.notes(45, 6)[i % 6], 45, 64), at, 0.5, v * 0.6, { pan: rng.range(-0.7, 0.7) });
      at += 0.035 + i * 0.011 + rng.range(0, 0.02);
    }
  }

  skim(ev, t) {
    if (!this.seq) return;
    const n = ev.n ?? 1;
    this.lastHit.skim = { t };
    const lad = this.notes(55, 12);
    const m = fold(lad[(n * 1 + 0) % lad.length], 55, 76);
    this.n('piece2', this.o.mallet, m, t + 0.09, this.sd * 3, Math.min(0.85, 0.45 + n * 0.09), { pan: ((n % 2) * 2 - 1) * 0.55 });
    this.n('piece2', this.o.mallet, m, t + 0.09 + this.sd * 3, this.sd * 2, 0.24, { pan: ((n % 2) * -2 + 1) * 0.6 });
    // the water freezes around the note
    if (this.rig.stylus) { this.rig.safe(() => this.rig.stylus.freeze(true, t)); this.freezeUntil = t + 1.2; }
  }

  gong(t, n, impact = 0.7) {
    const depth = Math.min(3, n);
    const root = this.root();
    const m = root + [12, this.fifth(), 0][depth - 1];   // root, the fifth below it, the low root: each hit deeper
    this.rig.note('piece2', fm('gong'), m, t, 3 + depth, Math.min(1, 0.5 + 0.14 * depth + 0.2 * impact));
    this.rig.sub(t, root - (depth > 1 ? 12 : 0), 1.2 + depth * 0.5, 0.45 + 0.12 * depth);
    if (this.kit) this.rig.hit(this.kit, 'rim', t, 0.7);
    this.log({ t, kind: 'gong', n: depth });
  }

  /** the face throws it back: strikes that close up until they are a pitch */
  ricochet(t, impact) {
    if (this.lastHit.ric && t - this.lastHit.ric < 0.5) return;
    this.lastHit.ric = t;
    const beat = this.sd * 4;
    const n = 8 + Math.round(impact * 10);
    if (this.kit) this.rig.hit(this.kit, 'snare', t, 0.45 + 0.4 * impact, { retrig: { n, div: 6, curve: 0.83, pitch: 12 } });
    else this.rig.riser(t, beat, { f0: 600, f1: 3000, gain: 0.2 * impact });
    // gap ~ beat/6 * sum(0.83^k): where the roll ends, the tone takes over
    const rollEnd = t + (beat / 6) * (1 - Math.pow(0.83, n)) / 0.17;
    const m = fold(this.chord().stab[0], 52, 69);
    this.n('piece', this.o.lead, m, rollEnd, this.sd * 5, 0.3 + 0.3 * impact);
  }

  /** the summit's cloud: a riser that either arrives or dies */
  prime(t) {
    if (this.summitPrimedT != null) return;
    this.summitPrimedT = t; this.tickNext = this.grid(t);
    this.riser = this.rig.swell(t, 14, { f0: 180, f1: 8500, peak: 0.1, step: this.sd });
    this.log({ t, kind: 'riser' });
  }

  fizzle(t) {
    if (this.riser && this.riser.stop) this.riser.stop(t);
    this.riser = null; this.summitPrimedT = null;
    this.rig.sub(t, this.root() - 12, 0.6, 0.3);
    this.log({ t, kind: 'fizzle' });
  }

  // ------------------------------------------------------------------ the poi event: a set piece, or the dull version

  fire(ev, t) {
    if (!this.seq) return;
    const poi = ev.poi || {};
    const type = poi.type;
    if (!ev.full) return this.miss(type, t);
    const power = Math.max(0, Math.min(1, ev.power ?? ev.quality ?? 0.7));
    // if the sim sent no gesture or hit for it, it still answers at once
    if (type === 'cairn') this.scatter(t, 4 + Math.round(power * 4), 0.6 + 0.3 * power);
    else if (type === 'crag') this.ricochet(t, 0.5 + 0.5 * power);
    else if (type === 'stone' && !(this.lastHit.stone && t - this.lastHit.stone.t < 2)) this.gong(t, 3, power);
    else if (type === 'bothy') this.n('piece', this.o.warm, fold(this.chord().stab[0], 55, 69), t + 0.02, this.seq.barDur, 0.4);
    else if (type === 'trig') this.n('piece', this.o.mallet, fold(this.notes(64, 1)[0], 60, 76), t + 0.02, this.sd * 4, 0.6);
    else if (type === 'lochan') this.skim({ n: 3 }, t);

    let len = power >= 0.5 ? 8 : 4;
    let start = this.seq.bar + 1;
    let at = this.seq.upcomingBar();
    this.active = this.active.filter((a) => a.type !== type);
    // two places at once never stack: the one playing keeps at least four bars, then hands over. The drop cannot wait:
    // it takes the bar, and whatever was about to play follows it
    const later = [];
    if (type === 'summit') {
      for (const a of this.active) if (a.start + a.len > start) { if (a.start < start) a.len = start - a.start; else later.push(a); }
      this.active = this.active.filter((a) => a.start < start);
    } else {
      const last = this.active.reduce((m, a) => (!m || a.start > m.start ? a : m), null);
      if (last && last.start + last.len > start) {
        const from = Math.max(start, last.start + 4);
        last.len = from - last.start;
        at += (from - start) * this.seq.barDur;
        start = from;
        len = 4;
      }
    }
    // how the place was played: the line that was struck goes into the set piece
    const notes = this.places && poi.id !== undefined ? this.places.visit.get(poi.id) : null;
    const played = notes && notes.length ? { notes: notes.slice(-12), n: new Set(notes).size, form: this.places.formOf(poi.id) } : {};
    this.active.push({ type, start, len, power, at, ...played });
    let tail = start + len;
    for (const a of later) { a.at += (tail - a.start) * this.seq.barDur; a.start = tail; a.len = 4; tail += 4; this.active.push(a); }
    this.log({ t: at, kind: 'piece', type, bars: len, power });
    if (type === 'summit') {
      if (this.riser && this.riser.stop) this.riser.stop(at - this.sd * 4);
      else this.rig.swell(Math.max(t, at - this.sd * 12), this.sd * 8, { f0: 400, f1: 9000, peak: 0.11, step: this.sd });
      this.riser = null; this.summitPrimedT = null;
      // one beat with the floor gone, then everything. Only the turbine track stops dead (one stutter in the album)
      const gap = this.sd * 4, from = Math.max(t + 0.02, at - gap);
      if (this.track.id === 'cruachan') this.hush(from, at);
      else for (const ch of ['drums', 'bass', 'acid']) { this.rig.gate(ch, 0, from); this.rig.gate(ch, 1, at - 0.015); }
      this.log({ t: at - gap, kind: 'drop-gap', until: at, silent: this.track.id === 'cruachan' });
    }
    if (type === 'bothy') { this.bothyFromBar = start - 1; this.bothyUntilBar = start + Math.min(4, len); }
    return undefined;
  }

  miss(type, t) {
    this.log({ t, kind: 'miss', type });
    this.rig.cutoff('piece', 800, t, 0.02);
    this.dullUntil = t + 2.5;
    const g = this.grid(t + 0.01), O = this.o, c = this.chord();
    const low = (i) => fold(c.pad[i % c.pad.length], 45, 57);
    if (type === 'trig') [0, 1, 2].forEach((i) => this.n('piece', O.mallet, low(i), g + i * this.sd * 2, this.sd, 0.3));
    else if (type === 'cairn') { if (this.kit) [0, 3].forEach((s, i) => this.rig.slice(this.kit, i ? 3 : 0, g + s * this.sd, 0.4, { rate: 0.6 })); else this.n('piece', O.mallet, low(0), g, 0.4, 0.3); }
    else if (type === 'lochan') this.n('piece', O.mallet, low(2), g, this.sd * 2, 0.3);
    else if (type === 'waterfall') [3, 2, 1].forEach((i, k) => this.n('piece', O.mallet, low(i), g + k * this.sd, this.sd, 0.26));
    else if (type === 'bothy') this.n('piece', O.warm, low(2), g, this.sd * 6, 0.26);
    else if (type === 'stone') this.rig.sub(g, this.root(), 0.5, 0.35);
    else if (type === 'crag') { if (this.kit) this.rig.hit(this.kit, 'snare', g, 0.4, { retrig: { n: 3, div: 8, curve: 1, pitch: -5 } }); }
    else if (type === 'summit') this.fizzle(t);
    return undefined;
  }

  // ------------------------------------------------------------------ every frame

  update(state, t) {
    if (!this.seq) return;
    const g = state.gesture;
    const p = state.player || {};
    if (this.freezeUntil && t > this.freezeUntil) { this.freezeUntil = 0; if (this.rig.stylus) this.rig.safe(() => this.rig.stylus.freeze(false, t)); }
    if (this.dullUntil && t > this.dullUntil) { this.dullUntil = 0; this.rig.cutoff('piece', 18000, t, 0.1); }

    // bide: at rest by a bothy the band stops and leaves the tune
    const biding = !!(g && g.type === 'bothy' && (g.progress || 0) > 0.08 && (p.speed || 0) < 0.6);
    this.seq.bothy = biding || (this.seq.bar >= (this.bothyFromBar ?? 0) && this.seq.bar < this.bothyUntilBar && (p.speed || 0) < 1.5);

    // falling water: keeps cascading for as long as the stone is in the air
    if (this.cascade) {
      const c = this.cascade;
      if ((c.i > 3 && !p.airborne) || t > c.until) this.cascade = null;
      else while (c.next < t + 0.15) {
        const lad = this.notes(52, 11).filter((m) => m <= 76).reverse();
        const m = lad[c.i % lad.length] - (c.i >= lad.length ? 12 : 0);
        this.n('piece', this.o.mallet, m, c.next, this.sd * 2, Math.max(0.22, 0.62 - c.i * 0.02), { pan: ((c.i % 5) - 2) / 3 });
        c.next += this.sd * 0.75; c.i++;
      }
    }

    // summit
    const primed = !!(g && g.type === 'summit' && g.primed);
    if (primed) this.prime(t);
    if (this.summitPrimedT != null) {
      const age = t - this.summitPrimedT;
      if (age > 14.2 || (!primed && g !== undefined && age > 1.5)) this.fizzle(t);
      else while (this.tickNext < t + 0.15) {
        // a heartbeat that doubles and doubles again
        const div = age < 4 ? 4 : age < 8 ? 2 : age < 11 ? 1 : 0.5;
        if (this.kit) this.rig.hit(this.kit, 'rim', this.tickNext, 0.22 + Math.min(0.4, age * 0.03));
        this.tickNext += this.sd * div;
      }
    }
  }

  // ------------------------------------------------------------------ every bar: set pieces and pre-echo

  onBar(info) {
    this.active = this.active.filter((a) => info.bar < a.start + a.len);
    for (const a of this.active) {
      const i = info.bar - a.start;
      if (i < 0 || i >= a.len) continue;
      this.bars[a.type].call(this, i, info, a);
      if (this.places) this.places.yours(i, info, a);
    }
    if (this.near && info.rel % 2 === 1 && !this.active.length) this.preEcho(info);
  }

  /** near an unplayed place its instrument is already sounding, a long way off */
  preEcho(info) {
    const { type, dist } = this.near;
    const c = Math.max(0, 1 - dist / 25);
    if (c <= 0) return;
    const O = this.o, v = 0.07 + 0.16 * c;
    const lad = ladder(info.chord.pad, 52, 8);
    const note = (step, i, d = 2, part = O.mallet) => info.add(step, (t) => this.n('piece2', part, fold(lad[i], 50, 76), t, info.sd * d, v, { bright: 0.1, pan: 0.4 }));
    if (type === 'trig') [0, 1, 2, 3].forEach((i) => note(8 + i * 2, i));
    else if (type === 'cairn') [8, 11, 14].forEach((s) => info.add(s, (t) => (this.kit ? this.rig.slice(this.kit, s % 16, t, v * 1.4, { rate: 0.75 }) : this.n('piece2', O.mallet, lad[0], t, 0.4, v))));
    else if (type === 'lochan') [[4, 1], [10, 2], [13, 4]].forEach(([s, i]) => note(s, i));
    else if (type === 'waterfall') [5, 4, 3, 2, 1].forEach((i, k) => note(10 + k, i, 1));
    else if (type === 'bothy') note(4, 2, 10, O.warm);
    else if (type === 'stone') info.add(0, (t) => this.rig.note('piece2', fm('gong'), this.root(), t, 3, v * 1.3));
    else if (type === 'crag') info.add(12, (t) => this.kit && this.rig.hit(this.kit, 'ghost', t, v * 1.6, { retrig: { n: 6, div: 10, curve: 0.85, pitch: 7 } }));
    else if (type === 'summit') info.add(0, (t) => this.rig.riser(t, info.barDur, { f0: 200, f1: 1200 + 2500 * c, gain: v * 0.8, ch: 'piece2' }));
  }

  get bars() { return SET_PIECES; }
}

export function poiKind(ev) {
  if (ev.poi && typeof ev.poi === 'object') return ev.poi.type;
  const k = ev.kind;
  return ({ orbit: 'trig', strike: 'cairn', skim: 'lochan', fall: 'waterfall', bide: 'bothy', ring: 'stone', ricochet: 'crag', drop: 'summit' })[k] || k;
}

/** the composed set pieces: (bar index within the piece, bar info, {len, power}) */
export const SET_PIECES = {
  /** orbit: the arpeggiator, fully wound, runs its four shapes and resolves on the chord */
  trig(i, info, a) {
    const lad = ladder(info.chord.pad, 52, 10), shape = ARP_SHAPES[i % 4], O = this.o;
    const env = i === a.len - 1 ? 0.6 : 0.75 + 0.25 * a.power;
    for (let s = 0; s < 16; s++) {
      if (i === a.len - 1 && s > 11) break;
      const m = fold(lad[shape[s % 8]], 52, 76);
      info.add(s, (t) => this.n('piece', O.mallet, m, t, info.sd * 1.4, (s % 4 ? 0.34 : 0.55) * env, { pan: (s % 3 - 1) * 0.4 }));
    }
    if (i % 2 === 0) info.add(0, (t) => this.n('piece2', O.warm, fold(lad[2], 57, 74), t, info.barDur * 0.9, 0.34 * env));
    if (i === a.len - 1) info.add(12, (t) => this.rig.chord('piece', O.held, info.chord.stab, t, info.barDur, 0.45, { attack: 0.02 }));
  },

  /** strike: a break built out of the fallen stones, the root under it */
  cairn(i, info, a) {
    const bar = this.stones[i % 4], O = this.o, root = fold(info.chord.bass, 33, 45);
    for (let s = 0; s < 16; s++) {
      const x = bar[s];
      if (!x || (a.power < 0.4 && s % 4 !== 0)) continue;
      info.add(s, (t) => {
        if (this.kit) {
          const o = { rate: Math.pow(2, x.pitch / 12), reverse: x.reverse, dur: info.sd * 2 };
          if (x.retrig) o.retrig = { n: x.retrig, div: x.retrig * 2, curve: 1, pitch: x.pitch };
          this.rig.slice(this.kit, x.i, t, x.vel * (0.6 + 0.3 * a.power), o);
        } else this.n('piece', O.mallet, fold(ladder(info.chord.pad, 45, 8)[x.i % 8], 45, 67), t, info.sd * 3, x.vel * 0.45, { pan: ((s % 5) - 2) / 3 });
      });
    }
    info.add(0, (t) => this.rig.sub(t, root, info.sd * 6, 0.5 + 0.2 * a.power));
    for (const s of i % 2 ? [6, 12] : [3, 10]) info.add(s, (t) => this.rig.chord('piece', O.lead.voice === 'strings' ? O.warm : O.lead, info.chord.stab, t, info.sd * 1.5, 0.34 + 0.18 * a.power, {}));
  },

  /** skim: the Contour Motif skipping up the water, each hop shorter than the last, over a held chord */
  lochan(i, info, a) {
    const lad = ladder(info.chord.pad, 52, 10), O = this.o;
    const degs = [0, 2, 4, 1, 3];
    const hops = [0, 6, 10, 13, 15];
    hops.forEach((s, k) => {
      const m = fold(lad[degs[k] + (i % 3)], 52, 76);
      info.add(s, (t) => {
        this.n('piece2', O.mallet, m, t, info.sd * (k < 2 ? 4 : 2), (0.62 - k * 0.07) * (0.7 + 0.4 * a.power), { pan: (k % 2 ? 1 : -1) * 0.5 });
        if (i % 2) this.n('piece2', O.mallet, fold(lad[(degs[k] + (i % 3) + 6) % lad.length], 45, 64), t + info.sd * 1.5, info.sd * 2, 0.2);
      });
    });
    if (i % 2 === 0) info.add(0, (t) => this.rig.chord('piece2', O.held, info.chord.pad.slice(1, 4).map((m) => fold(m, 62, 76)), t, info.barDur * 2, 0.26 + 0.12 * a.power, { attack: info.barDur * 0.6 }));
  },

  /** fall: cascades in threes against the four, a splash at the foot of each */
  waterfall(i, info, a) {
    const lad = ladder(info.chord.pad, 50, 11).filter((m) => m <= 76).reverse(), O = this.o;
    for (let s = 0; s < 12; s++) {
      const m = lad[(Math.floor(s / 3) + (s % 3) * 2 + (i % 2)) % lad.length];
      info.add(s, (t) => this.n('piece', O.mallet, m, t, info.sd * 2.2, (0.56 - s * 0.022) * (0.7 + 0.4 * a.power), { pan: ((s % 3) - 1) * 0.5 }));
    }
    info.add(12, (t) => {
      this.rig.sub(t, fold(info.chord.bass, 33, 45), info.sd * 5, 0.42);
      this.rig.riser(t, info.sd * 3.5, { f0: 5000, f1: 300, gain: 0.14 + 0.1 * a.power, ch: 'piece', fall: 0.1 });
    });
  },

  /** bide: the tune alone, close: call then answer on the warm voice over one quiet chord */
  bothy(i, info) {
    if (i >= 4) return;
    const notes = this.seq.themeNotes(i < 2 ? 'call' : 'answer');
    this.seq.playPhraseBar(info, notes, i % 2, { part: this.o.warm, vel: 0.5, role: 'piece' });
    if (i % 2 === 0) info.add(0, (t) => this.rig.chord('piece2', this.o.held, info.chord.pad.slice(0, 3).map((m) => fold(m, 62, 76)), t, info.barDur * 2, 0.2, { attack: 1 }));
  },

  /** ring: the gong going down through the floor, the motif answering from far below */
  stone(i, info, a) {
    const root = fold(info.chord.bass, 33, 44), O = this.o;
    if (i % 2 === 0) info.add(0, (t) => { this.rig.note('piece2', fm('gong'), root + (i % 4 ? this.fifth(info.chord) : 0), t, info.barDur * 1.8, 0.66 + 0.3 * a.power); this.rig.sub(t, root - 12, info.barDur * 0.8, 0.55); });
    if (i === 0) info.add(0, (t) => this.rig.chord('piece2', O.held, [root + 12, root + 12 + this.fifth(info.chord)], t, info.barDur * a.len, 0.3, { attack: info.barDur }));
    const lad = ladder(info.chord.pad, 45, 8);
    if (i % 2 === 1) [[4, 0], [6, 2], [8, 4], [11, 1], [13, 3]].forEach(([s, d]) => info.add(s, (t) => this.n('piece', O.lead.voice === 'psg' ? O.warm : O.lead, fold(lad[d], 45, 62), t, info.sd * 3, 0.34)));
  },

  /** ricochet: the track's own material chopped and thrown, a roll closing into a note at the end of every bar */
  crag(i, info, a) {
    const O = this.o, lad = ladder(info.chord.pad, 52, 8);
    const cuts = [[0, 0], [3, 2], [6, 0], [8, 5], [10, 2]];
    for (const [s, sl] of cuts) info.add(s, (t) => {
      if (this.kit) this.rig.slice(this.kit, (sl + i * 2) % 16, t, 0.6 + 0.25 * a.power, { dur: info.sd * 2, rate: s === 8 && i % 2 ? 1.5 : 1, reverse: s === 6 && i % 3 === 2 });
      else this.n('piece', O.mallet, lad[sl % 8], t, info.sd, 0.4);
    });
    info.add(12, (t) => this.kit && this.rig.hit(this.kit, 'snare', t, 0.7, { retrig: { n: 10 + i, div: 9, curve: 0.86, pitch: 12 } }));
    info.add(14, (t) => this.n('piece', O.lead, fold(lad[(i + 2) % 8], 55, 76), t, info.sd * 2, 0.42 + 0.2 * a.power));
  },

  /** drop: everything, at once */
  summit(i, info, a) {
    const O = this.o, c = info.chord, root = fold(c.bass, 33, 45), v = 0.75 + 0.25 * a.power;
    if (i === 0) info.add(0, (t) => {
      this.rig.sub(t, root - 12, 2.5, 0.9);
      if (this.kit) this.rig.hit(this.kit, 'crash', t, 1);
      this.rig.note('piece2', fm('gong'), root, t, 4, 0.8);
      this.rig.chord('piece', fm('stab'), c.stab.concat(c.pad[1]), t, info.sd * 6, 0.62 * v, {});
      this.log({ t, kind: 'drop' });
    });
    if (this.kit) for (let s = 0; s < 16; s += 2) {
      if (s % 4 === 0) info.add(s, (t) => { this.rig.hit(this.kit, 'kick', t, 0.95 * v); this.rig.duck(0.4, t); });
      if (s === 4 || s === 12) info.add(s, (t) => this.rig.hit(this.kit, 'snare', t, 0.8 * v));
      if (s % 4 === 2) info.add(s, (t) => this.rig.hit(this.kit, 'open', t, 0.6 * v));
    }
    if (i === a.len - 1 && this.kit) info.add(12, (t) => this.rig.hit(this.kit, 'snare', t, 0.8, { retrig: { n: 12, div: 12, curve: 0.92, pitch: 7 } }));
    for (let s = 2; s < 16; s += 2) info.add(s, (t) => this.rig.note('piece', fm('solidBass'), s % 8 === 6 ? root + 12 : root, t, info.sd * 1.6, 0.6 * v));
    for (const s of i % 2 ? [3, 6, 11, 14] : [6, 11]) info.add(s, (t) => this.rig.chord('piece', fm('stab'), c.stab, t, info.sd * 1.2, 0.4 * v, {}));
    const notes = this.seq.themeNotes(Math.floor(i / 4) % 2 ? 'answer' : 'call');
    this.seq.playPhraseBar(info, notes, i % 4, { part: O.lead, vel: 0.62 * v, role: 'piece' });
    if (i % 4 === 0) info.add(0, (t) => this.rig.chord('piece2', STR, [fold(c.stab[0], 64, 76), fold(c.stab[c.stab.length - 1], 64, 76)], t, info.barDur * 4, 0.4 * v, { attack: info.barDur }));
  },
};
