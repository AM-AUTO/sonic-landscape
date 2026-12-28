/** The printed furniture (strip, chain, cards, name haloes) in each glen's own ink. Swapped by colour as it is drawn. */
import { PAL } from './palette.js';

const skinOf = (o) => Object.freeze(Object.fromEntries(Object.entries(o).map(([a, b]) => [PAL[a], PAL[b]])));
export const SKINS = Object.freeze({
  cruachan: skinOf({ paper: 'ink', paper2: 'char', ink: 'fog', contourIdx: 'ember', contour: 'rust', waterInk: 'ash', grid: 'slate', magenta: 'ember', rock: 'slate', night: 'rock' }),
  lyon: skinOf({ paper: 'night', paper2: 'dusk', ink: 'bolt', contourIdx: 'paleblue', contour: 'dusk', waterInk: 'ice', grid: 'dusk', magenta: 'ice', rock: 'dusk', night: 'ink' }),
  cuillin: skinOf({ paper: 'ink', paper2: 'deepblue', ink: 'frost', contourIdx: 'blue', contour: 'steel', waterInk: 'blue', grid: 'steelD', magenta: 'flame', rock: 'steelD', night: 'steelD' }),
  rannoch: skinOf({ paper: 'ink', paper2: 'blood', ink: 'ember', contourIdx: 'rust', contour: 'blood', waterInk: 'flame', grid: 'blood', magenta: 'flame', rock: 'blood', night: 'deepblue' }),
  cairngorm: skinOf({ paper: 'snow', paper2: 'fog', contourIdx: 'ash', contour: 'rock', waterInk: 'slate', grid: 'rock', magenta: 'blood', night: 'ink' }),
  coe: skinOf({ paper: 'ink', paper2: 'blood', ink: 'paper', contourIdx: 'ember', contour: 'rust', waterInk: 'ash', grid: 'rust', magenta: 'ember', rock: 'blood', night: 'rust' }),
  nevis: skinOf({ paper: 'ink', paper2: 'blood', ink: 'flame', contourIdx: 'ember', contour: 'rust', waterInk: 'lamp', grid: 'rust', magenta: 'snow', rock: 'blood', night: 'blood' }),
});
let now = null, name = '';
export const wear = (id) => { now = (id && SKINS[id]) || null; name = now ? '@' + id : ''; };
/** tag for anything cached in the skin's colours */
export const worn = () => name;
export const inkOf = (c) => (now && now[c]) || c;

/** every colour set on this context goes through the skin being worn */
export function dress(ctx) {
  const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(ctx), 'fillStyle');
  if (!d || !d.set) return;
  Object.defineProperty(ctx, 'fillStyle', { configurable: true, get() { return d.get.call(ctx); }, set(v) { d.set.call(ctx, inkOf(v)); } });
}
