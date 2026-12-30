// Plays a glen (--level 0..7) with the autopilot and keeps what the rack would hear, record playback and run-out included.
//   node tools/rack/run.mjs [out.json] [wander seconds] [sling]   (wander: time spent rolling about first, as a newcomer would)
import { writeFileSync, mkdirSync } from 'node:fs'; import path from 'node:path';
import { LEVELS } from '../../src/world/levels/index.js'; import { buildWorld } from '../../src/world/terrain.js'; import { Game } from '../../src/game/sim.js';
import { Autopilot, planChainRoute } from '../../src/game/autopilot.js'; import { Recorder, RecordShow } from '../../src/game/record.js'; import { Listener } from '../../src/audio/rack/listen.js'; import { play } from '../slinger.mjs'; import { GLENS } from '../../src/audio/rack/glens.js';
const out = process.argv[2] || 'out/rack/run.json', wander = Number(process.argv[3] || 0), li = process.argv.includes('--level') ? +process.argv[process.argv.indexOf('--level') + 1] : 0, level = LEVELS[li], track = GLENS[level.id].track, ids = LEVELS.map((l) => l.id);
const g = new Game({ levels: LEVELS, buildWorld, progress: { unlocked: ids, completed: [], fragments: [], notes: [] } }); g.loadLevel(li);
const L = new Listener(level, track), rec = new Recorder(), F = [], marks = []; let pilot = null, t = 0;
const keep = (r) => { F.push([['height', 'slope', 'speed', 'ground', 'gulf', 'air', 'pull'].map((k) => +r.land[k].toFixed(4)), r.events]); for (const e of r.events) if (!['contour', 'knock', 'land', 'gesture', 'part', 'skim'].includes(e[0])) marks.push([+t.toFixed(1), e[0], e[1].id || '']); };
if (wander) { const spot = level.zones.find((z) => z.id === 'eastwoods') || level.zones[2]; try { pilot = new Autopilot(g.world, [{ x: spot.x, y: spot.y }, { x: level.zones[2].x, y: level.zones[2].y }]); } catch { pilot = null; } }
const thrown = process.argv[4] === 'sling'; let G = g; if (thrown) play(li, { watch: (h) => { G = h; t += 1 / 60; rec.push(h.state); keep(L.read(h.state)); } });
for (; !thrown && t < 420 && !g.state.levelComplete; t += 1 / 60) {
  if (wander && t < wander) { if (pilot && pilot.done) pilot = null; } else if (!pilot || !pilot.main) { pilot = new Autopilot(g.world, planChainRoute(g.world, g.level)); pilot.main = true; }
  const i = pilot ? pilot.input(g.state) : {}; i.beat = (t * track.bpm / 60) % 1; g.step(i, 1 / 60); rec.push(g.state); keep(L.read(g.state));
}
for (let q = 0; q < 180; q++, t += 1 / 60) { G.step(null, 1 / 60); rec.push(G.state); keep(L.read(G.state)); }
const show = new RecordShow({ rec, seconds: 24 }); for (let r; !(r = show.update(1 / 60)).done; t += 1 / 60) keep(L.read({ ...G.state, events: [], playback: r.playback }));
for (let q = 0; q < 1200; q++, t += 1 / 60) keep(L.read({ ...G.state, events: [] }));
mkdirSync(path.dirname(out), { recursive: true }); writeFileSync(out, JSON.stringify({ hz: 60, id: level.id, frames: F, marks })); console.log(out, t.toFixed(0), 's', JSON.stringify(marks));
