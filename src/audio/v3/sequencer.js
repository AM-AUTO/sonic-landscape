/**
 * The arranger and transport. It owns the 16th-note grid, reads the written material of a track (tracks/<id>.js) bar by
 * bar, and plays it through the rig. Play decides which section it is in, which instruments have joined and how hard the
 * written parts are cut up; it never invents notes outside what is written or the chord of the moment.
 *
 *   - sections change on 4-bar lines (only the run-out may start on any bar line; it restarts the phrase there)
 *   - every 8 bars a new "phrase recipe" (which variant of each part, fills, a stray chord fleck) is drawn from the
 *     session seed, and may not repeat an earlier recipe more than once
 *   - POI set pieces add their own events into each bar's plan through hooks.onBar
 */
import { melody, drumBar, pc, ladder, nearestPc, fold } from './notation.js';

export const LOOKAHEAD = 0.15;
const SLICE_STEPS = 2;   // a break slice is an eighth

/** scale degree above (or below, for negatives) a root: 1 = root, 5 = fifth, 8 = octave, -2 = one scale step down */
export function degreeNote(root, deg, scale) {
  const sc = scale.includes(pc(root)) ? scale : null;
  if (!sc) return root + ({ 1: 0, 3: 7, 5: 7, 7: 7, 8: 12 }[deg] ?? (deg < 0 ? -5 : 0));
  let n = deg > 0 ? deg - 1 : deg + 1;   // steps
  let m = root;
  const dir = Math.sign(n);
  while (n !== 0) { m += dir; if (sc.includes(pc(m))) n -= dir; }
  return m;
}

export class Sequencer {
  constructor(rig, track, { rng, log = () => {}, hooks = {}, album = null, nextBpm = null, scale = null } = {}) {
    this.rig = rig; this.track = track; this.rng = rng; this.log = log; this.hooks = hooks;
    this.album = album;               // {id: track}: ghosts and cameos come from other tracks
    this.nextBpm = nextBpm;
    this.form = 0; this.woken = new Set(); this.gateOpen = false; this.complete = false;
    this.energy = 0; this.stillT = 0; this.bothy = false; this.air = false;
    this.playerLeadBar = -9; this.near = null;
    this.section = null; this.step = 0; this.bar = -1; this.origin = 0; this.tNext = 0; this.plan = null;
    this.bpm = track.bpm; this.history = []; this.recipeN = 0; this.seqCount = 0;
    this.segments = [];               // tempo map for the clock: {t, beat, bpm}
    this.pulse = null; this.silent = false; this.journey = false; this.holding = false; this.finalFrom = null; this.quick = false; this.melodyCache = new Map(); this.drumCache = new Map();
    this.bars = 0;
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
  release() { if (this.holding) { this.holding = false; this.quick = true; } }
  /** the start time of the first bar not yet planned */
  upcomingBar() { return this.tNext + ((16 - (this.step % 16)) % 16) * this.sd; }

  clock(now) {
    let s = this.segments[0] || { t: now, beat: 0, bpm: this.bpm };
    for (const x of this.segments) if (x.t <= now) s = x;
    const beat = Math.max(0, s.beat + ((now - s.t) * s.bpm) / 60);
    return { bpm: s.bpm, beat, phase: beat - Math.floor(beat), bar: Math.floor(beat / 4), section: this.section };
  }

  // ------------------------------------------------------------------ form

  want() {
    if (this.complete) return 'runout';
    if (this.gateOpen) return 'peak';
    if (this.form <= 0) return 'wander';
    const keys = Object.keys(this.track.sections).filter((k) => k.startsWith('key')).sort();
    return keys[Math.min(this.form, keys.length) - 1] || 'wander';
  }

  enter(name, t) {
    const prev = this.section;
    this.section = name; this.origin = this.bar; this.recipe = null;
    const S = this.track.sections[name];
    const bpm = name === 'runout' ? this.bpm : (S.bpm || this.track.bpm);
    if (bpm !== this.bpm) {
      const last = this.segments[this.segments.length - 1];
      this.segments.push({ t, beat: last.beat + ((t - last.t) * last.bpm) / 60, bpm });
      if (this.segments.length > 8) this.segments.shift();
      this.bpm = bpm;
    }
    this.log({ t, kind: 'section', name, from: prev, bar: this.bar, bpm, form: this.form });
    this.rig.duck(0, t);
    if (this.hooks.onSection) this.hooks.onSection(name, prev, t, S);
    if (name === 'runout') {
      this.runoutT = t;
      if (!this.track.final && this.nextBpm) this.pulse = { t, period: 60 / this.nextBpm, n: 0 };
    }
  }

  // ------------------------------------------------------------------ a bar

  beginBar(t) {
    this.bar++;
    const rel0 = this.bar - this.origin;
    const want = this.want();
    if (this.section === null) this.enter(want, t);
    else if (want !== this.section && (want === 'runout' || rel0 % 4 === 0)) this.enter(want, t);
    const rel = this.bar - this.origin;
    const S = this.track.sections[this.section];
    const plan = Array.from({ length: 16 }, () => []);
    this.plan = plan;
    const add = (step, fn) => { if (step >= 0 && step < 16) plan[step].push(fn); };

    // chord of this bar
    const loop = this.track.chords[S.chords || 'main'];
    const lenOf = (c) => S.barsPerChord || c.bars;
    const total = loop.reduce((a, c) => a + lenOf(c), 0);
    let pos = rel % total, ci = 0;
    while (pos >= lenOf(loop[ci])) { pos -= lenOf(loop[ci]); ci++; }
    const chord = loop[ci];
    this.chord = chord; this.chordPos = pos; this.chordBars = lenOf(chord);

    if (!this.recipe || rel % 8 === 0) this.recipe = this.newRecipe(S);
    const info = { t, bar: this.bar, rel, chord, chordStart: pos === 0, chordBars: this.chordBars, sd: this.sd, barDur: this.barDur, section: this.section, S, add };
    this.info = info;

    if (pos === 0) {
      this.log({ t, kind: 'chord', sym: chord.sym, bar: this.bar });
      if (this.hooks.onChord) this.hooks.onChord(chord, t, this.chordBars * this.barDur);
    }

    if (this.track.final && this.section === 'runout' && !this.holding) {
      if (this.finalFrom === null) this.finalFrom = this.bar;
      this.finalRunout(this.bar - this.finalFrom, info);
      if (this.hooks.onBar) this.hooks.onBar(info);
      return;
    }
    // while the record is turning over, only the common tone and a light step carry on
    if (this.journey) { this.partA(info, 1); this.partDrums(info, 0.6, rel); this.bars++; return; }

    // the run-out thins itself bar by bar
    const fade = this.section === 'runout' ? Math.max(0.45, 1 - rel * 0.07) : 1;
    const strip = this.stillT > 2 && this.section !== 'runout';
    const solo = this.bothy;
    this.stripped = strip;

    this.partPad(info, fade, strip, solo);
    if (!strip && !solo) {
      this.partBass(info, fade);
      this.partDrums(info, fade, rel);
      this.partComp(info, fade);
      this.partSeq(info, fade);
      this.partLayers(info, fade);
    } else if (strip && !solo) this.partStill(info);
    this.partTheme(info, fade, strip, solo);
    if (!solo) {
      if (!strip && !chord.cameo) this.partCounter(info, fade);
      this.partA(info, fade);
      this.partGhost(info, strip);
      this.partFleck(info);
    }
    if (this.hooks.onBar) this.hooks.onBar(info);
    this.bars++;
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

  voiced(chord, v) {
    const p = chord.pad.slice();
    if (v === 1 && p.length > 3) p.splice(p.length - 2, 1, p[p.length - 2] - 12);   // drop the second voice from the top
    if (v === 2) p[0] = p[0] >= 43 ? p[0] - 12 : p[0] + 12 > p[1] ? p[0] : p[0] + 12;
    return [...new Set(p)].sort((a, b) => a - b);
  }

  partPad(info, fade, strip, solo) {
    const { S, chord, add, barDur } = info;
    const long = this.chordBars >= 2 && this.chordPos === Math.floor(this.chordBars / 2);
    if (!(info.chordStart || info.rel === 0 || long)) return;
    const vi = this.recipe.voicing[info.rel % 4];
    const voicing = this.voiced(chord, long ? (vi + 1) % 3 : vi);
    const left = (this.chordBars - this.chordPos) * barDur;
    const dur = (long ? left : Math.min(left, barDur * (this.chordBars >= 2 ? Math.ceil(this.chordBars / 2) : this.chordBars))) * 1.03;
    const scale = (long ? 0.8 : 1) * fade * (solo ? 0.3 : 1) * (strip ? 0.85 : 1);
    const bright = Math.min(1, S.bright * (0.7 + 0.6 * this.energy));
    const P = this.track.parts;
    add(0, (t) => {
      if (S.pad && P.pad) this.rig.chord('pad', P.pad, voicing, t, dur, P.pad.vel * S.pad * scale, { bright, attack: long ? 0.9 : Math.min(0.6, barDur * 0.15) });
      if (S.pad2 && P.pad2) this.rig.chord('pad2', P.pad2, voicing.slice(1), t + 0.02, dur, P.pad2.vel * S.pad2 * scale, { bright: bright * 0.8, attack: 0.9 });
    });
  }

  bassBars(S) {
    const names = S.bass || [];
    return names.length ? this.track.bass[names[this.recipe.bass[Math.floor(this.info.rel / 2) % 4] % names.length]] : null;
  }

  partBass(info, fade) {
    const { S, chord, add, rel } = info;
    if (!S.bass || (this.recipe.drop === rel % 8 && this.recipe.dropWhat === 'bass' && this.section !== 'peak')) return;
    const bars = this.bassBars(S);
    if (!bars) return;
    const toks = bars[rel % bars.length].split(/\s+/);
    const P = this.track.parts.bass;
    const acid = P.voice === 'acid' || (S.bass[0] === 'run' && this.section === 'peak');
    const part = acid ? { voice: 'acid' } : P;
    if (acid) add(0, (t) => this.rig.acidSet({ cutoff: 260 + 1500 * S.bright * (0.4 + 0.6 * this.energy), res: 0.62 + 0.25 * this.energy, env: 0.5 + 0.4 * this.energy, drive: 0.35 + S.fx.crunch }, t));
    for (let i = 0; i < 16; i++) {
      const tk = toks[i];
      if (tk === '.' || tk === '~') continue;
      const m = /^(-?\d+)([!/]*)$/.exec(tk);
      if (!m) continue;
      let n = 1;
      while (i + n < 16 && toks[i + n] === '.') n++;
      // a bare hold at the end of a bar carries into the next
      // over a borrowed chord only root, fifth and octave are safe
      const midi = fold(degreeNote(chord.bass, Number(m[1]), chord.cameo ? [] : this.track.scale), 26, 55);
      const accent = m[2].includes('!'), slide = m[2].includes('/');
      add(i, (t) => this.rig.note('bass', part, midi, t + this.human(0.4), n * this.sd * (acid ? (slide ? 1.05 : 0.7) : 0.94), (acid ? 0.72 : P.vel) * fade * (accent ? 1 : 0.85), { accent, slide }));
    }
  }

  drumsOf(name) {
    let d = this.drumCache.get(name);
    if (!d) { d = drumBar(this.track.drums[name]); this.drumCache.set(name, d); }
    return d;
  }

  kitFor(sectionBpm) {
    const t = this.track;
    const name = t.drillKit && this.section === 'peak' ? 'drill' : t.kit;
    return name ? this.rig.kit(name, sectionBpm) : null;
  }

  playDrums(info, pat, vel, { hitsOnly = false, noKick = false } = {}) {
    const { add } = info;
    const kit = this.kitFor(this.bpm);
    if (!kit) return;
    const t0 = this.track;
    const e = this.energy;
    const drill = !!(t0.drill || (t0.drillKit && this.section === 'peak'));
    for (let i = 0; i < 16; i++) {
      for (const h of pat.hits[i]) {
        if (noKick && h.name === 'kick') continue;
        const late = h.name === 'snare' ? t0.lazy || 0 : 0;
        add(i, (t) => {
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
      add(i, (t) => {
        const o = { rate: Math.pow(2, s.pitch / 12), reverse: s.reverse, dur: span * this.sd };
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
    const amt = { cruachan: 0.34, cuillin: 0.2, nevis: 0.22, corryvreckan: 0.12, rannoch: 0.14 }[this.track.id];
    if (amt) this.rig.duck(this.section === 'peak' ? amt * 1.3 : amt, t);
  }

  partDrums(info, fade, rel) {
    const { S, add } = info;
    if (!S.drums || !S.drums.length) return;
    const r = this.recipe;
    const b = rel % 8;
    let name = S.drums[r.drum[b] % S.drums.length];
    const changing = rel % 4 === 3 && this.want() !== this.section;
    const fills = S.fills || [];
    if (fills.length && b === 3 && r.fill[0] >= 0) name = fills[r.fill[0] % fills.length];
    if (fills.length && (b === 7 || changing)) name = fills[Math.max(0, r.fill[1]) % fills.length];
    this.drumName = name;
    const pat = this.drumsOf(name);
    const noHat = r.drop === b && r.dropWhat === 'hat';
    const vel = fade * (this.section === 'peak' ? 1 : 0.9);
    this.playDrums(info, noHat ? { hits: pat.hits.map((a) => a.filter((h) => h.name !== 'hat')), slices: pat.slices } : pat, vel);
    if (S.over && !(fills.length && b === 7)) this.playDrums(info, this.drumsOf(S.over), vel * 0.7, { hitsOnly: true });
    const kit = this.kitFor(this.bpm);
    // speed adds hats
    if (this.energy > 0.45 && !noHat) {
      for (let i = 0; i < 16; i++) {
        if (pat.hits[i].some((h) => h.name === 'hat' || h.name === 'ride')) continue;
        add(i, (t) => this.rig.hit(kit, 'hat', t + this.human(), (this.energy - 0.4) * (i % 2 ? 0.42 : 0.62)));
      }
    }
    // stray ghost notes, different every phrase
    for (const g of r.ghosts) if (g.bar === b) add(g.step, (t) => this.rig.hit(kit, 'ghost', t + this.human(2), 0.2 + 0.12 * this.energy));
    if (rel === 0 && this.section !== 'wander') add(0, (t) => this.rig.hit(kit, 'crash', t, this.section === 'peak' ? 0.75 : 0.4));
    // the bar before a change: a swell of noise that falls away on the line
    if (changing) add(0, (t) => this.rig.riser(t, info.barDur * 0.98, { f0: 300, f1: this.want() === 'peak' ? 9000 : 4200, gain: this.want() === 'peak' ? 0.34 : 0.16, ch: 'tex' }));
  }

  /** standing still: only a distant pulse remains on tracks that have a kit */
  partStill(info) {
    const kit = this.kitFor(this.bpm);
    if (kit && info.rel % 2 === 0) info.add(0, (t) => this.rig.hit(kit, 'rim', t, 0.16));
  }

  partComp(info, fade) {
    const { S, chord, add, rel } = info;
    if (!S.comp || (this.recipe.drop === rel % 8 && this.recipe.dropWhat === 'comp')) return;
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
        add(i, (t) => this.rig.chord('comp', P, chord.stab, t + this.human(), Math.min(n, 2) * this.sd * 0.8, v * 0.8, { bright: S.bright }));
      } else {
        const d = Number(tk);
        if (!Number.isFinite(d) || !lad.length) continue;
        const midi = fold(lad[d % lad.length], 48, 76);
        add(i, (t) => this.rig.note('comp', P, midi, t + this.human(1.5), Math.max(0.12, n * this.sd * 1.2), P.vel * fade * (i % 4 ? 0.8 : 1)));
      }
    }
  }

  partSeq(info, fade) {
    const { S, add } = info;
    if (!S.seq || !this.track.seq) return;
    const notes = this.seqNotes || (this.seqNotes = melody([this.track.seq.notes.split(' ').concat(Array(11).fill('~')).join(' ')]).map((n) => n.midi));
    const P = this.track.parts.arp;
    for (let i = 0; i < 16; i++) {
      add(i, (t) => {
        const k = this.seqCount++ % notes.length;
        const lift = k === this.recipe.seqLift && Math.floor(this.seqCount / 20) % 2 === 1 ? 12 : 0;
        this.rig.note('arp', P, notes[k] + lift, t, this.sd * 0.8, P.vel * S.seq * fade * (k === 0 ? 1 : 0.62), { bright: S.bright });
      });
    }
  }

  themeNotes(which) {
    let m = this.melodyCache.get(which);
    if (!m) { m = melody(which === 'counter' ? this.track.counter : this.track.theme[which]); this.melodyCache.set(which, m); }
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
      const midi = n.midi + octave;
      const dur = n.dur * aug * this.sd;
      info.add(i, (t) => this.rig.note(role, part, midi, t + this.human(0.6), Math.max(0.1, dur * 0.98), vel * (i % 4 === 0 ? 1 : 0.88), opts));
      if (pickup && k === 0 && i === 0) info.add(14, (t) => this.rig.note(role, part, midi, t, this.sd * 1.5, vel * 0.4, opts));
    }
  }

  partTheme(info, fade, strip, solo) {
    const { S, rel } = info;
    let mode = S.theme;
    const P = this.track.parts.theme;
    if (info.chord.cameo) { if (!solo) this.partCameo(info); return; }
    if (strip) mode = 'slow';
    if (solo) mode = 'full';
    if (!mode) return;
    if (!solo && !strip && this.bar - this.playerLeadBar < 2) return;    // the player has the tune
    const p8 = rel % 8;
    let which = null, b = 0, aug = S.augment || 1;
    if (mode === 'full') {
      const r = Math.floor(rel / aug) % 8;
      which = r < 4 ? 'call' : 'answer'; b = r % 4;
      if (aug > 1) { b = (Math.floor(rel / aug) % 4) * aug + (rel % aug); which = Math.floor(rel / aug) % 8 < 4 ? 'call' : 'answer'; b = (Math.floor(rel / aug) % 4) * aug + (rel % aug); }
    } else if (mode === 'fragment') {
      // the signature: the head of the theme, then an answer to it four bars later
      if (p8 === 0 || p8 === 1) { which = 'call'; b = p8; }
      else if (p8 === 4 || p8 === 5) { which = this.recipe.answer ? 'answer' : 'call'; b = this.recipe.answer ? p8 - 4 : p8 - 2; }
    } else if (mode === 'slow') {
      // half speed, one bar of the tune in two, then room
      if (p8 < 2) { which = 'call'; aug = 2; b = p8; } else if (p8 >= 4 && p8 < 6) { which = 'answer'; aug = 2; b = p8 - 4; }
    }
    if (!which) return;
    const notes = this.themeNotes(which);
    const part = P;
    const vel = P.vel * fade * (mode === 'slow' ? 0.72 : 1) * (mode === 'fragment' ? 0.85 : 1);
    this.playPhraseBar(info, notes, b, { aug, part, vel, pickup: this.recipe.theme === 2 && b === 0 && mode !== 'slow', holdLast: this.recipe.theme === 1 && b === 3 && mode === 'full', opts: { bright: S.bright, detune: this.bend || 0 } });
    if (P.pair) this.playPhraseBar(info, notes, b, { aug, part, vel: vel * 0.3, role: 'comp', opts: {} });
    if (S.double) this.playPhraseBar(info, notes, b, { aug, part: this.track.parts.pad2 || part, vel: vel * 0.5, role: 'counter', octave: S.double > 0 ? -12 : S.double, opts: { bright: S.bright } });
    if (this.woken.has('bothy')) {
      const L = this.track.layers.bothy || { voice: 'fm', patch: 'glassEP', vel: 0.3, octave: -12 };
      this.playPhraseBar(info, notes, b, { aug, part: L, vel: L.vel * fade, role: 'layer', octave: L.octave || -12 });
    }
    if (p8 === 0 || p8 === 4) info.add(0, (t) => this.log({ t, kind: 'theme', phrase: which, by: 'score' }));
  }

  partCounter(info, fade) {
    const { S, rel } = info;
    if (!S.counter || !this.track.counter) return;
    const p8 = rel % 8;
    if (p8 < 4 && this.energy < 0.55 && this.section !== 'peak') return;
    const P = this.track.parts.counter;
    this.playPhraseBar(info, this.themeNotes('counter'), rel % this.track.counter.length, { part: P, vel: P.vel * fade, role: 'counter', aug: S.augment || 1, opts: { bright: S.bright } });
  }

  /** the common tone, in this track's own voice */
  partA(info, fade) {
    const a = this.track.a;
    if (!a) return;
    const every = a.every, base = Math.floor(a.step / 16);
    if (info.rel % every !== base % every) return;
    const part = { voice: a.voice, patch: a.patch };
    const play = (step) => info.add(step, (t) => this.rig.note('a', part, a.midi, t, a.len * this.sd, a.vel * fade, { bright: 0.3, attack: 0.6, env: 'pluck', duty: 0.25 }));
    play(a.step % 16);
    for (const s of a.again || []) play(s);
  }

  /** every sixteen bars a finished track passes through: the Contour Motif in its voice and its rhythm */
  /** Nevis: a bar lent by an earlier record comes with that record's own tune, in its own voice */
  partCameo(info) {
    const other = this.album && this.album[info.chord.cameo];
    if (!other || info.chordPos !== 0 || info.chord.cameo === this.track.id) return;
    const notes = melody([other.theme.call[0]]);
    const P = other.parts.theme;
    this.playPhraseBar(info, notes, 0, { part: P, vel: P.vel * 0.85, role: 'ghost', opts: { bright: 0.6 } });
    info.add(0, (t) => this.log({ t, kind: 'ghost', of: other.id }));
  }
  partGhost(info, strip) {
    const g = this.track.ghost;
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
      const midi = steps[degs[i] % steps.length];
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
        const n = melodyNote(L.notes[Math.floor(rel / 4) % L.notes.length]);
        if (rel % 4 === 0) add(0, (t) => this.rig.note('layer', part, n, t, info.barDur * 3.6, vel, { bright: 0.55, attack: info.barDur * 1.2 }));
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
    if (rel === 0) {
      this.log({ t: info.t, kind: 'final-a' });
      add(0, (t) => {
        const d = barDur * 4;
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
