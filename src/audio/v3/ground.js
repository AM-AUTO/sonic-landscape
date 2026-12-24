/**
 * The ground underfoot: what the stone crosses ('cross') and where it arrives ('zone'). Small, short, in key and on the
 * 32nd grid. Each kind has its own gesture (metallic tick, knock, splash grain, held breath ...); the track lends its
 * chord, its mallet voice and its kit, so the same wall knocks differently on every record.
 */
import { ORCHESTRA } from './pieces.js';
import { CHANNELS } from './rig.js';
import { fold } from './notation.js';

export const CROSSINGS = Object.freeze(['burn', 'path', 'railway', 'wall', 'woodedge', 'shore', 'gully', 'crest']);
const fm = (patch) => ({ voice: 'fm', patch });
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export class Ground {
  constructor(rig, { log }) {
    this.rig = rig; this.log = log;
    this.reset(null, null);
  }

  reset(track, seq) {
    this.track = track; this.seq = seq;
    this.o = track ? ORCHESTRA[track.id] || ORCHESTRA.corryvreckan : null;
    this.last = {}; this.lastAny = -9; this.count = 0; this.zoneT = -99; this.zones = new Map();
  }

  /** the next 32nd at or after t */
  at(t) {
    const g = this.seq.nextGrid(t, 1), half = this.seq.sd / 2;
    return g - half >= t ? g - half : g;
  }
  chord() { return this.seq.chord || this.track.chords.main[0]; }
  tone(i, lo = 52, hi = 76) {
    const c = this.chord().stab;
    return fold(c[((i % c.length) + c.length) % c.length], lo, hi);
  }
  kit() { return this.o.kit ? this.rig.kit(this.o.kit, this.seq.bpm, 'kitp') : null; }
  note(part, midi, t, dur, vel, opts) { this.rig.note('piece', part, midi, t, dur, vel, opts); }
  drum(name, t, vel, opts) { const k = this.kit(); if (k) this.rig.hit(k, name, t, vel, opts); }
  noise(t, dur, f0, f1, gain, q = 1, fall = 0.05, ch = 'piece') { this.rig.riser(t, Math.max(0.01, dur), { f0, f1, gain, q, ch, fall }); }

  cross(ev, now) {
    if (!this.seq) return;
    const what = ev.what;
    if (!CROSSINGS.includes(what)) return;
    if (now - this.lastAny < this.seq.sd * 1.5 || now - (this.last[what] ?? -9) < 0.45) return;
    this.lastAny = now; this.last[what] = now;
    const v = 0.55 + 0.45 * clamp(Number.isFinite(ev.power) ? ev.power : (ev.speed || 4) / 10, 0, 1);
    const t = this.at(now + 0.008), sd = this.seq.sd, beat = sd * 4, i = this.count++;
    const up = (ev.dir ?? 1) >= 0;
    this.log({ t, kind: 'cross', what });
    switch (what) {
      case 'burn': {                                   // water: a splash of grain, three drops running off
        this.noise(t, 0.09, 700, 3600, 0.85 * v, 1.2, 0.08);
        for (let k = 0; k < 3; k++) this.note(fm('droplet'), this.tone(2 - k + i, 57, 76), t + 0.03 + k * sd * 0.5, sd, (0.6 - k * 0.12) * v, { pan: (k - 1) * 0.5 });
        break;
      }
      case 'path': {                                   // two soft feet on grit, left and right
        this.noise(t, 0.04, 2600, 1700, 1.3 * v, 0.9, 0.03);
        this.noise(t + sd * 2, 0.04, 2100, 1400, 0.95 * v, 0.9, 0.03);
        this.drum('ghost', t, 0.6 * v); this.drum('ghost', t + sd * 2, 0.45 * v, { rate: 0.85 });
        this.note(this.o.mallet, this.tone(0, 45, 57), t, sd, 0.4 * v);
        break;
      }
      case 'railway': {                                // metal: a double tick, high and hard
        const m = this.tone(2, 64, 76);
        for (const [k, at] of [[0, t], [1, t + sd]]) {
          this.note(fm('clank'), m, at, 0.07, (0.85 - k * 0.15) * v, { pan: k ? 0.35 : -0.35 });
          this.drum('rim', at, (0.85 - k * 0.2) * v, { rate: 1.6 });
        }
        break;
      }
      case 'wall': {                                   // a single wooden knock with body
        this.drum('tom', t, 0.7 * v, { rate: 1.45, dur: 0.14 });
        this.drum('rim', t, 0.6 * v, { rate: 0.7 });
        this.note(fm('stoneMallet'), fold(this.chord().bass, 45, 56), t, 0.12, 0.7 * v);
        break;
      }
      case 'woodedge': {                               // leaves: a rustle closing (in) or opening (out) over a soft third
        this.noise(t, beat * 0.5, up ? 4200 : 1100, up ? 1200 : 4600, 0.65 * v, 0.6, 0.3, 'piece');
        this.note(this.o.warm, this.tone(1, 55, 69), t, beat * 2, 0.45 * v, { attack: 0.2 });
        break;
      }
      case 'shore': {                                  // a slow lap of water and one long drop on the fifth
        this.noise(t, beat * 0.4, 260, 900, 1.5 * v, 0.8, 0.35);
        this.noise(t + beat, beat * 0.4, 700, 280, 0.9 * v, 0.8, 0.3);
        this.note(fm('droplet'), this.tone(2, 52, 69), t + beat * 0.5, beat * 2, 0.75 * v);
        break;
      }
      case 'gully': {                                  // the floor drops: two falling notes and a sinking sweep
        this.note(this.o.mallet, this.tone(2, 55, 67), t, sd * 1.5, 0.6 * v);
        this.note(this.o.mallet, this.tone(0, 43, 55), t + sd * 2, sd * 4, 0.65 * v);
        this.noise(t, beat * 0.6, 2400, 160, 0.5 * v, 2.5, 0.12);
        this.rig.sub(t + sd * 2, fold(this.chord().bass, 33, 44), 0.5, 0.45 * v);
        break;
      }
      case 'crest': {                                  // a held breath: everything leans back, then the air comes in
        const hold = beat;
        this.rig.duck(0.7 * v, t);
        const g = this.rig.gains.drums ?? CHANNELS.drums.gain;
        this.rig.sends('drums', { gain: g * 0.18 }, t, 0.02);
        this.rig.sends('drums', { gain: g }, t + hold * 0.92, 0.02);
        this.noise(t, hold * 0.92, 500, 2400, 0.2 * v, 0.8, 0.015);
        this.note(fm('choir'), this.tone(2, 62, 76), t + hold, beat * 2.5, 0.42 * v, { attack: 0.12 });
        this.drum('crash', t + hold, 0.34 * v);
        break;
      }
      default: break;
    }
  }

  /** arriving somewhere with a name: a three-note sign of its own, from the Contour Motif */
  zone(ev, now) {
    if (!this.seq) return;
    const key = String(ev.id ?? ev.name ?? '');
    if (now - this.zoneT < 6 || now - (this.zones.get(key) ?? -99) < 25) return;
    this.zoneT = now; this.zones.set(key, now);
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    const t = this.seq.nextGrid(now + 0.01, 2), sd = this.seq.sd;
    const order = [[0, 1, 2], [2, 1, 0], [1, 2, 0], [0, 2, 1]][h % 4];
    order.forEach((k, i) => this.rig.note('piece2', this.o.lead, this.tone(k + (h >> 3), 55, 74), t + i * sd * 3, sd * (i === 2 ? 8 : 3), 0.4 - i * 0.03));
    this.noise(t, sd * 8, 300 + (h % 5) * 120, 1800 + (h % 7) * 300, 0.09, 0.9, 0.5, 'tex');
    this.log({ t, kind: 'zone', id: ev.id, name: ev.name });
  }
}
