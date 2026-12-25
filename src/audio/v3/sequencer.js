/**
 * The arranger and transport. It owns the 16th-note grid, reads the written material of a track (tracks/<id>.js) bar by
 * bar, and plays it through the rig. Play decides which section it is in, which instruments have joined and how hard the
 * written parts are cut up; it never invents notes outside what is written or the chord of the moment.
 *
 *   - sections change on 4-bar lines (only the run-out may start on any bar line; it restarts the phrase there)
 *   - a section says who sings (lead), who holds, what drums, and may carry a written breakdown (brk: grains alone, then
 *     back with something new), a written noise swell, and the track's one structural surprise
 *   - every 8 bars a new "phrase recipe" (which variant of each part, fills, a stray chord fleck) is drawn from the
 *     session seed, and may not repeat an earlier recipe more than once
 *   - a borrowed chord brings its own scale: bass degrees read it, and tune notes are bent into it
 *   - POI set pieces add their own events into each bar's plan through hooks.onBar
 */
import { melody, drumBar, pc, ladder, nearestPc, fold } from './notation.js';

export const LOOKAHEAD = 0.15;
const SLICE_STEPS = 2;   // a break slice is an eighth

/** scale degree above (or below, for negatives) a root: 1 = root, 5 = fifth, 8 = octave, -2 = one scale step down */
export function degreeNote(root, deg, scale) {
  if (!scale.includes(pc(root))) return root + ({ 1: 0, 3: 7, 5: 7, 7: 7, 8: 12 }[deg] ?? (deg < 0 ? -5 : 0));
  let n = deg > 0 ? deg - 1 : deg + 1;   // steps
  let m = root;
  const dir = Math.sign(n);
  while (n !== 0) { m += dir; if (scale.includes(pc(m))) n -= dir; }
  return m;
}

/** bend a written note into a borrowed chord's scale (nearest, a chord tone for preference) */
export function snap(midi, chord) {
  const sc = chord && chord.scale;
  if (!sc || sc.includes(pc(midi))) return midi;
  const tones = new Set(chord.pad.map(pc));
  for (const d of [1, 2]) {
    const cands = [midi + d, midi - d].filter((m) => sc.includes(pc(m)));
    if (cands.length) return cands.find((m) => tones.has(pc(m))) ?? cands[0];
  }
  return midi;
}

/** the chords a section walks round */
export const loopOf = (track, S) => [].concat(S.chords || 'main').flatMap((n) => track.chords[n]);

export class Sequencer {
  constructor(rig, track, { rng, log = () => {}, hooks = {}, album = null, order = null, nextBpm = null, final = null, ghost = null } = {}) {
    this.rig = rig; this.track = track; this.rng = rng; this.log = log; this.hooks = hooks;
    this.order = order; this.loopCache = new Map();
    this.replaying = false; this.replayFresh = false;
    this.album = album;               // {id: track}: ghosts and cameos come from other tracks
    this.nextBpm = nextBpm;
    this.final = final ?? !!track.final;                  // the last side of the record
    this.ghostId = track.ghost === 'all' ? 'all' : ghost; // the side before this one
    this.form = 0; this.woken = new Set(); this.gateOpen = false; this.complete = false;
    this.energy = 0; this.stillT = 0; this.bothy = false; this.air = false;
    this.playerLeadBar = -9; this.near = null; this.stating = false;
    this.section = null; this.S = null; this.step = 0; this.bar = -1; this.origin = 0; this.tNext = 0; this.plan = null;
    this.bpm = track.bpm; this.history = []; this.recipeN = 0; this.seqCount = 0;
    this.segments = [];               // tempo map for the clock: {t, beat, bpm}
    this.pulse = null; this.silent = false; this.journey = false; this.holding = false; this.finalFrom = null; this.quick = false;
    this.melodyCache = new Map(); this.drumCache = new Map();
    this.bars = 0; this.slip = 0; this.stick = null; this.done = new Set(); this.gates = {}; this.grain = null; this.cut = false;
    this.flat = null;
    // the gate: when it will open (audio time), and what has been heard since it did
    this.openT = null; this.openFrom = null; this.chainLen = 0; this.risen = false; this.left = Infinity;
    this.recording = false; this.recordDone = false; this.completeT = null; this.peakBars = 0;
  }

  get sd() { return 60 / this.bpm / 4; }
  get barDur() { return this.sd * 16; }

  start(t0) {
    this.tNext = t0; this.step = 0; this.bar = -1;
    this.segments = [{ t: t0, beat: 0, bpm: this.bpm }];
  }

  // ------------------------------------------------------------------ the transport

  schedule(now) {
    const until = now + LOOKAHEAD;
    let guard = 0;
    // fallen far behind (hidden tab): move the grid up without playing the past
    while (this.tNext < now - 0.25 && guard++ < 100000) {
      if (this.step % 16 === 0) { this.bar++; }
      this.step++; this.tNext += this.sd;
      this.plan = null;
    }
    while (this.tNext < until && guard++ < 100400) {
      const i = this.step % 16;
      if (i === 0) this.beginBar(this.tNext);
      else if (!this.plan) { this.step++; this.tNext += this.sd; continue; }
      const t = this.tNext + (i % 2 ? (this.track.swing - 0.5) * 2 * this.sd : 0);
      const evs = this.plan[i];
      for (let k = 0; k < evs.length; k++) evs[k](t);
      this.step++; this.tNext += this.sd;
    }
    this.runPulse(until, now);
  }

  /**
   * Put a bar line exactly on `target`, without touching the tempo: the bar under way is cut to a short pickup (its own
   * last few 16ths) and whole bars run from there to the target.
   */
  align(target) {
    const sd = this.sd, K = Math.round((target - this.tNext) / sd);
    if (!Number.isFinite(K) || K < 0) return;
    this.tNext += target - this.tNext - K * sd;
    const lead = K % 16;
    let step = lead === 0 ? Math.ceil(this.step / 16) * 16 : Math.floor(this.step / 16) * 16 + 16 - lead;
    if (lead && !this.plan) step += 16;
    this.step = step;
    const c = this.clock(this.tNext), inBar = (step % 16) / 4;
    this.segments.push({ t: this.tNext, beat: Math.round((c.beat - inBar) / 4) * 4 + inBar, bpm: this.bpm });
    if (this.segments.length > 8) this.segments.shift();
  }

  /** nearest grid time (in steps of `div` 16ths) at or after t */
  nextGrid(t, div = 1) {
    const sd = this.sd;
    const k = Math.ceil((t - this.tNext) / sd - 1e-6);
    let step = this.step + k;
    step = Math.ceil(step / div) * div;
    const tt = this.tNext + (step - this.step) * sd;
    return tt + (((step % 2) + 2) % 2 ? (this.track.swing - 0.5) * 2 * sd : 0);
  }
  /** the 16th nearest to t (either side) */
  nearestGrid(t) { const sd = this.sd; return this.tNext + Math.round((t - this.tNext) / sd) * sd; }
  /** the record is over: the last chord may come (and, having waited, lifts sooner) */
  release() { if (this.holding) { this.holding = false; this.quick = true; this.finalFrom = null; this.lone = 0; this.saidA = false; this.silent = false; } }
  /** the start time of the first bar not yet planned */
  upcomingBar() { return this.tNext + ((16 - (this.step % 16)) % 16) * this.sd; }

  clock(now) {
    let s = this.segments[0] || { t: now, beat: 0, bpm: this.bpm };
    for (const x of this.segments) if (x.t <= now) s = x;
    const beat = Math.max(0, s.beat + ((now - s.t) * s.bpm) / 60);
    return { bpm: s.bpm, beat, phase: beat - Math.floor(beat), bar: Math.floor(beat / 4), section: this.section };
  }

  // ------------------------------------------------------------------ form

  /** the key section reached when the whole chain is awake: what the gate's opening plays */
  lastKey() {
    const keys = Object.keys(this.track.sections).filter((k) => k.startsWith('key')).sort();
    return keys[Math.min(this.chainLen || keys.length, keys.length) - 1];
  }

  /** the chords a section walks round; the finale's passing records go by in the order the album is played */
  loop(S) {
    if (S.form !== 'replay' || !this.order) return loopOf(this.track, S);
    let l = this.loopCache.get(S.chords);
    if (!l) {
      const raw = loopOf(this.track, S), at = (c) => this.order.indexOf(c.cameo);
      const passing = raw.filter((c) => c.cameo).sort((a, b) => at(a) - at(b));
      l = raw.map((c) => (c.cameo ? passing.shift() : c));
      this.loopCache.set(S.chords, l);
    }
    return l;
  }

  /** the last record: the finale from its first bar, under the sheets */
  replay() { this.replaying = true; this.replayFresh = true; this.cues = []; }
  stopReplay() { this.replaying = false; this.replayFresh = false; this.cues = []; }

  /** a part of the finale starting at t: cameo (index 0..6 in playing order), turn, home (chord 0..3), late (the held Bb) */
  cue(t, dur, chord, loop) {
    const part = chord.cameo ? 'cameo' : chord.turn ? 'turn' : chord.tune !== undefined ? 'home' : 'late';
    const index = part === 'cameo' ? loop.filter((c) => c.cameo).indexOf(chord) : part === 'home' ? chord.tune / 2 : 0;
    this.cues.push({ t0: t, t1: t + dur, part, index, levelId: chord.cameo || this.track.id });
  }

  /** where the finale is at audio time `t`, or null outside it */
  cueAt(t) {
    const list = this.cues || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (t < c.t0) continue;
      // (a hair of grace at the end: a null between two parts would tell the screen that the finale is over)
      return t < c.t1 + 0.1 ? { part: c.part, index: c.index, levelId: c.levelId, p: Math.min(1, (t - c.t0) / (c.t1 - c.t0)) } : null;
    }
    return null;
  }

  want(t = this.tNext) {
    if (this.replaying) return 'peak';
    const late = this.openT !== null && t >= this.openT - 0.1;
    if (this.complete) {
      // the record plays over the peak; the run-out waits for the record to end. The last side keeps its own form:
      // its peak holds only until the album record starts
      if (this.final) return this.recording || this.recordDone || t - this.completeT > 3 ? 'runout' : 'peak';
      if (this.recordDone || (!this.recording && t - this.completeT > 8 && this.peakBars >= 8)) return 'runout';
      return 'peak';
    }
    if (this.gateOpen || late) return 'peak';
    if (this.openT !== null) return 'opening';
    if (this.form <= 0) return 'wander';
    const keys = Object.keys(this.track.sections).filter((k) => k.startsWith('key')).sort();
    return keys[Math.min(this.form, keys.length) - 1] || 'wander';
  }

  /** a section's written data; the opening is the last key section, out in the open and held below the peak */
  sectionDef(name) {
    if (name !== 'opening') return this.track.sections[name];
    const key = this.track.sections[this.lastKey()], peak = this.track.sections.peak;
    return { ...key, theme: 'full', stateAt: 0, from: 0, brk: undefined, swell: undefined, trim: Math.min(key.trim || 0, (peak.trim || 0) - 5), ...this.track.openingSet };
  }

  /** who sings in this section, and how high */
  leadPart() { return this.track.parts[(this.S && this.S.lead) || 'theme'] || this.track.parts.theme; }
  part(name, fallback) { return this.track.parts[(this.S && this.S[name]) || fallback]; }

  enter(name, t) {
    const prev = this.section;
    this.section = name; this.origin = this.bar; this.recipe = null; this.slip = 0;
    const S = this.sectionDef(name);
    this.S = S;
    if (name === 'opening') this.openFrom = t;
    const bpm = name === 'runout' ? this.bpm : (S.bpm || this.track.bpm);
    if (bpm !== this.bpm) {
      const last = this.segments[this.segments.length - 1];
      this.segments.push({ t, beat: last.beat + ((t - last.t) * last.bpm) / 60, bpm });
      if (this.segments.length > 8) this.segments.shift();
      this.bpm = bpm;
    }
    this.log({ t, kind: 'section', name, from: prev, bar: this.bar, bpm, form: this.form });
    this.rig.duck(0, t);
    // whatever the last section had cut, bent or broken is put back
    this.stick = null; this.flat = null; this.grain = null; this.cut = false;
    this.vanish = null; this.forceDrums = null; this.risen = false;
    if (name === 'runout') this.landBar = null;     // (a build may land on the next section's first bar)
    this.rig.tune = 0;
    this.setGates({}, t);
    if (this.hooks.onSection) this.hooks.onSection(name, prev, t, S);
    if (name === 'runout') {
      this.runoutT = t;
      if (!this.final && this.nextBpm) this.pulse = { t, period: 60 / this.nextBpm, n: 0 };
    }
  }

  /** open or shut whole channels at a moment (a written cut); anything not named is open */
  setGates(shut, t) {
    for (const name of GATED) {
      const v = shut[name] ?? 1;
      // opening starts a hair early, so the first blow back is whole
      if ((this.gates[name] ?? 1) !== v) { this.gates[name] = v; this.rig.gate(name, v, v ? t - 0.015 : t); }
    }
  }

  // ------------------------------------------------------------------ a bar

  beginBar(t) {
    this.bar++;
    const rel0 = this.bar - this.origin;
    let over = false;
    if (this.replaying && !this.replayFresh && rel0 >= this.loop(this.sectionDef('peak')).reduce((a, c) => a + c.bars, 0)) {
      this.replaying = false; this.holding = false; over = true;
    }
    let want = this.want(t);
    if (this.section === 'peak' && want !== 'runout') want = 'peak';
    // the gate and the end fall on any downbeat; everything else on a four-bar line
    if (this.replayFresh) { this.replayFresh = false; this.enter('peak', t); }
    else if (this.section === null) this.enter(want, t);
    else if (want !== this.section && (want === 'runout' || want === 'peak' || want === 'opening' || rel0 % 4 === 0)) this.enter(want, t);
    if (over) this.runoutT = -Infinity;          // the finale ends on its own A: no waiting for a record
    if (this.section === 'peak') this.peakBars++;
    let rel = this.bar - this.origin - this.slip;
    const base = this.sectionDef(this.section);
    const plan = Array.from({ length: 16 }, () => []);
    this.plan = plan;
    const add = (step, fn) => { if (step >= 0 && step < 16) plan[step].push(fn); };

    // a stuck cartridge: the same bar again, the music's own place held
    if (this.stick) {
      this.stick.n++;
      if (this.stick.n < this.stick.times) { rel = this.stick.rel; this.slip++; }
      else { this.stick = null; if (this.hooks.onRestore) this.hooks.onRestore(t); }
    }

    // a written breakdown: once it has happened, the section comes back with something it did not have
    const B = base.brk;
    const brkPhase = B && rel >= B.at ? (rel - B.at) % (B.every || 1e9) : -1;
    const inBrk = brkPhase >= 0 && brkPhase < B.bars;
    let S = B && B.after && rel >= B.at + B.bars ? { ...base, ...B.after } : base;
    // a section that fills out as it goes: something new arrives part way through
    if (base.rise && rel >= base.rise.at) S = { ...S, ...base.rise.set };
    // the opening rises: brighter bar by bar, the drums filling more, then the floor taken away before the drop
    let left = Infinity;
    if (this.section === 'opening' && this.openT !== null) {
      left = Math.max(1, Math.round((this.openT - t) / this.barDur));
      const rise = this.rise = Math.max(0, Math.min(1, (t - this.openFrom) / Math.max(1, this.openT - this.openFrom)));
      const br = base.bright || 0.5;
      S = { ...S, bright: br * 0.7 + (1 - br * 0.7) * rise };
      if (left <= 4) S.fillEvery = 2;
      if (left <= 2) { S.bass = undefined; S.pad = (S.pad || 0) * 0.6; S.pad2 = 0; S.comp = undefined; S.seq = 0; S.over = undefined; }
    }
    this.left = left;
    this.S = S;

    // chord of this bar
    const loop = this.loop(S);
    const lenOf = (c) => S.barsPerChord || c.bars;
    const total = loop.reduce((a, c) => a + lenOf(c), 0);
    const at = rel + (S.from || 0);            // where in the written loop (and tune) this bar is
    let pos = at % total, ci = 0;
    while (pos >= lenOf(loop[ci])) { pos -= lenOf(loop[ci]); ci++; }
    const chord = loop[ci];
    this.chord = chord; this.chordPos = pos; this.chordBars = lenOf(chord);
    // bars of this record's own ground gone by: its tune goes on from where it was when other records have passed through
    let mine = 0, before = 0;
    for (let k = 0; k < loop.length; k++) if (!loop[k].cameo) { mine += lenOf(loop[k]); if (k < ci) before += lenOf(loop[k]); }
    this.spread = mine ? total / mine : 1;
    const own = mine ? Math.floor(at / total) * mine + before + (chord.cameo ? 0 : pos) : at;
    // the finale says where it is, for whoever draws it
    if (this.replaying && S.form === 'replay' && pos === 0) this.cue(t, this.chordBars * this.barDur, chord, loop);

    if (!this.recipe || rel % 8 === 0) this.recipe = this.newRecipe(S);
    const info = { t, bar: this.bar, rel, at, own, chord, ci, chordStart: pos === 0, chordBars: this.chordBars, sd: this.sd, barDur: this.barDur, section: this.section, S, add };
    this.info = info;
    this.stating = false; this.cut = false;

    if (pos === 0) {
      this.log({ t, kind: 'chord', sym: chord.sym, bar: this.bar });
      if (this.hooks.onChord) this.hooks.onChord(chord, t, this.chordBars * this.barDur);
    }

    // the record (the route played back) starts a couple of seconds after the crossing and holds the last A for itself,
    // so the ending waits long enough to know whether there is going to be one
    if (this.final && this.section === 'runout' && !this.holding && t - this.runoutT >= 2.5) {
      this.setGates({}, t);
      if (this.finalFrom === null) this.finalFrom = this.bar;
      this.finalRunout(this.bar - this.finalFrom, info);
      if (this.hooks.onBar) this.hooks.onBar(info);
      return;
    }
    // while the record is turning over, only the common tone and a light step carry on
    if (this.journey) { this.setGates({}, t); this.partA(info, 1); if (!this.final) this.partDrums(info, 0.6, rel); this.bars++; return; }

    // the run-out thins itself bar by bar
    const fade = this.section === 'runout' ? Math.max(0.45, 1 - rel * 0.07) : 1;
    const strip = this.stillT > 2 && this.section !== 'runout' && this.section !== 'opening' && !this.complete;
    const solo = this.bothy && left > 4 && !this.complete;
    this.stripped = strip;
    // while the record plays over the peak, the journey needs room in front of the band
    const carve = this.recording && !this.final;

    const cut = this.surprise(info, fade);
    if (cut) { if (this.hooks.onBar) this.hooks.onBar(info); this.bars++; return; }

    if (inBrk && !strip && !solo) this.breakdown(info, fade, B, brkPhase);
    else {
      this.setGates({}, t);
      this.partPad(info, fade, strip, solo);
      if (!strip && !solo) {
        this.partBass(info, fade);
        this.partDrums(info, fade, rel);
        this.partComp(info, fade);
        if (!carve) { this.partSeq(info, fade); this.partLayers(info, fade); }
      } else if (strip && !solo) this.partStill(info);
      this.partTheme(info, fade, strip, solo);
      if (!solo) {
        if (!strip && !chord.cameo && !carve) this.partCounter(info, fade);
        this.partA(info, fade);
        if (!carve) { this.partGhost(info, strip); this.partFleck(info); }
      }
    }
    if (!solo) this.partWhistle(info, strip);
    // a hole in the drums at the end of every other bar, so the top does not run on unbroken
    const gap = info.S.breathe;
    if (gap && !strip && !solo && rel % 2 === 1) { this.rig.gate('drums', 0, t + info.barDur - gap * this.sd); this.rig.gate('drums', 1, t + info.barDur - 0.015); }
    if (this.section === 'opening') this.partOpening(info, left);
    this.partSwell(info);
    this.partTag(info);
    if (this.hooks.onBar) this.hooks.onBar(info);
    this.bars++;
  }

  // ------------------------------------------------------------------ written breakdowns, swells, surprises

  /** an exposed stretch: only what is named keeps playing, and the grains take the room */
  breakdown(info, fade, B, phase) {
    const keep = new Set(B.keep || []);
    const { add, t } = info;
    this.setGates({ drums: 0, comp: B.grains === false ? 1 : 0, pad: keep.has('pad') ? 1 : 0, bass: keep.has('bass') ? 1 : 0, acid: keep.has('bass') ? 1 : 0, lead: keep.has('theme') ? 1 : 0 }, t);
    if (keep.has('pad')) this.partPad(info, fade, false, false);
    if (keep.has('bass')) this.partBass(info, fade);
    if (keep.has('theme')) this.partTheme(info, fade, false, false);
    if (B.grains === false) this.partComp(info, fade);
    this.partA(info, fade);
    if (phase === 0) {
      if (B.grains !== false) this.grain = { from: t, to: t + B.bars * info.barDur };
      this.log({ t, kind: 'breakdown', bars: B.bars, keep: [...keep] });
    }
    // the way back: a short breath in, then a blow on the line
    if (phase === B.bars - 1) {
      add(8, (tt) => this.rig.swell(tt, this.sd * 8, { peak: 0.2, f0: 1200, f1: 7000, step: this.sd }));
      add(15, (tt) => this.arrive(tt + this.sd, info.chord));
    }
  }

  arrive(t, chord, big = false) {
    const kit = this.kitFor(this.bpm);
    if (kit) { this.rig.hit(kit, 'crash', t, 0.7); this.rig.hit(kit, 'kick', t, 1); }
    this.rig.sub(t, fold(chord.bass, 31, 43), big ? 2.5 : 1.2, big ? 0.85 : 0.6);
    if (big || !kit) this.rig.note('layer', { voice: 'fm', patch: 'gong' }, fold(chord.bass, 40, 51), t, 3, big ? 0.8 : 0.5);
  }

  /** the run at the gate: a noise climb that dies on the downbeat, a roll, and a breath of nothing before it */
  partOpening(info, left) {
    const { t, add } = info;
    if (this.openT === null) return;
    if (!this.risen) {
      const from = Math.max(t, this.openT - ((this.track.noise || {}).open || 16)), dur = this.openT - 0.05 - from;
      // a short gesture waits for its moment
      if (dur > 1 && from < t + info.barDur) {
        this.risen = true;
        this.rig.swell(from, dur, { peak: 0.14, f0: 350, f1: 9000, step: this.sd });
        this.log({ t: from, kind: 'swell', bars: dur / info.barDur, seconds: dur });
      }
    }
    if (left > 1) return;
    const kit = this.kitFor(this.bpm);
    if (kit) {
      for (let i = 0; i < 8; i += 2) add(i, (tt) => this.rig.hit(kit, 'snare', tt, 0.3 + i * 0.03));
      for (let i = 8; i < 12; i++) add(i, (tt) => this.rig.hit(kit, 'snare', tt, 0.5 + (i - 8) * 0.05));
      add(12, (tt) => this.rig.hit(kit, 'snare', tt, 0.7, { retrig: { n: 6, div: 10, curve: 0.85, pitch: 7 } }));
    }
    add(14, (tt) => this.setGates({ drums: 0, bass: 0, acid: 0, pad: 0, comp: 0, drone: 0, lead: 0, whistle: 0, ring: 0 }, tt));
  }

  /** the second lead: a bowed, breathy line high above the tune that leans off pitch (tracks that write one) */
  partWhistle(info, strip) {
    const line = info.S.whistleLine || this.track.whistle, level = info.S.whistle;
    if (!line || !level || info.rel < (info.S.whistleFrom || 0)) return;
    const notes = this.written(line);
    const b = info.at % line.length;
    for (let k = 0; k < notes.length; k++) {
      const n = notes[k];
      if (n.step < b * 16 || n.step >= (b + 1) * 16) continue;
      const i = n.step - b * 16, midi = snap(n.midi, info.chord);
      const prev = notes[(k + notes.length - 1) % notes.length].midi;
      // every third note leans a quarter-tone flat or sharp and stays there
      const bend = (k + Math.floor(info.at / line.length)) % 3 === 2 ? (k % 2 ? 0.5 : -0.5) : 0;
      info.add(i, (t) => this.rig.whistle(midi, t, n.dur * this.sd * 1.05, level * (strip ? 0.6 : 1), { from: snap(prev, info.chord), bend }));
    }
  }

  /** the written noise gesture: a long climb in the upper air, cut dead */
  partSwell(info) {
    const N = this.track.noise || {};
    if (this.bars === this.landBar) this.land(info, N);
    const W = info.S.swell;
    if (!W || this.complete || this.stripped) return;      // nothing winds up for a stone standing still, or once the line is crossed
    // every build ends where the section writes it; how long it takes is the track's own
    const bars = Math.min(N.bars || W.bars, W.at + W.bars), from = W.at + W.bars - bars;
    if (info.rel < from || (info.rel - from) % (W.every || 1e9) !== 0) return;
    this.landBar = this.bars + bars;
    info.add(0, (t) => {
      this.rig.swell(t, bars * info.barDur, { peak: 0.34, step: this.sd });
      this.log({ t, kind: 'swell', gesture: N.kind, bars, seconds: bars * info.barDur });
    });
  }

  /** what a build arrives at: a blow with the gesture still ringing out, or a breath of nothing and then the blow */
  land(info, N) {
    const { add, chord } = info;
    this.landBar = null;
    const gap = N.land === 'silence' && this.section !== 'opening' ? 8 : 0;      // the run at the gate has its own breath
    if (gap) add(0, (t) => this.setGates({ drums: 0, bass: 0, acid: 0, pad: 0, comp: 0, lead: 0, drone: 0, whistle: 0, ring: 0, tex: 0 }, t));
    add(gap, (t) => {
      if (gap) this.setGates({}, t);
      this.arrive(t, chord, true);
      this.rig.tail(t, Math.min(4, info.barDur * 1.5), { step: this.sd });
      // something new on the far side: the motif answers from the top
      this.rig.chord('layer', { voice: 'fm', patch: 'stab' }, chord.stab, t, this.sd * 6, 0.55);
      this.log({ t, kind: 'landing', after: N.kind, silent: gap ? gap * this.sd : 0 });
    });
  }

  /** every side says the Contour Motif once on its way out */
  partTag(info) {
    if (this.section !== 'runout' || this.final || info.rel !== 1) return;
    const sc = [...this.track.scale].sort((a, b) => a - b);
    const tonic = nearestPc(pcOf(this.track.tonic), 64), i0 = sc.indexOf(pc(tonic));
    const P = this.leadPart();
    [0, 2, 4, 1, 3].forEach((d, k) => {
      let m = tonic;
      for (let s = 1; s <= d; s++) m += ((sc[(i0 + s) % sc.length] - pc(m) + 12) % 12);
      const step = [0, 3, 6, 10, 13][k];
      info.add(step, (t) => this.rig.note('theme', P, snap(m, info.chord), t, this.sd * (k === 2 ? 4 : 3), P.vel * 0.8, { bright: 0.5 }));
    });
    info.add(0, (t) => this.log({ t, kind: 'motif' }));
  }

  /**
   * The one thing each side does that the others do not. Returns true when it has taken the whole bar.
   * All of them are tied to play (the gate opening, or a section reached) and are undone by the next section.
   */
  surprise(info, fade) {
    const X = this.track.surprise;
    if (!X) return false;
    const { rel, add, t, chord, chordStart } = info;
    const peak = this.section === 'peak';
    const say = () => { this.done.add(X.kind); this.log({ t, kind: 'surprise', type: X.kind, track: this.track.id }); };

    if (X.kind === 'stick') {
      // the cartridge sticks on the borrowed bar
      const where = this.section === 'opening' || this.section === 'key4' || (peak && rel >= 2);
      if (!this.stick && !this.done.has(X.kind) && where && chordStart && chord.sym === X.on) {
        say();
        this.stick = { rel, n: 0, times: X.times };
      }
      if (this.stick) {
        const k = (this.stick.n + 1) / this.stick.times;
        add(0, (tt) => { for (const ch of ['drums', 'bass', 'lead', 'comp']) this.rig.sends(ch, { crush: 0.15 + 0.75 * k, drive: 0.4 * k }, tt); });
      }
      return false;
    }
    if (!peak) return false;
    if (X.kind === 'offset') { if (!this.done.has(X.kind)) say(); return false; }

    if (X.kind === 'latekick') { if (rel === X.at) say(); return false; }
    if (X.kind === 'onehit') {
      if (!this.done.has(X.kind) && chordStart && chord.sym === X.on) {
        say();
        add(0, (tt) => {
          // on its own channel: the drums may be cut when it falls
          const kit = this.track.kit ? this.rig.kit(this.track.kit, this.bpm, 'kitp') : null;
          for (const [n, v] of [['kick', 1], ['snare', 1], ['crash', 0.9], ['rim', 0.8], ['tom', 0.8]]) this.rig.hit(kit, n, tt, v);
          this.rig.sub(tt, fold(chord.bass, 31, 43), 3, 0.9);
        });
      }
      return false;
    }
    if (X.kind === 'square') {
      const k = rel - X.at;
      if (k >= 0 && k < X.bars) {
        if (k === 0) say();
        this.squares(info, k);
        return true;
      }
      if (k === X.bars && this.done.has(X.kind)) {
        add(0, (tt) => { this.arrive(tt, chord, true); if (this.hooks.onRestore) this.hooks.onRestore(tt); });
      }
      return false;
    }
    if (X.kind === 'drone') {
      const k = rel - X.at;
      if (k >= 0 && k < X.bars) {
        if (k === 0) say();
        this.cut = true;
        this.setGates({ drums: 0, comp: 0, pad: 0, bass: 0, lead: 0, acid: 0, tex: k === X.bars - 1 ? 1 : 0, piece: 0, piece2: 0, harm: 0, ground: 0, whistle: 0, ring: 0, drone: 1 }, t);
        if (k === 0) add(0, (tt) => this.rig.note('a', { voice: 'fm', patch: 'choir' }, this.track.a.midi, tt, info.barDur * X.bars, 0.55, { attack: 0.05 }));
        // the way back is heard coming
        if (k === X.bars - 1) add(8, (tt) => this.rig.swell(tt, this.sd * 8, { peak: 0.38, f0: 300, f1: 8000, step: this.sd }));
        return true;
      }
      if (k === X.bars && this.done.has(X.kind) && !this.flat) {
        this.flat = { until: rel + X.flat };
        add(0, (tt) => {
          this.rig.tune = -0.5;
          this.arrive(tt, chord, true);
          const P = this.track.parts;
          this.rig.chord('pad', P.pad, chord.pad, tt, info.barDur * 3, 0.85, { attack: 0.02, bright: 0.9 });
          this.log({ t: tt, kind: 'return', flat: true });
        });
      }
      if (this.flat && rel >= this.flat.until) { this.flat = null; add(0, () => { this.rig.tune = 0; }); this.done.add('unflat'); }
      return false;
    }
    if (X.kind === 'vanish') {
      if (!this.done.has(X.kind) && chordStart && chord.sym === X.on && rel >= X.after) { say(); this.vanish = { from: rel, bars: this.chordBars }; }
      const v = this.vanish;
      if (!v) return false;
      const k = rel - v.from;
      if (k >= 0 && k < v.bars) {
        this.setGates({ drums: 0, bass: 0, acid: 0, comp: 0 }, t);
        this.partPad(info, fade, false, false);
        this.partTheme(info, fade, false, false);
        this.partA(info, fade);
        return true;
      }
      if (k === v.bars) { this.forceDrums = X.drill; add(0, (tt) => this.arrive(tt, chord)); }
      if (k > v.bars) this.vanish = null;
      return false;
    }
    if (X.kind === 'replay') { if (chord.cameo && !this.done.has(X.kind)) say(); return false; }
    return false;
  }

  /** the whole record cut away from a single note */
  oneA(t, dur) {
    this.saidA = true;
    this.rig.note('theme', this.track.parts.theme, 69, t, dur, 0.7, { attack: 0.01 });
    this.log({ t, kind: 'one-a' });
  }

  /** every soft voice gone: three bare squares play the arrangement, dry */
  squares(info, k) {
    const { add, t, chord } = info;
    this.setGates({ drums: 0, pad: 0, drone: 0, acid: 0, tex: 0, piece: 0, piece2: 0, whistle: 0, ring: 0 }, t);
    this.cut = true;
    if (k === 0) add(0, (tt) => { for (const ch of ['lead', 'comp', 'bass']) this.rig.sends(ch, { reverb: 0, delay: 0 }, tt, 0.01); });
    // the squares are thin on purpose; one mono root stays under them so the floor does not drop out of the climax
    add(0, (tt) => this.rig.sub(tt, fold(chord.bass, 33, 44), info.barDur * 1.6, 0.62, { ch: 'bass', drop: 1 }));
    const sq = { voice: 'psg', vel: 0.5 };
    const bars = this.track.bass[info.S.bass[0]];
    const toks = bars[info.rel % bars.length].split(/\s+/);
    for (let i = 0; i < 16; i++) {
      const m = /^(-?\d+)/.exec(toks[i]);
      if (m) {
        const n = fold(degreeNote(chord.bass, Number(m[1]), chord.scale || this.track.scale), 40, 51);
        add(i, (tt) => this.rig.note('bass', sq, n, tt, this.sd * 1.4, 0.75, { duty: 0.5, env: 'stab' }));
      }
      if (i % 4 === 2) add(i, (tt) => chord.stab.forEach((x) => this.rig.note('comp', sq, x, tt, this.sd, 0.3, { duty: 0.25, env: 'stab' })));
      if (i % 2 === 0) add(i, (tt) => this.rig.note('arp', sq, chord.stab[(i / 2) % chord.stab.length], tt, this.sd * 0.6, 0.26, { duty: 0.125, env: 'pluck' }));
    }
    const at = info.at % 8;
    this.playPhraseBar(info, this.themeNotes(at < 4 ? 'call' : 'answer'), at % 4, { part: sq, vel: 0.6, role: 'theme', opts: { duty: 0.5, env: 'sustain' } });
  }

  // ------------------------------------------------------------------ phrase recipes

  newRecipe(S) {
    const r = this.rng;
    const nD = (S.drums || []).length, nB = (S.bass || []).length, nF = (S.fills || []).length;
    const roll = () => {
      // drum plan for 8 bars: mostly the first pattern, answers from the others, a fill to close
      const a = nD ? r.int(0, nD - 1) : 0, b = nD ? r.int(0, nD - 1) : 0, c = nD ? r.int(0, nD - 1) : 0;
      const forms = [[a, a, b, a, a, a, b, c], [a, b, a, c, a, b, a, a], [a, a, a, b, a, a, c, b], [a, b, a, b, c, c, a, b]];
      return {
        drum: r.pick(forms),
        cycle: Array.from({ length: 8 }, () => r.int(0, 11)),
        fill: [r.chance(0.3) && nF ? r.int(0, nF - 1) : -1, nF ? r.int(0, nF - 1) : -1],   // bar 4 (sometimes), bar 8
        bass: [0, 1, 2, 3].map((i) => (nB ? (i === 0 ? 0 : r.int(0, nB - 1)) : 0)),
        comp: r.int(0, 1),
        theme: r.int(0, 2),                 // 0 as written · 1 last note held back · 2 pickup
        answer: r.chance(0.6),              // fragment sections: answer phrase, or call's second half
        voicing: [0, 1, 2, 3].map(() => r.int(0, 2)),
        drop: r.chance(0.35) ? r.int(1, 6) : -1,       // a bar where one layer breathes out
        dropWhat: r.pick(['bass', 'comp', 'hat']),
        fleck: { bar: r.int(0, 7), step: r.pick([2, 3, 6, 7, 10, 11, 14, 15]), tone: r.int(0, 7), vel: r.range(0.55, 1) },
        ghosts: [0, 1, 2].map(() => ({ bar: r.int(0, 7), step: r.int(0, 15) })),
        seqLift: r.int(0, 4),
        cascadeFrom: r.int(0, 2),
      };
    };
    const key = (x) => JSON.stringify([x.drum, x.fill, x.bass, x.comp, x.theme, x.answer, x.fleck.bar, x.fleck.step, x.fleck.tone]);
    let x, k, tries = 0;
    do { x = roll(); k = key(x); tries++; } while (this.history.includes(k) && tries < 12);
    this.history.push(k);
    if (this.history.length > 64) this.history.shift();
    x.n = this.recipeN++;
    return x;
  }

  // ------------------------------------------------------------------ parts

  human(amount = 1) { return (this.rng.float() - 0.5) * 2 * (this.track.human || 0) * amount; }

  /** the written voicing, opened out: with a bass playing the pad drops its root, and only two voices stay in G3-A4 */
  voiced(chord, v, hasBass = false) {
    const p = chord.pad.slice().sort((a, b) => a - b);
    if (hasBass && p.length > 3 && p[0] < 52) p.shift();
    else if (v === 2 && p[0] >= 43) p[0] -= 12;
    const crowd = p.filter((m) => m >= 55 && m <= 69);
    // the ones that give up their place go up an octave; which ones is the phrase's choice
    for (let k = 0; crowd.length - k > 2; k++) {
      const m = crowd[v === 1 ? crowd.length - 1 - k : k], i = p.indexOf(m);
      if (i >= 0) p[i] = m + 12;
    }
    return [...new Set(p)].sort((a, b) => a - b);
  }

  partPad(info, fade, strip, solo) {
    const { S, chord, add, barDur } = info;
    const long = this.chordBars >= 2 && this.chordPos === Math.floor(this.chordBars / 2);
    if (!(info.chordStart || info.rel === 0 || long)) return;
    const vi = this.recipe.voicing[info.rel % 4];
    const voicing = this.voiced(chord, long ? (vi + 1) % 3 : vi, !!(S.bass && S.bass.length) && !solo && !strip);
    const left = (this.chordBars - this.chordPos) * barDur;
    const dur = (long ? left : Math.min(left, barDur * (this.chordBars >= 2 ? Math.ceil(this.chordBars / 2) : this.chordBars))) * 1.03;
    const scale = (long ? 0.8 : 1) * fade * (solo ? 0.3 : 1) * (strip ? 0.85 : 1);
    const bright = Math.min(1, S.bright * (0.7 + 0.6 * this.energy));
    const P = this.track.parts;
    // standing still or biding always keeps a pad under the tune, whatever the section holds
    const lv = strip || solo ? Math.max(0.5, S.pad || 0) : S.pad;
    add(0, (t) => {
      if (lv && P.pad) this.rig.chord('pad', P.pad, voicing, t, dur, P.pad.vel * lv * scale, { bright, attack: long ? 0.9 : Math.min(0.6, barDur * 0.15) });
      // the second layer keeps out of the low middle
      if (S.pad2 && P.pad2) this.rig.chord('pad2', P.pad2, [...new Set(voicing.slice(1).map((m) => fold(m, 64, 79)))], t + 0.02, dur, P.pad2.vel * S.pad2 * scale, { bright: bright * 0.8, attack: 0.9, detune: P.pad2.detune || 0 });
    });
  }

  bassBars(S) {
    const names = S.bass || [];
    return names.length ? this.track.bass[names[this.recipe.bass[Math.floor(this.info.rel / 2) % 4] % names.length]] : null;
  }

  /** does this section have a kick drum to leave room for? */
  kicked(S) {
    if (!this.track.kit) return false;
    return [...(S.drums || []), ...(S.cycle || []).flat()].some((n) => { const d = this.track.drums[n]; return d && (d.kick || d.slices); });
  }

  partBass(info, fade) {
    const { S, chord, add, rel } = info;
    if (!S.bass || (this.recipe.drop === rel % 8 && this.recipe.dropWhat === 'bass' && this.section !== 'peak')) return;
    const bars = this.bassBars(S);
    if (!bars) return;
    const toks = (chord.hold && this.track.bass.pedal ? this.track.bass.pedal : bars)[rel % bars.length].split(/\s+/);
    const P = this.track.parts.bass;
    const acid = P.voice === 'acid' || (S.bass[0] === 'run' && this.section === 'peak');
    const part = acid ? { voice: 'acid' } : P;
    if (acid) add(0, (t) => this.rig.acidSet({ cutoff: 260 + 1500 * S.bright * (0.4 + 0.6 * this.energy), res: 0.62 + 0.25 * this.energy, env: 0.5 + 0.4 * this.energy, drive: 0.35 + S.fx.crunch }, t));
    // with a kick under it the bass lives an octave band up (80-160 Hz); alone it may go to the floor
    const [lo, hi] = this.kicked(S) ? [40, acid ? 55 : 51] : [26, 55];
    for (let i = 0; i < 16; i++) {
      const tk = toks[i];
      if (tk === '.' || tk === '~') continue;
      const m = /^(-?\d+)([!/]*)$/.exec(tk);
      if (!m) continue;
      let n = 1;
      while (i + n < 16 && toks[i + n] === '.') n++;
      const midi = fold(degreeNote(chord.bass, Number(m[1]), chord.scale || this.track.scale), lo, hi);
      const accent = m[2].includes('!'), slide = m[2].includes('/');
      add(i, (t) => this.rig.note('bass', part, midi, t + this.human(0.4), n * this.sd * (acid ? (slide ? 1.05 : 0.7) : 0.94), (acid ? 0.72 : P.vel) * fade * (accent ? 1 : 0.85), { accent, slide }));
    }
  }

  drumsOf(name, track = this.track) {
    const key = track.id + ':' + name;
    let d = this.drumCache.get(key);
    if (!d) { d = drumBar(track.drums[name]); this.drumCache.set(key, d); }
    return d;
  }

  kitFor(sectionBpm) {
    const t = this.track;
    const name = t.drillKit && this.section === 'peak' ? 'drill' : t.kit;
    return name ? this.rig.kit(name, sectionBpm) : null;
  }

  /**
   * lay one bar pattern into the plan. kickShift / noKick / rotate are the surprises' handles: rotate = the whole break
   * comes in that many steps late.
   */
  playDrums(info, pat, vel, { hitsOnly = false, noKick = false, kickShift = 0, rotate = 0, kit = this.kitFor(this.bpm), drill = !!(this.track.drill || (this.track.drillKit && this.section === 'peak')) } = {}) {
    const { add } = info;
    if (!kit) return;
    const t0 = this.track;
    const e = this.energy;
    const place = (i) => { const j = i + rotate; return info.rel === 0 || j < 16 ? j : j - 16; };
    for (let i = 0; i < 16; i++) {
      for (const h of pat.hits[i]) {
        if (noKick && h.name === 'kick') continue;
        const late = h.name === 'snare' ? t0.lazy || 0 : 0;
        const at = h.name === 'kick' && kickShift ? (i + kickShift) % 16 : place(i);
        add(at, (t) => {
          const v = h.vel * vel * (0.9 + 0.2 * this.rng.float());
          const tt = Math.max(0, t + late + this.human(h.name === 'kick' ? 0.3 : 1));
          this.rig.hit(kit, h.name, tt, v, h.retrig ? { retrig: { n: h.retrig, div: h.retrig * 4, curve: h.curve, pitch: h.curve < 1 ? 5 : 0 } } : undefined);
          if (h.name === 'kick' && h.vel > 0.6) this.pump(t);
        });
      }
    }
    if (hitsOnly || !pat.slices) return;
    for (let i = 0; i < 16; i++) {
      const s = pat.slices[i];
      if (!s) continue;
      let span = 1;
      while (i + span < 16 && !pat.slices[i + span] && span < SLICE_STEPS) span++;
      add(place(i), (t) => {
        const o = { rate: Math.pow(2, s.pitch / 12), reverse: s.reverse, dur: span * this.sd };
        if (noKick && s.i % 4 < 2) return;
        if (s.retrig) o.retrig = { n: s.retrig, div: (s.retrig * 4) / span, curve: 1, pitch: s.pitch };
        // the player's speed cuts the break up further
        else if (this.rng.float() < e * (drill ? 0.22 : 0.06) && i > 1) {
          const k = this.rng.int(0, 3);
          if (k === 0) o.reverse = true;
          else if (k === 1) o.retrig = { n: 2, div: 8 / span, curve: 1, pitch: 0 };
          else if (k === 2 && drill) o.retrig = { n: 4, div: 16 / span, curve: 0.85, pitch: this.rng.pick([-7, 0, 5, 7]) };
          else o.rate = Math.pow(2, this.rng.pick([-5, 3, 7]) / 12);
        }
        this.rig.slice(kit, s.i, t + this.human(0.3), s.vel * vel, o);
        if (s.i % 8 === 0 || s.i === 5) this.pump(t);
      });
    }
  }

  pump(t) {
    const amt = { cruachan: 0.22, cuillin: 0.14, nevis: 0.14, corryvreckan: 0.1, rannoch: 0.1 }[this.track.id];
    if (amt) this.rig.duck(this.section === 'peak' ? amt * 1.3 : amt, t);
  }

  /** the finale's own drumming: none while a passing record plays its bar, a fill to turn, half-time under home */
  finaleDrums(info, fade) {
    const { S, chord, add } = info;
    if (chord.cameo || (chord.hold && this.chordPos >= 2)) return;
    const kit = this.rig.kit(this.track.kit, this.bpm);
    const name = chord.turn ? S.fills[0] : S.drums[(this.chordPos + (chord.tune || 0)) % S.drums.length];
    this.drumName = name;
    this.playDrums(info, this.drumsOf(name), fade, { kit, drill: false });
    if (chord.tune === 0 && this.chordPos === 0) add(0, (t) => this.rig.hit(kit, 'crash', t, 0.8));
  }

  partDrums(info, fade, rel) {
    const { S, add } = info;
    if (S.form === 'replay') { this.finaleDrums(info, fade); return; }
    if (!(S.drums && S.drums.length) && !S.cycle) { this.drumName = null; return; }
    const r = this.recipe;
    const b = rel % 8;
    let name = S.cycle ? (() => { const pool = S.cycle[rel % S.cycle.length]; return pool[r.cycle[b] % pool.length]; })() : S.drums[r.drum[b] % S.drums.length];
    const changing = rel % 4 === 3 && this.want() !== this.section;
    const fills = S.fills || [];
    if (fills.length) {
      if (b === 3 && r.fill[0] >= 0) name = fills[r.fill[0] % fills.length];
      if (b === 7 || changing || (S.fillEvery && b % S.fillEvery === S.fillEvery - 1)) name = fills[(Math.max(0, r.fill[1]) + (b >> 2)) % fills.length];
    }
    if (this.forceDrums) { name = this.forceDrums; this.forceDrums = null; }
    this.drumName = name;
    const pat = this.drumsOf(name);
    const noHat = r.drop === b && r.dropWhat === 'hat';
    const vel = fade * (this.section === 'peak' ? 1 : 0.9);
    // the surprises that live in the drums
    const X = this.track.surprise, how = {};
    if (this.section === 'peak' && X) {
      if (X.kind === 'offset') how.rotate = X.steps;
      if (X.kind === 'latekick') {
        const k = rel - X.at;
        if (k >= 0 && k < X.gone) how.noKick = true;
        else if (k >= X.gone && k < X.gone + X.late) how.kickShift = X.steps;
      }
    }
    const shown = noHat ? { hits: pat.hits.map((a) => a.filter((h) => h.name !== 'hat')), slices: pat.slices } : pat;
    // the last two bars before the gate have no floor under them
    if (this.section === 'opening' && this.left <= 2) how.noKick = true;
    this.playDrums(info, shown, vel, how);
    if (S.over && !(fills.length && b === 7)) this.playDrums(info, this.drumsOf(S.over), vel * 0.7, { ...how, hitsOnly: true });
    const kit = this.kitFor(this.bpm);
    // speed adds hats
    if (this.energy > 0.45 && !noHat && kit) {
      for (let i = 0; i < 16; i++) {
        if (pat.hits[i].some((h) => h.name === 'hat' || h.name === 'ride')) continue;
        add(i, (t) => this.rig.hit(kit, 'hat', t + this.human(), (this.energy - 0.4) * (i % 2 ? 0.42 : 0.62)));
      }
    }
    // stray ghost notes, different every phrase
    for (const g of r.ghosts) if (g.bar === b) add(g.step, (t) => this.rig.hit(kit, 'ghost', t + this.human(2), 0.2 + 0.12 * this.energy));
    if (rel === 0 && this.section !== 'wander') add(0, (t) => this.rig.hit(kit, 'crash', t, this.section === 'peak' ? 0.75 : 0.4));
    // the bar before a change: a swell of noise that falls away on the line
    if (changing) add(0, (t) => this.rig.swell(t, info.barDur * 0.98, { f0: 300, f1: this.want() === 'peak' ? 9000 : 4200, peak: this.want() === 'peak' ? 0.1 : 0.05, step: this.sd }));
  }

  /** standing still: only a distant pulse remains on tracks that have a kit */
  partStill(info) {
    const kit = this.kitFor(this.bpm);
    if (kit && info.rel % 2 === 0) info.add(0, (t) => this.rig.hit(kit, 'rim', t, 0.16));
  }

  partComp(info, fade) {
    if (info.S.form === 'replay' && info.chord.tune === undefined) return;   // the passing records have the room
    const { S, chord, add, rel } = info;
    if (!S.comp || chord.cameo || (this.recipe.drop === rel % 8 && this.recipe.dropWhat === 'comp')) return;
    const c = this.track.comp[S.comp];
    const toks = c.bars[(rel + this.recipe.comp) % c.bars.length].split(/\s+/);
    const P = this.track.parts.comp;
    const lad = c.kind === 'arp' ? ladder(chord.pad, c.base || 52, 14) : null;
    for (let i = 0; i < 16; i++) {
      const tk = toks[i];
      if (tk === '.' || tk === '~') continue;
      let n = 1;
      while (i + n < 16 && toks[i + n] === '.') n++;
      if (c.kind === 'stab') {
        const v = P.vel * fade * (tk === 'S' ? 1 : 0.65);
        const high = [...new Set(chord.stab.map((m) => (m < 62 ? m + 12 : m)))];
        add(i, (t) => this.rig.chord('comp', P, high, t + this.human(), Math.min(n, 2) * this.sd * 0.8, v * 0.8, { bright: S.bright }));
      } else {
        const d = Number(tk);
        if (!Number.isFinite(d) || !lad.length) continue;
        const midi = fold(lad[d % lad.length], 48, 76);
        add(i, (t) => this.rig.note('comp', P, midi, t + this.human(1.5), Math.max(0.12, n * this.sd * 1.2), P.vel * fade * (i % 4 ? 0.8 : 1)));
      }
    }
  }

  partSeq(info, fade) {
    const { S, add, chord } = info;
    if (!S.seq || !this.track.seq || chord.cameo) return;
    const notes = this.seqNotes || (this.seqNotes = melody([this.track.seq.notes.split(' ').concat(Array(11).fill('~')).join(' ')]).map((n) => n.midi));
    const P = this.track.parts.arp;
    // while the kick is away the figure carries the beat
    const X = this.track.surprise;
    const carry = this.section === 'peak' && X && X.kind === 'latekick' && info.rel >= X.at && info.rel < X.at + X.gone;
    for (let i = 0; i < 16; i++) {
      add(i, (t) => {
        const k = this.seqCount++ % notes.length;
        const lift = k === this.recipe.seqLift && Math.floor(this.seqCount / 20) % 2 === 1 ? 12 : 0;
        const accent = carry && i % 4 === 0;
        this.rig.note('arp', P, snap(notes[k] + lift, chord), t, this.sd * (accent ? 1.6 : 0.8), P.vel * S.seq * fade * (accent ? 2 : k === 0 ? 1 : 0.62), { bright: accent ? 1 : S.bright });
      });
    }
  }

  themeNotes(which) {
    let m = this.melodyCache.get(which);
    if (!m) { m = melody(which === 'counter' ? this.track.counter : this.track.theme[which]); this.melodyCache.set(which, m); }
    return m;
  }

  /** a written line given with a section rather than with the track, parsed once */
  written(bars) {
    let m = this.melodyCache.get(bars);
    if (!m) { m = melody(bars); this.melodyCache.set(bars, m); }
    return m;
  }

  /** play bar `b` of a written phrase into this bar (aug stretches time: 2 = half speed) */
  playPhraseBar(info, notes, b, { aug = 1, part, vel, role = 'theme', octave = 0, pickup = false, holdLast = false, opts = {} }) {
    const lo = b * 16 / aug, hi = (b + 1) * 16 / aug;
    for (let k = 0; k < notes.length; k++) {
      const n = notes[k];
      if (n.step < lo || n.step >= hi) continue;
      if (holdLast && k === notes.length - 1) continue;
      const i = Math.round((n.step - lo) * aug);
      const midi = snap(n.midi, info.chord) + octave;
      const dur = n.dur * aug * this.sd;
      info.add(i, (t) => this.rig.note(role, part, midi, t + this.human(0.6), Math.max(0.1, dur * 0.98), vel * (i % 4 === 0 ? 1 : 0.88), opts));
      if (pickup && k === 0 && i === 0) info.add(14, (t) => this.rig.note(role, part, midi, t, this.sd * 1.5, vel * 0.4, opts));
    }
  }

  partTheme(info, fade, strip, solo) {
    const { S, rel } = info;
    const at = info.own ?? info.at;
    let mode = S.theme;
    if (info.chord.cameo) { if (!solo) this.partCameo(info); return; }
    if (S.form === 'replay') { this.partFinale(info, fade); return; }
    if (strip) mode = 'slow';
    if (solo) mode = 'full';
    if (!mode) return;
    const since = rel - (S.stateAt || 0);
    if (mode === 'full' && !solo && since < 0) return;
    // eight bars in every sixteen the record states its tune whole; the other eight the stone may lead it
    // (where other records pass through the loop, twice as long each way, so that call and answer are both told)
    this.stating = mode === 'full' && !solo && !strip && since >= 0 && since % (16 * this.spread) < 8 * this.spread;
    if (!solo && !strip && !this.stating && this.bar - this.playerLeadBar < 2) return;    // the player has the tune
    const p8 = at % 8;
    let which = null, b = 0, aug = S.augment || 1;
    if (mode === 'full') {
      const u = Math.floor(at / aug) % 8;
      which = u < 4 ? 'call' : 'answer';
      b = aug > 1 ? (u % 4) * aug + (at % aug) : u % 4;
    } else if (mode === 'fragment') {
      // the signature: the head of the theme, then an answer to it four bars later
      if (p8 === 0 || p8 === 1) { which = 'call'; b = p8; }
      else if (p8 === 4 || p8 === 5) { which = this.recipe.answer ? 'answer' : 'call'; b = this.recipe.answer ? p8 - 4 : p8 - 2; }
    } else if (mode === 'slow') {
      // half speed, one bar of the tune in two, then room
      if (p8 < 2) { which = 'call'; aug = 2; b = p8; } else if (p8 >= 4 && p8 < 6) { which = 'answer'; aug = 2; b = p8 - 4; }
    }
    if (!which) return;
    const notes = S.tune ? this.written(S.tune[which]) : this.themeNotes(which);
    const P = strip || solo ? this.track.parts.theme : this.leadPart();
    const oct = S.leadOct || 0;
    const vel = P.vel * fade * (mode === 'slow' ? 0.72 : 1) * (mode === 'fragment' ? 0.85 : 1);
    const vary = !this.stating;
    // a track may write other bars for the tune where its bridge comes round
    const over = info.chord.bridge && aug === 1 && this.track.overBridge && this.track.overBridge[which] && this.track.overBridge[which][b];
    if (over) {
      this.playPhraseBar(info, this.written([over]), 0, { part: P, vel, octave: oct, opts: { bright: S.bright, detune: this.bend || 0 } });
      if (P.pair) this.playPhraseBar(info, this.written([over]), 0, { part: P, vel: vel * 0.3, role: 'comp', octave: oct, opts: {} });
      if (S.double) this.playPhraseBar(info, this.written([over]), 0, { part: this.track.parts.theme, vel: vel * 0.45, role: 'counter', octave: S.double, opts: { bright: S.bright } });
    } else this.playPhraseBar(info, notes, b, { aug, part: P, vel, octave: oct, pickup: vary && this.recipe.theme === 2 && b === 0 && mode !== 'slow', holdLast: vary && this.recipe.theme === 1 && b === 3 && mode === 'full', opts: { bright: S.bright, detune: this.bend || 0 } });
    if (P.pair && !over) this.playPhraseBar(info, notes, b, { aug, part: P, vel: vel * 0.3, role: 'comp', octave: oct, opts: {} });
    if (S.double && !over) this.playPhraseBar(info, notes, b, { aug, part: this.track.parts.theme, vel: vel * 0.45, role: 'counter', octave: S.double, opts: { bright: S.bright } });
    if (this.woken.has('bothy')) {
      const L = this.track.layers.bothy || { voice: 'fm', patch: 'glassEP', vel: 0.3, octave: -12 };
      this.playPhraseBar(info, notes, b, { aug, part: L, vel: L.vel * fade, role: 'layer', octave: L.octave || -12 });
    }
    if (p8 === 0 || p8 === 4) info.add(0, (t) => this.log({ t, kind: 'theme', phrase: which, by: 'score', voice: P.patch || P.voice, stated: this.stating }));
  }

  partCounter(info, fade) {
    const { S, rel, at } = info;
    if (!S.counter || !this.track.counter) return;
    const p8 = rel % 8;
    if (p8 < 4 && this.energy < 0.55 && this.section !== 'peak') return;
    if (S.form === 'replay' && info.chord.tune === undefined) return;
    const P = this.track.parts.counter;
    const up = this.section === 'peak' || this.section === 'opening' ? 12 : 0;
    this.playPhraseBar(info, this.themeNotes('counter'), S.form === 'replay' ? info.chord.tune + this.chordPos : at % this.track.counter.length, { part: P, vel: P.vel * fade, role: 'counter', aug: S.form === 'replay' ? 2 : S.augment || 1, octave: up, opts: { bright: S.bright } });
  }

  /** home's tune in the finale: silent while the others pass, told once from its own downbeat, then the A held */
  partFinale(info, fade) {
    const { S, chord, add } = info;
    const P = this.leadPart();
    if (chord.tune !== undefined) {
      const b = chord.tune + this.chordPos, notes = this.themeNotes('call');
      this.stating = true;
      this.playPhraseBar(info, notes, b, { aug: 2, part: P, vel: P.vel * fade, opts: { bright: S.bright } });
      if (S.double) this.playPhraseBar(info, notes, b, { aug: 2, part: this.track.parts.theme, vel: P.vel * fade * 0.45, role: 'counter', octave: S.double, opts: { bright: S.bright } });
      if (b === 0) add(0, (t) => { this.log({ t, kind: 'theme', phrase: 'call', by: 'score', voice: P.patch || P.voice, stated: true }); if (this.replaying) this.log({ t, kind: 'record-sheet', of: this.track.id }); });
    } else if (chord.hold && this.chordPos === 0) {
      add(0, (t) => this.rig.note('theme', P, chord.hold, t, info.barDur * this.chordBars * 0.98, P.vel * fade, { bright: S.bright, attack: 0.02 }));
    }
  }

  /** the common tone, in this track's own voice */
  partA(info, fade) {
    const a = this.track.a;
    if (!a || (a.only && this.section !== a.only)) return;
    const every = a.every, base = Math.floor(a.step / 16);
    if (info.rel % every !== base % every) return;
    const part = { voice: a.voice, patch: a.patch };
    const play = (step) => info.add(step, (t) => this.rig.note('a', part, a.midi, t, a.len * this.sd, a.vel * fade, { bright: 0.3, attack: 0.6, env: 'pluck', duty: 0.25 }));
    play(a.step % 16);
    for (const s of a.again || []) play(s);
  }

  /** the last side: a bar lent by an earlier record comes with that record's own tune, voice and drums */
  partCameo(info) {
    const other = this.album && this.album[info.chord.cameo];
    if (!other || other.id === this.track.id) return;
    const b = this.chordPos, replay = !!info.chord.replay;
    const P = other.parts.theme;
    if (b < 2) this.playPhraseBar(info, melody([other.theme.call[0], other.theme.call[1]]), b, { part: P, vel: Math.min(1, P.vel * (replay ? 1.1 : 0.85)), role: 'ghost', opts: { bright: 0.6 } });
    if (replay) {
      // one bar of that record's own drumming (the drumless one answers with a gong)
      if (other.kit && other.signature) this.playDrums(info, this.drumsOf(other.signature, other), 0.95, { kit: this.rig.kit(other.kit, this.bpm), drill: !!other.drill });
      else info.add(0, (t) => this.rig.note('layer', { voice: 'fm', patch: 'gong' }, fold(info.chord.bass, 40, 51), t, info.barDur, 0.8));
    }
    if (b === 0) info.add(0, (t) => { this.log({ t, kind: 'ghost', of: other.id }); if (this.replaying) this.log({ t, kind: 'record-sheet', of: other.id }); });
  }

  /** every sixteen bars the side before this one passes through: the Contour Motif in its voice and its rhythm */
  partGhost(info, strip) {
    const g = this.ghostId;
    if (!g || g === 'all' || !this.album) return;
    const rel = info.rel;
    if (rel % 16 !== 14 && !(strip && rel % 8 === 6)) return;
    const other = this.album[g];
    if (!other) return;
    const rhythm = melody([other.theme.call[0]]);
    const tonic = nearestPc(pcOf(this.track.tonic), 62);
    const degs = [0, 2, 4, 1, 3];
    const steps = this.track.scale.map((p) => nearestPc(p, tonic + 6)).map((m) => (m < tonic ? m + 12 : m)).sort((x, y) => x - y);
    const P = { ...other.parts.theme };
    rhythm.slice(0, 5).forEach((n, i) => {
      const midi = snap(steps[degs[i] % steps.length], info.chord);
      info.add(n.step % 16, (t) => this.rig.note('ghost', P, midi, t, n.dur * this.sd, 0.24, { pan: -0.5, bright: 0.2 }));
    });
    info.add(0, (t) => this.log({ t, kind: 'ghost', of: g }));
  }

  /** one stray chord tone a phrase: the hand of this particular run */
  partFleck(info) {
    const f = this.recipe.fleck;
    if (info.rel % 8 !== f.bar) return;
    const lad = ladder(info.chord.pad, 52, 8);
    const midi = fold(lad[f.tone % lad.length], 52, 74);
    const P = this.track.parts.arp;
    info.add(f.step, (t) => this.rig.note('arp', P, midi, t + this.human(2), this.sd * 3, P.vel * f.vel * 0.8, { pan: (f.tone - 3.5) / 5, bright: 0.3 }));
  }

  // ------------------------------------------------------------------ instruments that joined because you woke them

  partLayers(info, fade) {
    const { chord, add, rel } = info;
    if (chord.cameo) return;
    for (const type of this.woken) {
      const L = this.track.layers[type] || DEFAULT_LAYERS[type];
      if (!L) continue;
      const part = { voice: L.voice || 'fm', patch: L.patch };
      const vel = (L.vel || 0.3) * fade;
      if (L.kind === 'kit') {
        const name = L.drums[(rel >> 1) % L.drums.length];
        if (name !== this.drumName) this.playDrums(info, this.drumsOf(name), 0.55 * fade, { noKick: true });
      } else if (L.kind === 'arp' || L.kind === 'echo') {
        const toks = L.bars[rel % L.bars.length].split(/\s+/);
        const lad = ladder(chord.pad, 57, 12);
        for (let i = 0; i < 16; i++) {
          const d = Number(toks[i]);
          if (toks[i] === '.' || toks[i] === '~' || !Number.isFinite(d)) continue;
          const midi = fold(lad[d % lad.length], 55, 76);
          add(i, (t) => this.rig.note('layer', part, midi, t, this.sd * (L.kind === 'echo' ? 2 : 0.9), vel, { pan: L.kind === 'echo' ? ((rel + i) % 2 ? 0.6 : -0.6) : 0.3 }));
          if (L.kind === 'echo') {
            const up = fold(lad[(d + 2) % lad.length], 57, 76);
            add(Math.min(15, i + 3), (t) => this.rig.note('layer', part, up, t, this.sd * 2, vel * 0.55, { pan: (rel + i) % 2 ? -0.7 : 0.7 }));
          }
        }
      } else if (L.kind === 'cascade') {
        if (rel % 4 !== 3) continue;
        const lad = ladder(chord.pad, 52, 10).filter((m) => m <= 76).reverse();
        const from = this.recipe.cascadeFrom;
        for (let i = 0; i < 6; i++) {
          const midi = lad[(from + i) % lad.length];
          add(10 + i, (t) => this.rig.note('layer', part, midi, t, this.sd * 2.5, vel * (1 - i * 0.08), { pan: 0.6 - i * 0.22 }));
        }
      } else if (L.kind === 'gong') {
        if (rel % L.every !== 0) continue;
        const midi = fold(chord.bass, 33, 44);
        add(0, (t) => this.rig.note('layer', { voice: 'fm', patch: 'gong' }, midi, t, info.barDur * 0.9, vel, {}));
      } else if (L.kind === 'swell') {
        if (!info.chordStart) continue;
        const n = snap(melodyNote(L.notes[info.ci % L.notes.length]), chord);
        add(0, (t) => this.rig.note('layer', part, n, t, info.barDur * info.chordBars * 0.95, vel, { bright: 0.55, attack: info.barDur * 0.8 }));
      } else if (L.kind === 'edit') {
        const kit = this.kitFor(this.bpm);
        if (!kit || rel % 4 !== 3) continue;
        const n = this.rng.int(4, 10);
        add(12, (t) => this.rig.hit(kit, 'snare', t, 0.55 * fade, { retrig: { n, div: n * 1.4, curve: 0.82, pitch: this.rng.pick([7, 12, -12]) } }));
      }
    }
  }

  // ------------------------------------------------------------------ the end of the record

  finalRunout(rel, info) {
    const { add, barDur } = info;
    const P = this.track.parts;
    // a player who crossed before the last cameo ran out still hears the one A alone, a bar before everything answers it
    if (rel === 0 && !this.saidA) this.lone = 1;
    // the last part of the finale: the single A, from here until it has rung out after the needle lifts
    if (rel === 0) (this.cues || (this.cues = [])).push({ t0: info.t, t1: info.t + barDur * ((this.lone || 0) + (this.quick ? 2 : 4)) + 1.6, part: 'final', index: 0, levelId: this.track.id });
    if (this.lone) {
      if (rel === 0) { add(0, (t) => { this.rig.tune = 0; this.oneA(t, barDur * 0.98); }); return; }
      rel -= this.lone;
    }
    if (rel === 0) {
      this.log({ t: info.t, kind: 'final-a' });
      add(0, (t) => {
        const d = barDur * 4;
        this.rig.tune = 0;
        this.rig.note('bass', { voice: 'fm', patch: 'subBass' }, 33, t, d, 0.8);
        this.rig.chord('pad', P.pad, [45, 57], t, d, 0.6, { attack: 0.05, bright: 0.6 });
        this.rig.note('pad2', P.pad2, 57, t, d, 0.42);
        this.rig.note('theme', P.theme, 69, t, d, 0.55);
        this.rig.note('counter', { voice: 'keys' }, 69, t, d, 0.6);
        this.rig.note('comp', { voice: 'keys' }, 57, t + 0.015, d, 0.55);
        this.rig.note('layer', { voice: 'fm', patch: 'gong' }, 45, t, d, 0.6);
        const kit = this.kitFor(this.bpm);
        this.rig.hit(kit, 'crash', t, 0.6); this.rig.hit(kit, 'kick', t, 0.9);
      });
    } else if (rel === (this.quick ? 2 : 4)) {
      add(0, (t) => { this.log({ t, kind: 'needle-lift' }); if (this.hooks.onLift) this.hooks.onLift(t); this.silent = true; });
    }
  }

  // ------------------------------------------------------------------ the run-out groove: the next record's tempo

  runPulse(until, now) {
    const p = this.pulse;
    if (!p) return;
    while (p.t < until) {
      if (p.t >= now - 0.05) {
        const kit = this.track.kit ? this.rig.kit(this.track.kit, this.bpm) : this.rig.kit('gabbro', this.bpm);
        const rise = Math.min(1, 0.35 + p.n / 24);
        this.rig.hit(kit, p.n % 4 === 0 ? 'kick' : 'rim', p.t, (p.n % 4 === 0 ? 0.62 : 0.4) * rise);
      }
      p.t += p.period; p.n++;
    }
  }
}

/** channels a written cut may shut (rig gates) */
const GATED = ['drums', 'bass', 'acid', 'pad', 'drone', 'lead', 'comp', 'tex', 'piece', 'piece2', 'harm', 'ground', 'whistle', 'ring'];

const pcOf = (name) => pc({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[name[0]] + (name[1] === '#' ? 1 : name[1] === 'b' ? -1 : 0));
const melodyNote = (name) => melody([name + ' . . . . . . . . . . . . . . .'])[0].midi;

export const DEFAULT_LAYERS = Object.freeze({
  trig: { kind: 'arp', voice: 'fm', patch: 'stoneMallet', vel: 0.28, bars: ['0 . . 2 . . 4 . . 1 . . 3 . . .', '0 . . 2 . . 4 . . 5 . . 3 . 1 .'] },
  cairn: { kind: 'edit' },
  lochan: { kind: 'echo', voice: 'fm', patch: 'droplet', vel: 0.3, bars: ['~ . . . . . . . . . 0 . . . . .', '~ . . . . . . . 1 . . . . . 3 .'] },
  waterfall: { kind: 'cascade', voice: 'fm', patch: 'stoneMallet', vel: 0.28 },
  bothy: { kind: 'bothy' },
  stone: { kind: 'gong', vel: 0.5, every: 4 },
  crag: { kind: 'edit' },
  summit: { kind: 'swell', voice: 'strings', vel: 0.4, notes: ['E5', 'C#5', 'D5', 'E5'] },
});
