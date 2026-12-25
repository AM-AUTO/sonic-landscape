import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installSoftCanvas } from '../tools/lib/softcanvas.js';
import { LEVELS } from '../src/world/levels/index.js';
import { buildWorld } from '../src/world/terrain.js';
import { drain } from '../src/render/slice.js';

installSoftCanvas();
const { bakeMap, bakeMapSteps } = await import('../src/render/mapbake.js');
const { buildSheetSteps } = await import('../src/render/sheet.js');

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

for (const id of ['corryvreckan', 'rannoch']) {
  test(`${id}: a bake taken in slices, with another bake in between, prints the same pixels`, () => {
    const level = LEVELS.find((l) => l.id === id);
    const world = buildWorld(level);
    const whole = bakeMap(world);
    const job = bakeMapSteps(world);
    const other = buildWorld(LEVELS.find((l) => l.id === 'nevis'));
    let r, n = 0, last = 0;
    while (!(r = job.next()).done) {
      n++;
      if (r.value !== undefined) { assert.ok(r.value > last, 'progress only goes forward'); last = r.value; }
      if (n === 40) bakeMap(other);                          // whatever it leaves lying about must not show
    }
    assert.ok(n > 100, 'it yields often: ' + n);
    for (const k of ['pixels', 'lvl', 'lvlKind', 'under']) assert.ok(same(whole[k], r.value[k]), k);
    const a = drain(buildSheetSteps(whole, world)), b = drain(buildSheetSteps(r.value, world));
    assert.ok(same(a.role, b.role) && same(a.label, b.label));
  });
}
