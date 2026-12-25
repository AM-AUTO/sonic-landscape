import { VoiceBase, TRIM, num } from './base.js';
import { bakeTonesGen, bakeMaterialsGen, MATERIAL_IDS } from './stylus-bake.js';
import { runGen, stepper } from './bake-util.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const tables = new Map();                                     // per sample rate: baked once per page

function* tablesGen(sr) {
  const tones = yield* bakeTonesGen(sr), mats = yield* bakeMaterialsGen(sr);
  return { tones, mats };
}
export function stylusTables(sr) {
  let t = tables.get(sr);
  if (!t) { t = runGen(tablesGen(sr)); tables.set(sr, t); }
  return t;
}

/** The signature voice: the stone as the needle. channels = {harm, ground}. */
export class Stylus extends VoiceBase {
  /** bake the tables ahead of need: returns step(budgetMs = 4) → true when done (ctx.sampleRate) */
  static warm(sr) {
    return tables.has(sr) ? () => true : stepper(tablesGen(sr), (t) => tables.set(sr, t));
  }
  constructor(engine, channels, { seed = 3 } = {}) {
    super(engine, channels.harm, TRIM.stylusHarm);
    this.outGround = new GainNode(this.ctx, { gain: TRIM.stylusGround });
    this.outGround.connect((channels.ground && channels.ground.input) || channels.ground);
    this.node = this._worklet('v3-stylus', { seed, ...stylusTables(this.ctx.sampleRate) }, { numberOfOutputs: 2, outputChannelCount: [2, 2] });
    this.node.connect(this.out, 0);
    this.node.connect(this.outGround, 1);
    this._last = {};
    this.setHarmony([45, 57, 61, 64, 71], 0, 0);
  }
  /** the chord the grains are cut from and the buzz locks to (MIDI notes) */
  setHarmony(midis, t, glide = 0.08) {
    const m = Array.from(midis).filter(Number.isFinite);
    if (m.length) this._send({ type: 'harmony', midis: m, glide: num(glide, 0.08), t: this._t(t) });
    return this;
  }
  /** code: a COVER code or a name ('gravel','heather','water','ice','snow','gabbro','slab','peat','wood','scree'); {ice:true} for frozen water */
  setMaterial(code, t, { ice = false } = {}) {
    let id = typeof code === 'string' ? MATERIAL_IDS[code] : code | 0;
    if (id === undefined || id < 0 || id > 10) id = 0;
    if (ice && (id === 7 || id === 8)) id = 8;
    this._send({ type: 'material', id, t: this._t(t) });
    return this;
  }
  _param(name, v, t, tc) {
    if (!Number.isFinite(v)) return;
    const L = this._last[name];
    if (L !== undefined && Math.abs(L - v) < 0.0015) return;
    this._last[name] = v;
    this.node.parameters.get(name).setTargetAtTime(v, t, tc);
  }
  /** a rate for a 0..1 amount of motion: 4/s barely moving up to 80/s flat out (pass it to drive as `rate`) */
  static rateFor(s) { return 4 * Math.pow(20, clamp(s, 0, 1)); }
  /**
   * call every update: rate grains/s, pos 0..1, dir ±1, slip 0..1, level 0..2, air 0..1; optional top 0..1 (7..14 kHz,
   * default 0.35) and scatter 0..1 (-1, the default, follows the rate). Grain length follows the rate by itself.
   */
  drive({ rate, pos, dir, slip, level, air, top, scatter } = {}, t) {
    const at = this._t(t);
    this._param('rate', clamp(rate, 0, 400), at, 0.012);
    this._param('pos', clamp(pos, 0, 1), at, 0.02);
    if (Number.isFinite(dir) && dir !== 0) this._param('dir', dir < 0 ? -1 : 1, at, 0.001);
    this._param('slip', clamp(slip, 0, 1), at, 0.012);
    this._param('level', clamp(level, 0, 2), at, 0.012);
    this._param('air', clamp(air === true ? 1 : +air, 0, 1), at, 0.012);
    this._param('top', clamp(top, 0, 1), at, 0.05);
    this._param('scatter', clamp(scatter, -1, 1), at, 0.02);
    return this;
  }
  /** hold a cloud of long grains at the current playhead */
  freeze(on, t) { this._param('freeze', on ? 1 : 0, this._t(t), 0.02); return this; }
  allOff(t) {
    const at = this._t(t);
    for (const name of ['rate', 'level', 'slip', 'freeze']) this._param(name, 0, at, 0.04);
  }
  dispose() { super.dispose(); try { this.outGround.disconnect(); } catch (e) { /* gone */ } }
}
