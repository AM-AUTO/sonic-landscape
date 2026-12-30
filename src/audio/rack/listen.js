/** Turns the game's state into what a Performer hears: the land's voltages, and events. Shared by the game and the renderer. */
import { signals } from '../../../desk/rack.js';
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
export class Listener {
  constructor(level, track) { this.keys = track.keys; this.whirl = (level.physics && level.physics.whirl) || { x: -999, y: -999 }; this.heights = track.heights || null; this.near = (track.near || []).map((id) => (level.pois || []).find((p) => p.id === id)).filter(Boolean); this.chain = (level.gate && level.gate.chain) || []; this.woken = new Set(); this.band = null; this.open = false; this.opening = false; this.done = false; this.playing = false; this.over = false; }
  /** what is already true of a run joined part way */
  joined(state) {
    const awake = state.awake || []; for (const a of awake) this.woken.add(a.poiId); this.open = !!state.gateOpen; this.opening = this.open || !!(state.gate && state.gate.phase === 'opening'); this.done = !!state.levelComplete;
    return { keys: awake.filter((a) => this.chain.includes(a.type)).map((a) => this.keys[a.type]).filter(Boolean), others: awake.filter((a) => !this.chain.includes(a.type)).map((a) => a.poiId), open: this.opening, done: false };
  }
  read(state) {
    const out = [], show = state.playback && state.playback.sample ? state.playback.sample : null, p = state.player || {};
    const land = show ? signals([num(show.x) * 10, num(show.y) * 10, num(show.elev), 14, Math.min(150, num(show.speed) * 10), num(show.cover), 0], this.whirl)
      : signals([num(p.x) * 10, num(p.y) * 10, num(p.elevation), Math.atan(Math.abs(num(p.slope))) * 57.3, num(p.speed) * 10, num(p.cover), p.airborne ? 1 : 0], this.whirl);
    if (show) { this.playing = true; const b = Math.floor(num(show.elev) / 20); if (this.band !== null && b !== this.band) out.push(['contour', { v: 0.6 }]); this.band = b; }
    else if (this.playing) { this.playing = false; this.over = true; out.push(['end', {}]); }
    for (const e of state.events || []) switch (e.type) {
      case 'contour': out.push(['contour', { v: e.major ? 1 : 0.6, major: e.major }]); break;
      case 'hit': out.push(e.part === undefined ? ['knock', { v: 0.3 + 0.7 * num(e.impact, 0.4) }] : ['knock', { v: 0.45 }]); break;
      case 'sling': out.push(['sling', { v: num(e.power, 0.5) }]); break;
      case 'land': out.push(['land', { v: 0.3 + 0.7 * num(e.impact, 0.4) }]); break;
      case 'part': out.push(['part', { id: e.poiId, what: e.structure, form: e.form, kind: e.kind, note: e.note, v: num(e.power, 0.4), broke: !!e.broke, thrown: e.by === 'cairn', chain: e.by === 'dyke' || e.by === 'blast' }]); break;
      case 'shock': out.push(['shock', { v: num(e.power, 0.5), kind: e.kind, n: num(e.n) }]); break;
      case 'structure': if (e.structure === 'dyke') break; if (e.phase === 'leave' || e.phase === 'enter') out.push([e.phase, { id: e.poiId, what: e.structure, form: e.form }]); break;
      case 'skim': out.push(['skim', { n: e.n }]); break;
      case 'gesture': out.push(['gesture', { n: Math.round(num(e.progress) * 3) }]); break;
      case 'poi': if (e.full && !this.woken.has(e.poi.id)) { this.woken.add(e.poi.id); out.push(['wake', { id: e.poi.id, type: e.poi.type, key: this.chain.includes(e.poi.type) ? this.keys[e.poi.type] : null }]); } break;
      default: break;
    }
    if (!this.opening && state.gate && state.gate.phase === 'opening') { this.opening = true; out.push(['opening', { seconds: num(state.gate.opensAt, 18) - num(state.t) }]); }
    if (!this.open && state.gateOpen) { this.open = true; out.push(['open', {}]); }
    if (!this.done && state.levelComplete) { this.done = true; out.push(['complete', {}]); }
    // a glen's own floor and top fill the height jack, and the places it names pull as the whirlpool does
    const at = show || p; if (this.heights) { const [lo, hi] = this.heights; land.height = Math.max(0, Math.min(1, (num(show ? show.elev : p.elevation) - lo) / (hi - lo))); }
    if (this.near.length) land.gulf = Math.max(0, ...this.near.map((q) => 1 - Math.hypot(q.x - num(at.x), q.y - num(at.y)) / 75));
    land.pull = !show && state.sling ? num(state.sling.power) : 0;
    land.power = !show && state.power && !state.levelComplete ? state.power.kind : null;
    return { land, events: out };
  }
}
