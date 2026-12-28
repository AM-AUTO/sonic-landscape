/** The furniture (strip, chain, cards, maps) in the field's own greys and one signal colour. Swapped by colour as it is drawn. */
import { PAL } from './palette.js';
import { LIGHTS } from './lights.js';

const GREYS = ['ink', 'char', 'slate', 'ash', 'rock', 'fog', 'snow'], HOT = new Set(['ember', 'magenta', 'flame', 'lamp']);
const lum = (h) => { const n = parseInt(h.slice(1), 16); return 0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255); };
/** every palette name -> the nearest grey, or the signal */
export function develop() {
  const out = {};
  for (const k of Object.keys(PAL)) {
    if (typeof PAL[k] !== 'string') continue;
    out[k] = HOT.has(k) ? 'ember' : GREYS.reduce((a, g) => (Math.abs(lum(PAL[g]) - lum(PAL[k])) < Math.abs(lum(PAL[a]) - lum(PAL[k])) ? g : a), 'ink');
  }
  return out;
}
const skinOf = (o) => Object.freeze(Object.fromEntries(Object.entries({ ...develop(), ...o }).map(([a, b]) => [PAL[a], PAL[b]])));
const dark = skinOf({ paper: 'ink', paper2: 'char', ink: 'fog', contourIdx: 'ash', contour: 'slate', waterInk: 'rock', water: 'slate', waterDeep: 'char', grid: 'char', rock: 'ash', night: 'ink', wood: 'ash', woodDark: 'slate', bog: 'slate' });
const white = skinOf({ paper: 'snow', paper2: 'fog', ink: 'ink', contourIdx: 'slate', contour: 'ash', waterInk: 'slate', grid: 'rock', rock: 'ash', night: 'ink' });
const plain = skinOf({});                                                   // already light on dark: only the colour goes
/** the furniture of a glen, in that glen's own light */
const lit = (id) => Object.freeze(Object.fromEntries(Object.entries(dark).map(([a, b]) => { const i = GREYS.findIndex((g) => PAL[g] === b); return [a, i < 0 ? b : LIGHTS[id][i]]; })));
export const SKINS = Object.freeze({ dark, white, plain, ...Object.fromEntries(Object.keys(LIGHTS).map((id) => [id, lit(id)])) });
let now = null, name = '';
/** the skin for a glen (Cairngorm is a white sheet), or null for the stock colours */
export const wear = (id) => { const k = id === 'cairngorm' ? 'white' : id === 'record' ? 'plain' : SKINS[id] ? id : id ? 'dark' : ''; now = SKINS[k] || null; name = k ? '@' + k : ''; };
/** tag for anything cached in the skin's colours */
export const worn = () => name;
export const inkOf = (c) => (now && now[c]) || c;

/** every colour set on this context goes through the skin being worn */
export function dress(ctx) {
  const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ctx), 'fillStyle');
  if (!d || !d.set) return;
  Object.defineProperty(ctx, 'fillStyle', { configurable: true, get() { return d.get.call(ctx); }, set(v) { d.set.call(ctx, inkOf(v)); } });
}
