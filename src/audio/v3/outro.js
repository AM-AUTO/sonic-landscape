/**
 * THE RECORD: after the gate the route that was rolled is played back in a few seconds (state.playback). The stylus reads
 * the journey, every mark along it strikes again in key and on the grid, and the side ends by turning into the next one:
 * its tempo, its opening chord, the head of its tune. After VIII all eight go by, one sheet each, before the last A.
 */
import { TRACKS } from './tracks/index.js';
import { melody, fold, ladder } from './notation.js';
import { snap } from './sequencer.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const fin = (v, d) => (Number.isFinite(v) ? v : d);
const fm = (patch) => ({ voice: 'fm', patch });

export class Outro {
  constructor(score) {
    this.score = score;
    this.active = false;
  }

  reset() { this.active = false; this.queue = []; this.seen = new Set(); this.sheet = -1; this.turned = false; this.ended = false; this.nextT = 0; }

  /** one update with the record playing */
  frame(pb, now) {
    const score = this.score, seq = score.seq, track = score.track;
    if (!this.active) {
      this.reset();
      this.active = true;
      if (seq.final) seq.holding = true;          // the last A waits for the whole record
      score.log({ t: now, kind: 'record', seconds: fin(pb.seconds, 14) });
    }
    const secs = Math.max(4, fin(pb.seconds, 14));
    const u = clamp(fin(pb.u, 0), 0, 1);
    const left = (1 - u) * secs;

    const marks = pb.marksPassed || (pb.sample && pb.sample.marksPassed) || [];
    for (const m of marks) {
      const key = `${m.t}|${m.x}|${m.y}|${m.kind}|${m.type}`;
      if (this.seen.has(key)) continue;
      this.seen.add(key);
      this.queue.push(m);
    }
    while (this.queue.length > 10) {               // too many to hear: let the small ones go by
      const i = this.queue.findIndex((m) => m.kind !== 'poi' && m.kind !== 'gate');
      this.queue.splice(Math.max(0, i), 1);
    }
    if (this.queue.length && now + 0.1 >= this.nextT) {
      const at = Math.max(seq.nextGrid(now + 0.01, 1), this.nextT);
      this.mark(this.queue.shift(), at);
      this.nextT = at + seq.sd * 0.9;
    }

    if (seq.final) this.album(u, secs, now);
    else this.turn(left, now);
    if (seq.final && left <= 4) this.finish();
  }

  /** the record has finished or was skipped */
  end() {
    if (!this.active) return;
    this.active = false;
    const seq = this.score.seq;
    if (!seq) return;
    seq.journey = false;
    if (seq.final) this.finish();
  }

  finish() {
    if (this.ended) return;
    this.ended = true;
    const seq = this.score.seq;
    seq.journey = false;
    seq.release();
  }

  mark(m, t) {
    const score = this.score, seq = score.seq, rig = score.rig, pieces = score.pieces;
    const c = seq.chord || score.track.chords.main[0];
    const sd = seq.sd, o = pieces.o;
    const lad = ladder(c.pad, 55, 8).map((x) => fold(x, 55, 76));
    const tone = fold(c.stab[0], 55, 71);
    const kit = score.kit();
    const n = (part, midi, at, dur, vel, opts) => rig.note('piece', part, midi, at, dur, vel, opts);
    score.log({ t, kind: 'mark', mark: m.kind, type: m.type });
    if (m.kind === 'gate') {
      rig.chord('piece', fm('stab'), c.stab, t, sd * 8, 0.55);
      rig.hit(kit, 'crash', t, 0.75);
    } else if (m.kind === 'poi') {
      rig.hit(kit, 'kick', t, 0.8);
      switch (m.type) {
        case 'trig': [0, 2, 4].forEach((k, i) => n(o.mallet, lad[k], t + i * sd, sd * 2, 0.6)); break;
        case 'cairn': pieces.scatter(t, 6, 0.8); break;
        case 'lochan': n(fm('droplet'), tone, t, sd * 3, 0.75, { pan: -0.5 }); n(fm('droplet'), tone, t + sd * 3, sd * 3, 0.4, { pan: 0.5 }); break;
        case 'waterfall': [7, 5, 3, 1].forEach((k, i) => n(o.mallet, lad[k], t + i * sd * 0.5, sd * 2, 0.55)); break;
        case 'bothy': rig.chord('piece', o.warm, c.stab, t, sd * 8, 0.42, { attack: 0.1 }); break;
        case 'stone': pieces.gong(t, 3, 0.8); break;
        case 'crag': pieces.ricochet(t, 0.7); break;
        case 'summit': rig.chord('piece', o.lead, [...c.stab, c.stab[0] + 12].map((x) => fold(x, 55, 76)), t, sd * 10, 0.55); rig.hit(kit, 'crash', t, 0.8); rig.sub(t, fold(c.bass, 31, 43), 1.5, 0.6); break;
        default: n(o.mallet, tone, t, sd * 4, 0.55);
      }
    } else if (m.kind === 'land') { rig.hit(kit, 'kick', t, 0.6); rig.sub(t, fold(c.bass, 31, 43), 0.4, 0.4); }
    else if (m.kind === 'skim') n(fm('droplet'), snap(fold(tone + 7, 55, 76), c), t, sd * 2, 0.55);
    else if (m.kind === 'hit') { n(fm('clank'), tone, t, 0.15, 0.55); rig.hit(kit, 'rim', t, 0.7); }
    else rig.hit(kit, 'rim', t, 0.5);
  }

  /** the last bar: the next record's tempo, its opening chord, the head of its tune */
  turn(left, now) {
    if (this.turned) return;
    const score = this.score, seq = score.seq;
    const next = score.neighbour(score.track, 1);
    if (!next) return;
    const bar = 240 / next.bpm;
    if (left > Math.min(3.2, bar + 0.3)) return;
    this.turned = true;
    seq.journey = true;                          // this side's own harmony makes way
    const t = seq.nextGrid(now + 0.02, 1);
    this.sleeve(next, t, bar, 60 / next.bpm / 4, 1);
    score.log({ t, kind: 'turn', to: next.id, bpm: next.bpm });
  }

  /** the last side: every sheet in playing order, one after another across everything but the last four seconds */
  album(u, secs, now) {
    if (this.ended) return;
    const span = Math.max(8, secs - 4);
    const order = this.score.order, n = order.length;
    const i = Math.min(n - 1, Math.floor((u * secs) / span * n));
    if (i <= this.sheet || (u * secs) >= span) return;
    this.sheet = i;
    const seq = this.score.seq;
    seq.journey = true;
    const t = seq.nextGrid(now + 0.02, 2);
    const track = TRACKS[order[i]];
    this.sleeve(track, t, span / n, seq.sd, 0.85);
    this.band(track, t, span / n);
    this.score.log({ t, kind: 'record-sheet', of: track.id });
  }

  /** the last record passes each side with its own drumming under it: the album replayed at full strength */
  band(track, t, dur) {
    const rig = this.score.rig, seq = this.score.seq, sd = seq.sd;
    if (!track.kit || !track.signature) { rig.note('layer', fm('gong'), fold(track.chords.main[0].bass, 40, 51), t, dur, 0.7); return; }
    const kit = rig.kit(track.kit, seq.bpm), pat = seq.drumsOf(track.signature, track);
    const bars = Math.max(1, Math.floor(dur / (sd * 16)));
    for (let b = 0; b < bars; b++) for (let i = 0; i < 16; i++) {
      const at = t + (b * 16 + i) * sd;
      for (const h of pat.hits[i]) rig.hit(kit, h.name, at, h.vel * 0.9);
      const x = pat.slices && pat.slices[i];
      if (x) rig.slice(kit, x.i, at, x.vel * 0.85, { rate: Math.pow(2, x.pitch / 12), reverse: x.reverse, dur: sd * 2 });
    }
  }

  /** a record in one gesture: its first chord, its root, the first notes of its tune in its own voice */
  sleeve(track, t, dur, sd, level) {
    const rig = this.score.rig, c = track.chords.main[0];
    const P = track.parts;
    if (rig.stylus) rig.safe(() => rig.stylus.setHarmony([fold(c.bass, 40, 52), ...c.pad.slice(1).map((m) => fold(m, 64, 83))], t, 0.09));
    rig.chord('pad', P.pad, c.pad, t, dur * 0.96, Math.min(0.9, (P.pad.vel || 0.5) * 1.25) * level, { attack: 0.04, bright: 0.6 });
    rig.note('bass', fm('subBass'), fold(c.bass, 31, 43), t, dur * 0.7, 0.7 * level);
    const notes = melody([track.theme.call[0]]).slice(0, 4);
    const first = notes.length ? notes[0].step : 0;
    for (const n of notes) {
      const at = t + (n.step - first) * sd;
      if (at < t + dur) rig.note('theme', P.theme, n.midi, at, Math.min(n.dur * sd, t + dur - at), Math.min(1, P.theme.vel * 1.2) * level, { bright: 0.7, attack: 0.02 });
    }
    rig.hit(this.score.kit(), 'kick', t, 0.75 * level);
    rig.hit(this.score.kit(), 'crash', t, 0.4 * level);
  }
}
