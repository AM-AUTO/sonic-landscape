/**
 * What lies about a glen besides its places, worked out from the world and nothing else (so the game and the drawing agree):
 *   dykesOf(world)   dry-stone walls, in the shape of world.structures: knock one stone out and the rest go down in time
 *   stanesOf(world)  the four kinds of stone that change how ours behaves: [{ id, kind, x, y }]
 *   POWERS           how long each lasts and what it does to the stone (player.js reads these)
 */
import { COVER } from '../world/codes.js';
import { Rng, hash2 } from '../core/rng.js';

export const POWERS = Object.freeze({
  airn: Object.freeze({ secs: 20, gravity: 1.35, crr: 0.75, visc: 0.7, mu: 1, e: 0.02, tough: 0.35, keep: 0.98 }),      // iron: heavy, goes through walls
  gless: Object.freeze({ secs: 22, gravity: 1, crr: 0.12, visc: 0.15, mu: 0.55, e: 0.5, tough: 1, keep: 0.8 }),          // glass: glides, and bursts
  howe: Object.freeze({ secs: 20, gravity: 0.75, air: 0.4, crr: 0.6, visc: 0.6, mu: 1, e: 1.9, tough: 1.6, keep: 0.7, floats: true }),   // hollow: light, bounces, floats
  thunner: Object.freeze({ secs: 18, gravity: 1, crr: 1, visc: 1, mu: 1, e: 1, tough: 0.8, keep: 0.9 }),                  // thunder: every blow carries
});
export const KINDS = Object.freeze(Object.keys(POWERS));
export const STANE_BACK = 45;          // s before a stone that was taken is there again

const DYKES = 18, STANES = 9, cache = new WeakMap();
const seedOf = (w) => [...String(w.level && w.level.id)].reduce((a, c, i) => hash2(a, c.charCodeAt(0), i), 7);
function lay(world) {
  let got = cache.get(world); if (got) return got; if (typeof world.passable !== 'function') return { dykes: [], stanes: [] };
  const rng = new Rng(seedOf(world)), N = world.size, pois = world.pois || [], gate = world.gate, spawn = world.spawn || { x: 0, y: 0 }, dykes = [], stanes = [];
  const hubs = [spawn, ...pois, ...(gate ? [gate] : [])];
  const ok = (x, y, room) => { if (x < 6 || y < 6 || x > N - 6 || y > N - 6 || !world.passable(x | 0, y | 0)) return false; const c = world.coverAt(x, y); return c !== COVER.DEEP && c !== COVER.SHALLOW && c !== COVER.CRAG && world.slopeAt(x, y) < 0.75 && hubs.every((h) => Math.hypot(h.x - x, h.y - y) > room); };
  /** a place on the way between two places, so that it is met and not hunted for */
  const spot = (spread) => { const a = rng.pick(hubs), b = hubs.filter((h) => h !== a).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y))[rng.int(0, Math.min(3, hubs.length - 2))], u = rng.range(0.25, 0.75); return b && { x: a.x + (b.x - a.x) * u + rng.range(-spread, spread), y: a.y + (b.y - a.y) * u + rng.range(-spread, spread), way: Math.atan2(b.y - a.y, b.x - a.x) }; };
  for (let tries = 0; dykes.length < DYKES && tries < 700; tries++) {
    const s = spot(14); if (!s || dykes.some((d) => Math.hypot(d.x - s.x, d.y - s.y) < 26)) continue;
    const n = rng.int(7, 13), turn = s.way + Math.PI / 2 + rng.range(-0.5, 0.5), bend = rng.range(-0.07, 0.07), at = []; let x = s.x, y = s.y, h = turn;
    for (let i = 0; i < n; i++) { at.push([x, y]); x += Math.cos(h) * 2.15; y += Math.sin(h) * 2.15; h += bend; }
    const mx = at[n >> 1][0] - s.x, my = at[n >> 1][1] - s.y; for (const q of at) { q[0] -= mx; q[1] -= my; }
    if (!at.every(([px, py]) => ok(px, py, 18))) continue;
    dykes.push({ poiId: `dyke-${dykes.length}`, type: 'dyke', form: 'dyke', oneOff: false, fx: null, x: s.x, y: s.y, r: n * 1.1 + 2, heading: turn, need: Infinity, scale: 1, line: true,
      parts: at.map(([px, py], id) => ({ id, kind: 'stone', x: +px.toFixed(2), y: +py.toFixed(2), r: 0.95, z: 0.75 + 0.35 * rng.next(), note: id, solid: true, breakable: true, e: 0.5, kick: 0, standing: 'dyke' })) });
  }
  const start = rng.int(0, 3);
  for (let tries = 0; stanes.length < STANES && tries < 700; tries++) {
    const s = spot(9); if (!s || !ok(s.x, s.y, stanes.length ? 11 : 9) || stanes.some((d) => Math.hypot(d.x - s.x, d.y - s.y) < 30) || dykes.some((d) => Math.hypot(d.x - s.x, d.y - s.y) < 9)) continue;
    stanes.push({ id: stanes.length, kind: KINDS[(start + stanes.length) % 4], x: s.x, y: s.y });
  }
  // each kind stands where there is a use for it: iron by a wall, thunder among walls, hollow by water, glass on the flat
  const wall = (q) => Math.min(...dykes.map((d) => Math.hypot(d.x - q.x, d.y - q.y))), walls = (q) => -dykes.filter((d) => Math.hypot(d.x - q.x, d.y - q.y) < 45).length + wall(q) / 1000, flat = (q) => world.slopeAt(q.x, q.y);
  const water = (q) => { for (let r = 4; r < 60; r += 4) for (let a = 0; a < 6.28; a += 0.52) { const c = world.coverAt(q.x + Math.cos(a) * r, q.y + Math.sin(a) * r); if (c === COVER.DEEP || c === COVER.SHALLOW) return r; } return 99; }, use = { airn: wall, howe: water, thunner: walls, gless: flat }, left = stanes.slice();
  for (let i = 0; left.length; i++) { const kind = KINDS[(start + i) % 4], q = left.reduce((a, b) => (use[kind](b) < use[kind](a) ? b : a)); q.kind = kind; left.splice(left.indexOf(q), 1); }
  cache.set(world, (got = { dykes, stanes })); return got;
}
export const dykesOf = (world) => lay(world).dykes;
export const stanesOf = (world) => lay(world).stanes;
