import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paintOpening } from '../src/render/seen.js';
import { SCREEN_W as SW, SCREEN_H as SH } from '../src/world/codes.js';

// a sheet ruled with an index line every 8 px, the gate 200 px east of the fire's start
const W = 512, baked = { W, lvl: new Int16Array(W * W), lvlKind: new Uint8Array(W * W) };
for (let y = 0; y < W; y += 8) for (let x = 0; x < W; x++) { baked.lvl[y * W + x] = 201; baked.lvlKind[y * W + x] = 2; }
const A = { x: 80, y: 104 }, G = { x: 280, y: 104 };
const run = (p) => { const fb = new Uint32Array(SW * SH); const front = paintOpening(fb, 0, 0, baked, 0, p, A.x, A.y, G.x, G.y, 0, true); return { fb, front }; };
const litAt = (fb, x, y) => fb[y * SW + x] !== 0;

test('the fire starts at the woken place and stands on the gate exactly at p = 1', () => {
  assert.equal(run(1).front, 200);
  assert.ok(litAt(run(1).fb, G.x, G.y), 'gate reached at p = 1');
  assert.ok(!litAt(run(0.9).fb, G.x, G.y), 'not before');
  assert.ok(litAt(run(0.3).fb, A.x + 40, A.y));
});

test('it leans toward the gate', () => {
  const { fb } = run(0.4);                                    // front 80 px gateward
  assert.ok(litAt(fb, A.x + 72, A.y));
  assert.ok(!litAt(fb, A.x - 40, A.y), 'little behind');
});

test('a gate on top of the start draws nothing', () => {
  assert.equal(paintOpening(new Uint32Array(SW * SH), 0, 0, baked, 0, 0.5, 9, 9, 9, 9, 0, false), 0);
});
