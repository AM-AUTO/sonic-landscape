import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COLORS, GATE_ART, GATE_OPEN_ART, GATE_SIZE, MAP_SYMBOLS, ICON_ART } from '../src/render/sprites.js';
import { PAL } from '../src/render/palette.js';

test('colour legend knows the new palette letters', () => {
  assert.equal(COLORS.L, PAL.lamp); assert.equal(COLORS.f, PAL.flame); assert.equal(COLORS.v, PAL.dusk);
  assert.equal(COLORS.y, PAL.ice); assert.equal(COLORS.z, PAL.bolt);
});

test('gate is a Pictish symbol stone: keeps its size, closed is cold grey, open glows ember; no crosses', () => {
  assert.deepEqual(GATE_SIZE, [11, 10]);
  for (const art of [GATE_ART, GATE_OPEN_ART]) { assert.equal(art.length, 10); art.forEach((r) => assert.equal(r.length, 11)); }
  const open = GATE_OPEN_ART.join(''), closed = GATE_ART.join('');
  assert.ok(open.includes('E') && open.includes('f') && !open.includes('y') && !open.includes('m'));
  assert.ok(closed.includes('r') && closed.includes('n') && !/[EfLy]/.test(closed));
  assert.equal(COLORS.E, PAL.ember);
  // a tapering slab: wider at the foot than at the head
  const w = (row) => [...row].filter((c) => c !== '.').length;
  assert.ok(w(GATE_ART[1]) < w(GATE_ART[8]));
  // no plus-shaped cross anywhere in the incisions: no cell with all four neighbours incised
  for (const [art, ch] of [[GATE_ART, 'n'], [GATE_OPEN_ART, 'E'], [GATE_OPEN_ART, 'f']]) {
    for (let y = 1; y < 9; y++) for (let x = 1; x < 10; x++) {
      if (art[y][x] === ch && art[y - 1][x] === ch && art[y + 1][x] === ch && (art[y][x - 1] === ch || art[y][x + 1] === ch)) assert.fail('cross-like incision at ' + x + ',' + y);
    }
  }
  const sym = MAP_SYMBOLS.gate;
  assert.equal(sym.length, 8); sym.forEach((r) => assert.equal(r.length, 9));
  assert.ok(MAP_SYMBOLS.bothy.join('').includes('L'), 'bothy windows are lit on the sheet');
  assert.ok(ICON_ART.bothy.join('').includes('L'));
});
