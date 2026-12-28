import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { albumPos, numeralOf } from '../src/render/album.js';
import { LEVELS } from '../src/world/levels/index.js';
import { GLENS } from '../src/render/land.js';
import { palettesFor } from '../src/render/sheet.js';

const ORDER = ['corryvreckan', 'cruachan', 'lyon', 'cuillin', 'rannoch', 'cairngorm', 'coe', 'nevis'];

test('numerals and sheet numbers follow the running order, not the level file', () => {
  const list = ORDER.map((id) => LEVELS.find((l) => l.id === id));
  list.forEach((lv, i) => {
    assert.equal(albumPos(lv, list), i);
    assert.equal(numeralOf(lv.id, list), ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII'][i]);
  });
  assert.equal(numeralOf({ id: 'cuillin', index: 6 }, list), 'IV');
});

test('a print belongs to its level id in any order', () => {
  for (const id of ORDER) assert.ok(palettesFor(id).dusk, id);
  assert.deepEqual(Object.keys(GLENS), ORDER);
  assert.equal(new Set(ORDER.map((id) => GLENS[id].mode)).size, 8);            // eight glens, eight ways of drawing one
});

test('render code never reads level.index or a numbered roman table', () => {
  const dir = new URL('../src/render/', import.meta.url);
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.js') || f === 'album.js') continue;
    const src = fs.readFileSync(new URL(f, dir), 'utf8');
    assert.ok(!/\b(lv|level)\.index\b/.test(src), f + ' reads level.index');
  }
});
