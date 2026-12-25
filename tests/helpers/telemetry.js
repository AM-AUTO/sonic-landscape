// Measure how a run felt: speeds on the flat / downhill / uphill, air, crawls, and the gaps between things felt.
import { Game } from '../../src/game/sim.js';
import { Autopilot, planChainRoute } from '../../src/game/autopilot.js';
import { CELL_METERS } from '../../src/world/codes.js';

const DT = 1 / 60;
export const BPM = { corryvreckan: 80, cruachan: 120, lyon: 60, cuillin: 120, rannoch: 90, cairngorm: 60, coe: 160, nevis: 80 };   // the autopilot leans to them
const FELT = new Set(['cross', 'land', 'hit', 'skim', 'zone', 'gesture', 'poi']);
export const felt = (e) => FELT.has(e.type) || (e.type === 'contour' && e.major);

/** Run the autopilot over level `index` (world prebuilt or not) and return its telemetry. */
export function telemetry({ levels, buildWorld, index, world, maxSeconds = 600, beat = true }) {
  const w = world || buildWorld(levels[index]);
  const game = new Game({ levels, buildWorld: () => w });
  game.loadLevel(index);
  const route = planChainRoute(w, game.level);
  const ap = new Autopilot(w, route);
  const p = game.player;
  const speeds = [], sum = { down: [0, 0], flat: [0, 0], up: [0, 0] };
  const counts = {};
  let t = 0, air = 0, over10 = 0, max = 0, crawl = 0, crawlMax = 0, crawlAt = '', last = 0, gap = 0, gapAt = 0, over20 = 0, slow = 0, slowMax = 0, slowAt = '';
  while (t < maxSeconds && !game.state.levelComplete && !ap.done) {
    const inp = ap.input(game.state);
    if (beat) inp.beat = ((t * (BPM[levels[index].id] || 90)) / 60) % 1;
    game.step(inp, DT); t += DT;
    const v = p.speed;
    speeds.push(v);
    if (v > max) max = v;
    if (v > 10) over10++;
    if (v >= 20) over20++;
    if (p.airborne) air++;
    if (v > 0.5) {
      // grade of the ground along the way we are going, over a cell and a half
      const ux = p.vx / v, uy = p.vy / v;
      const g = (w.heightAt(p.x + ux * 0.8, p.y + uy * 0.8) - w.heightAt(p.x - ux * 0.8, p.y - uy * 0.8)) / (1.6 * CELL_METERS);
      const k = g < -0.07 ? 'down' : g > 0.07 ? 'up' : 'flat';
      sum[k][0] += v; sum[k][1]++;
    }
    if (v < 3 && !p.sunk) { crawl += DT; if (crawl > crawlMax) { crawlMax = crawl; crawlAt = `${t.toFixed(0)}s (${p.x.toFixed(0)},${p.y.toFixed(0)}) wp${ap.waypointIndex}`; } } else crawl = 0;
    if (v < 5 && !p.sunk) { slow += DT; if (slow > slowMax) { slowMax = slow; slowAt = `${t.toFixed(0)}s (${p.x.toFixed(0)},${p.y.toFixed(0)}) wp${ap.waypointIndex}`; } } else slow = 0;
    for (const e of game.state.events) {
      counts[e.type] = (counts[e.type] || 0) + 1;
      if (felt(e)) { if (t - last > gap) { gap = t - last; gapAt = last; } last = t; }
    }
  }
  speeds.sort((a, b) => a - b);
  const n = speeds.length;
  const mean = (a) => (a[1] ? a[0] / a[1] : 0);
  return {
    id: levels[index].id, complete: game.state.levelComplete, t, failed: ap.failed.slice(),
    median: speeds[n >> 1], p90: speeds[Math.floor(n * 0.9)], max,
    over10: over10 / n, over20s: over20 * DT, air: air / n,
    down: mean(sum.down), flat: mean(sum.flat), up: mean(sum.up), ratio: mean(sum.down) / (mean(sum.flat) || 1),
    downShare: sum.down[1] / n, crawlMax, crawlAt, slowMax, slowAt, gap, gapAt, counts,
  };
}

export const fmtRow = (r) => `${r.id.padEnd(13)} ${r.complete ? 'ok ' : 'NO '} ${r.t.toFixed(0).padStart(4)}s  med ${r.median.toFixed(1)}  p90 ${r.p90.toFixed(1)}  max ${r.max.toFixed(1)}  >10 ${(r.over10 * 100).toFixed(0)}%  air ${(r.air * 100).toFixed(1)}%  down ${r.down.toFixed(1)} flat ${r.flat.toFixed(1)} up ${r.up.toFixed(1)} x${r.ratio.toFixed(2)} (down ${(r.downShare * 100).toFixed(0)}%)  crawl ${r.crawlMax.toFixed(1)}s@${r.crawlAt}  gap ${r.gap.toFixed(1)}s  <5 ${r.slowMax.toFixed(1)}s@${r.slowAt}`;
