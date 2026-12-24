/**
 * The lean engine under the v3 score: the same surface the v3 code used on ../engine.js, and nothing else.
 *
 *   channel.input → head → [drive] → [crush] → [low-pass] → [pan] → output (gain) ─┬→ out (ducked) | outFront ─┐
 *                                                                                └→ reverb / delay sends      │
 *   sends → 'v3-space' (16-line FDN reverb + ping-pong tape delay, one worklet) ───────────────────────────→ bus
 *   bus → glue compressor → low-cut 28 Hz → high-cut → 'v3-master' (mono < 120 Hz, limiter, ceiling) → final gain → out
 *
 * Bracketed nodes are only made when a channel first asks for them. No grain cloud, eroding loop or resonators: a `grain`,
 * `erode`, `res` or `chorus` channel setting is accepted and ignored. Gain staging matches the old engine (bus 0.75, same
 * glue compressor); CHANNEL_TRIM stands in for the small-signal gain of its always-on drive stage.
 */
import { Rng, mulberry32 } from '../../core/rng.js';
import { clamp, num, makeCrushCurve } from '../fx/util.js';

const CHANNEL_TRIM = 1.075;
export const REVERB_MIN = 0.8, REVERB_MAX = 14;

const loaded = new WeakMap();
function loadWorklet(ctx) {
  let p = loaded.get(ctx);
  if (!p) { p = ctx.audioWorklet.addModule(new URL('./engine-worklet.js', import.meta.url)); loaded.set(ctx, p); }
  return p;
}

export async function createEngineV3(ctx, { seed = 1 } = {}) {
  if (!ctx.audioWorklet) throw new Error('AudioWorklet unavailable');
  await loadWorklet(ctx);
  const rng = new Rng(seed);
  const now = () => ctx.currentTime;

  // ---------------------------------------------------------------- audit registry (audio.audit())
  const registry = new Map();
  const record = (name, v) => {
    v = Number(v);
    let r = registry.get(name);
    if (!r) registry.set(name, (r = { min: Infinity, max: -Infinity, count: 0 }));
    if (!Number.isFinite(v)) return;
    if (v < r.min) r.min = v;
    if (v > r.max) r.max = v;
    r.count++;
  };
  /** an audited handle on an AudioParam: set(value, t, tc) cancels later events and approaches exponentially */
  const param = (name, ap) => ({
    name, param: ap,
    set(value, t = now(), tc = 0.1) {
      const v = Number(value);
      if (!Number.isFinite(v)) return this;
      record(name, v);
      if (ap) { ap.cancelScheduledValues(t); ap.setTargetAtTime(v, t, Math.max(0.001, num(tc, 0.1))); }
      return this;
    },
  });
  function auditReport() {
    const params = {}, dead = [];
    for (const [name, r] of registry) {
      params[name] = r.count ? { ...r } : { min: 0, max: 0, count: 0 };
      if (r.count < 2 || r.min === r.max) dead.push(name);
    }
    return { params, dead };
  }

  // ---------------------------------------------------------------- noise cache (white / pink / brown, RMS 0.3)
  const noiseCache = new Map();
  function noiseBuffer(kind = 'white', seconds = 2) {
    seconds = clamp(num(seconds, 2), 0.05, 30);
    const key = kind + ':' + seconds.toFixed(2);
    let b = noiseCache.get(key);
    if (b) return b;
    const len = Math.max(64, Math.floor(seconds * ctx.sampleRate));
    b = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = b.getChannelData(0), r = mulberry32((seed * 7919 + kind.length * 104729 + len) >>> 0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0, mean = 0, e = 0;
    for (let i = 0; i < len; i++) {
      const w = r() * 2 - 1;
      if (kind === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
      } else if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w;
      mean += d[i];
    }
    mean /= len;
    for (let i = 0; i < len; i++) { d[i] -= mean; e += d[i] * d[i]; }
    const k = 0.3 / (Math.sqrt(e / len) || 1);
    for (let i = 0; i < len; i++) d[i] = clamp(d[i] * k, -1, 1);
    noiseCache.set(key, b);
    return b;
  }

  const crushCurves = new Map();
  const crushCurve = (bits) => {
    let c = crushCurves.get(bits);
    if (!c) crushCurves.set(bits, (c = makeCrushCurve(bits)));
    return c;
  };
  let driveCurve = null;

  // ---------------------------------------------------------------- master
  const stereo = { numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' };
  const bus = new GainNode(ctx, { gain: 0.75 });
  const glue = new DynamicsCompressorNode(ctx, { threshold: -16, knee: 14, ratio: 2.4, attack: 0.025, release: 0.28 });
  const glueMakeup = new GainNode(ctx, { gain: 1.15 });
  const lowcut = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 28, Q: -3 });
  const highcut = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 17500, Q: -3 });
  const masterNode = new AudioWorkletNode(ctx, 'v3-master', { numberOfInputs: 1, ...stereo });
  const finalGain = new GainNode(ctx, { gain: 0.95 });
  bus.connect(glue); glue.connect(glueMakeup); glueMakeup.connect(lowcut); lowcut.connect(highcut);
  highcut.connect(masterNode); masterNode.connect(finalGain); finalGain.connect(ctx.destination);

  const out = new GainNode(ctx, { gain: 1 });        // ducked bed
  const outFront = new GainNode(ctx, { gain: 1 });   // never ducked
  out.connect(bus); outFront.connect(bus);

  // ---------------------------------------------------------------- reverb + delay
  const space = new AudioWorkletNode(ctx, 'v3-space', { numberOfInputs: 2, ...stereo });
  const sends = { reverb: new GainNode(ctx, { gain: 1 }), delay: new GainNode(ctx, { gain: 1 }) };
  sends.reverb.connect(space, 0, 0); sends.delay.connect(space, 0, 1);
  space.connect(bus);
  const P = (n) => space.parameters.get(n);
  const hSize = param('reverb.size', P('size')), hDamp = param('reverb.damp', P('damp')), hFreeze = param('reverb.freeze', P('freeze')), hRWet = param('reverb.wet', P('rwet'));
  const hTime = param('delay.time', P('time')), hFb = param('delay.feedback', P('fb')), hTone = param('delay.tone', P('tone')), hDWet = param('delay.wet', P('dwet'));
  let size = 4;
  const reverb = {
    input: sends.reverb, output: space,
    /** decay time (s, 0.8..14) approached over about rampSec; no crossfade, no click */
    setSize(seconds, rampSec = 3, t = now()) { size = clamp(num(seconds, 4), REVERB_MIN, REVERB_MAX); hSize.set(size, t, Math.max(0.01, num(rampSec, 3) / 4)); return size; },
    get size() { return size; },
    setDamp(hz, t = now()) { hDamp.set(num(hz, 7500, 300, 20000), t, 0.2); },
    setWet(v, t = now()) { hRWet.set(num(v, 0.8, 0, 2), t, 0.15); },
    /** hold the tail for ever (input shut while held) */
    freeze(on, t = now()) { hFreeze.set(on ? 1 : 0, t, 0.002); },
  };
  const delay = {
    input: sends.delay, output: space,
    setTime(sec, t = now(), tc = 0.05) { hTime.set(num(sec, 0.375, 0.02, 4.5), t, tc); },
    setFeedback(v, t = now()) { hFb.set(num(v, 0.45, 0, 0.94), t, 0.08); },
    setTone(hz, t = now()) { hTone.set(num(hz, 3200, 300, 18000), t, 0.2); },
    setWet(v, t = now()) { hDWet.set(num(v, 0.55, 0, 2), t, 0.15); },
  };

  const hMaster = param('master.gain', finalGain.gain);
  const master = {
    setGain(v, t = now()) { hMaster.set(num(v, 0.95, 0, 1.5), t, 0.05); },
    setLowCut(hz, t = now()) { lowcut.frequency.setTargetAtTime(num(hz, 28, 10, 400), t, 0.1); },
    setHighCut(hz, t = now()) { highcut.frequency.setTargetAtTime(num(hz, 17500, 200, 20000), t, 0.1); },
    setMonoLow(hz) { masterNode.port.postMessage({ monoLow: num(hz, 120, 60, 300) }); },
    duck(amount = 0.5, attack = 0.05, hold = 0.5, release = 1.5, t = now()) {
      amount = num(amount, 0.5, 0, 0.95);
      attack = Math.max(0.005, num(attack, 0.05)); hold = Math.max(0, num(hold, 0.5)); release = Math.max(0.02, num(release, 1.5));
      record('master.duck', amount);
      out.gain.cancelScheduledValues(t);
      out.gain.setTargetAtTime(1 - amount, t, attack / 3);
      out.gain.setTargetAtTime(1, t + attack + hold, release / 3);
    },
  };

  // ---------------------------------------------------------------- channels
  const channels = new Map();
  function channel(name, opts = {}) {
    if (channels.has(name)) { const c = channels.get(name); c.set(opts, now(), 0.01); return c; }
    const input = new GainNode(ctx, { gain: CHANNEL_TRIM });
    const head = new GainNode(ctx, { gain: 1 });          // inserts go after this, so input.disconnect() stays a mute
    const gain = new GainNode(ctx, { gain: 0.8 });
    input.connect(head); head.connect(gain);
    gain.connect(opts.duck === false ? outFront : out);
    const inserts = { drive: null, crush: null, filter: null, pan: null };
    const rewire = (change) => {
      const list = () => [head, inserts.drive && inserts.drive.pre, inserts.crush && inserts.crush.in, inserts.filter, inserts.pan, gain].filter(Boolean);
      const before = list();
      for (let i = 0; i + 1 < before.length; i++) { const a = before[i].tail || before[i]; a.disconnect(); }
      change();
      const after = list();
      for (let i = 0; i + 1 < after.length; i++) (after[i].tail || after[i]).connect(after[i + 1]);
    };
    const H = {};
    const handle = (key, ap) => H[key] || (H[key] = param(`ch.${name}.${key}`, ap));
    const send = (key, v, t, tc) => {
      if (!H[key]) {
        if (!(v > 0)) return;
        const g = new GainNode(ctx, { gain: 0 });
        gain.connect(g); g.connect(sends[key]);
        ch.nodes['send_' + key] = g;
        handle(key, g.gain);
      }
      H[key].set(v, t, tc);
    };
    let crushBits = 0;
    const ch = {
      name, input, output: gain, gain, filter: null, panner: null, nodes: {}, state: {},
      set(v = {}, t = now(), tc = 0.05) {
        if (v.gain !== undefined) handle('gain', gain.gain).set(num(v.gain, 0.8, 0, 3.2), t, tc);
        if (v.reverb !== undefined) send('reverb', num(v.reverb, 0, 0, 2), t, tc);
        if (v.delay !== undefined) send('delay', num(v.delay, 0, 0, 2), t, tc);
        if (v.pan !== undefined) {
          const p = num(v.pan, 0, -1, 1);
          if (!inserts.pan && p !== 0) rewire(() => { inserts.pan = ch.panner = new StereoPannerNode(ctx); });
          if (inserts.pan) handle('pan', inserts.pan.pan).set(p, t, tc);
        }
        if (v.cutoff !== undefined || v.resonance !== undefined) {
          if (!inserts.filter) rewire(() => { inserts.filter = ch.filter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 18000, Q: -3 }); });
          if (v.cutoff !== undefined) handle('cutoff', inserts.filter.frequency).set(num(v.cutoff, 18000, 40, Math.min(20000, ctx.sampleRate * 0.45)), t, tc);
          if (v.resonance !== undefined) handle('resonance', inserts.filter.Q).set(num(v.resonance, -3, -12, 24), t, tc);
        }
        if (v.drive !== undefined) {
          const d = num(v.drive, 0, 0, 1);
          if (!inserts.drive && d > 0) rewire(() => {
            if (!driveCurve) { driveCurve = new Float32Array(2048); for (let i = 0; i < 2048; i++) driveCurve[i] = Math.tanh(8 * ((i / 2047) * 2 - 1)); }
            const pre = new GainNode(ctx, { gain: 1 / 8 }), shaper = new WaveShaperNode(ctx, { curve: driveCurve }), post = new GainNode(ctx, { gain: 1 });
            pre.connect(shaper); shaper.connect(post);
            pre.tail = post;                                      // rewiring only ever cuts an insert's tail
            inserts.drive = { pre, post };
          });
          if (inserts.drive) {
            record(`ch.${name}.drive`, d);
            const k = 1 + d * d * 11;
            inserts.drive.pre.gain.setTargetAtTime(k / 8, t, tc);
            inserts.drive.post.gain.setTargetAtTime(d > 0 ? 0.5 / Math.tanh(0.5 * k) : 1, t, tc);
          }
        }
        if (v.crush !== undefined) {
          const c = num(v.crush, 0, 0, 1), bits = c < 0.02 ? 0 : Math.round(12 - c * 9);
          if (!inserts.crush && bits) rewire(() => {
            const inn = new GainNode(ctx), outn = new GainNode(ctx), dry = new GainNode(ctx, { gain: 1 }), wet = new GainNode(ctx, { gain: 0 }), shaper = new WaveShaperNode(ctx);
            inn.connect(dry); dry.connect(outn); inn.connect(shaper); shaper.connect(wet); wet.connect(outn);
            inn.tail = outn;
            inserts.crush = { in: inn, dry, wet, shaper };
          });
          if (inserts.crush) {
            record(`ch.${name}.crush`, c);
            if (bits && bits !== crushBits) { inserts.crush.shaper.curve = null; inserts.crush.shaper.curve = crushCurve(bits); crushBits = bits; }
            inserts.crush.dry.gain.setTargetAtTime(bits ? 0 : 1, t, 0.02);
            inserts.crush.wet.gain.setTargetAtTime(bits ? 1 : 0, t, 0.02);
          }
        }
        Object.assign(ch.state, v);
      },
    };
    channels.set(name, ch);
    const { duck, ...init } = { gain: 0.8, reverb: 0.3, delay: 0.15, ...opts };
    ch.set(init, 0, 0.001);
    return ch;
  }

  return {
    ctx, rng, seed, out, outFront, sends, bus,
    masterNodes: { glue, glueMakeup, lowcut, highcut, master: masterNode, finalGain },
    fx: { reverb, delay, master },
    channel, channels, param, record, auditReport, audit: auditReport,
    noiseBuffer, noiseWarm: (kind, seconds) => !!noiseBuffer(kind, seconds), crushCurve, now,
    ready: Promise.resolve(true),
    dispose() {
      try { bus.disconnect(); space.disconnect(); masterNode.disconnect(); finalGain.disconnect(); out.disconnect(); outFront.disconnect(); } catch (e) { /* already gone */ }
    },
  };
}
export default createEngineV3;
