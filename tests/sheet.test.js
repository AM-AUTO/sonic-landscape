// The palette-plane sheet, the eight prints, and the route the record screen plays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SCHEMES, ROLE, palettesFor, createBlitter, paintCollar, bankThreshold } from '../src/render/sheet.js';
import { PAL_U32_LIST } from '../src/render/palette.js';
import { normaliseRoute } from '../src/render/playback.js';
import { SCREEN_W as SW, SCREEN_H as SH } from '../src/world/codes.js';
import { LEVELS } from '../src/world/levels/index.js';

const IN_PALETTE = new Set(PAL_U32_LIST);
const flat = (role) => ({ W: 512, role: new Uint8Array(512 * 512).fill(role), bare: new Uint8Array(512 * 512).fill(role) });

test('every level has its own day, dusk and night print, in palette, with contours that stand off the ground', () => {
  const days = new Set();
  for (const lv of LEVELS) {
    assert.ok(SCHEMES[lv.id], lv.id);
    const p = palettesFor(lv.id);
    for (const k of Object.keys(p)) for (const c of p[k]) assert.ok(IN_PALETTE.has(c), lv.id + ' ' + k);
    for (const k of ['day', 'dusk', 'night']) {
      for (const veil of ['', 'Veil']) {
        const t = p[k + veil];
        assert.notEqual(t[ROLE.IDX], t[ROLE.BASE], `${lv.id} ${k}${veil}: index contour`);
        assert.notEqual(t[ROLE.LINE], t[ROLE.BASE], `${lv.id} ${k}${veil}: contour`);
      }
    }
    days.add([p.day[ROLE.BASE], p.day[ROLE.IDX]].join());
  }
  assert.equal(days.size, 8, 'no two sheets share ground and line');
});

test('the blitter is a pure palette swap: solid ground, clean pool, sweep, and nothing off the sheet', () => {
  const blit = createBlitter(), p = palettesFor('coe'), fb = new Uint32Array(SW * SH);
  blit(fb, flat(ROLE.BASE), 10, 10, { lut: p.day });
  assert.ok(fb.every((c) => c === p.day[ROLE.BASE]), 'no dither speckle');
  blit(fb, flat(ROLE.BASE), 10, 10, { lut: p.night, pool: { x: 190, y: 110, r: 40, lut: p.day } });
  assert.equal(fb[110 * SW + 190], p.day[ROLE.BASE]);
  assert.equal(fb[0], p.night[ROLE.BASE]);
  blit(fb, flat(ROLE.BASE), 10, 10, { lut: p.day, lutB: p.night, sweep: 200 });
  assert.equal(fb[10 * SW], p.night[ROLE.BASE]);
  assert.equal(fb[10 * SW + 383], p.day[ROLE.BASE]);
  fb.fill(0);
  blit(fb, flat(ROLE.BASE), -40, -30, { lut: p.day });
  assert.equal(fb[0], 0);
  assert.ok(paintCollar(fb, flat(ROLE.BASE), -40, -30, p.day, 40));
  assert.ok(fb[0] !== 0 && IN_PALETTE.has(fb[0]), 'the margin is printed');
  assert.equal(bankThreshold({ mist: 0, rain: 0, snow: 0 }), 256);
  assert.ok(bankThreshold({ mist: 0.4 }) < 256);
});

test('record routes: a sampled run, a compact saved polyline and a flat list all read the same way', () => {
  const rec = { samples: [{ t: 0, x: 1, y: 1 }, { t: 1, x: 4, y: 5 }, { t: 4, x: 4, y: 15 }], marks: [{ x: 4, y: 5, type: 'poi' }] };
  const a = normaliseRoute(rec);
  assert.equal(a.cells, 15);
  assert.equal(a.f[1], 0.25, 'timed routes run at the pace they were rolled');
  assert.equal(a.marks[0].f, 0.25);
  const b = normaliseRoute({ points: [[1, 1], [4, 5], [4, 15]], marks: [] });
  assert.ok(Math.abs(b.f[1] - 1 / 3) < 1e-6);
  assert.equal(normaliseRoute([1, 1, 4, 5, 4, 15]).x.length, 3);
  assert.equal(normaliseRoute(null), null);
  assert.equal(normaliseRoute({ samples: [] }), null);
});
