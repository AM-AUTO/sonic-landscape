// The first gesture anyone tries: a straight charge at Loch Righ Mòr must skip from any side the ground allows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COVER } from '../src/world/codes.js';
import { LEVELS } from '../src/world/levels/index.js';
import { buildWorld } from '../src/world/terrain.js';
import { Game } from '../src/game/sim.js';
import { teleport, run, roll } from './helpers/simworld.js';

test('Loch Righ Mòr: a straight charge skips it from all sixteen bearings, long run-up or short', () => {
  const w = buildWorld(LEVELS[0]);
  const poi = w.pois.find((p) => p.id === 'loch-righ-mor');
  const c = { x: poi.x + 0.5, y: poi.y + 0.5 };
  const wet = (x, y) => [COVER.DEEP, COVER.SHALLOW].includes(w.coverAt(x, y));
  assert.ok(wet(c.x, c.y), 'the marker is on the water');
  const g = new Game({ levels: LEVELS, buildWorld: () => w });
  const bad = [];
  for (const runUp of [6, 12, 18]) for (let k = 0; k < 16; k++) {
    const dx = Math.cos((k * Math.PI) / 8), dy = Math.sin((k * Math.PI) / 8);
    let edge = 0;
    while (wet(c.x - dx * edge, c.y - dy * edge)) edge += 0.5;
    // out from the bank while the ground stays level with the moss (beyond it, west and north, it falls to the sea)
    const at = (s) => [c.x - dx * s, c.y - dy * s];
    const level = w.heightAt(c.x, c.y) - 6;
    let d = edge;
    while (d < edge + runUp && !wet(...at(d + 0.5)) && w.passable(...at(d + 0.5)) && w.heightAt(...at(d + 0.5)) > level) d += 0.5;
    assert.ok(d - edge >= 5, `bearing ${k}: there is room for a run-in (${d - edge})`);
    g.loadLevel(0);
    teleport(g, c.x - dx * d, c.y - dy * d);
    const evs = [];
    run(g, roll(dx, dy), 7, evs);
    if (!evs.some((e) => e.type === 'poi' && e.full && e.poi.id === poi.id)) bad.push(`bearing ${k} run-up ${runUp}`);
  }
  assert.deepEqual(bad, []);
});
