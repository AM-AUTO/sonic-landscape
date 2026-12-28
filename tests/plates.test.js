// Each glen's own drawing: distinct, in palette, and never at the cost of the slope.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlates, cutLut, CUTS } from '../src/render/plates.js';
import { SKINS } from '../src/render/skin.js';
import { ROLE, palettesFor } from '../src/render/sheet.js';
import { PAL, PAL_U32, PAL_U32_LIST } from '../src/render/palette.js';
import { SCREEN_W as SW, SCREEN_H as SH, COVER } from '../src/world/codes.js';
import { LEVELS } from '../src/world/levels/index.js';

const N = 128, W = N * 4, IN = new Set(PAL_U32_LIST), SX = 192, SY = 108;
/** a hill with a wood, a lochan and a strip of sea, ruled with contour lines */
function scene(id) {
  const height = new Float32Array(N * N), cover = new Uint8Array(N * N), role = new Uint8Array(W * W).fill(ROLE.BASE);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    height[y * N + x] = 200 + 150 * Math.sin(x / 11) * Math.cos(y / 9);
    cover[y * N + x] = x < 14 ? COVER.DEEP : Math.hypot(x - 80, y - 70) < 5 ? COVER.SHALLOW : y > 66 && x > 60 && x < 74 ? COVER.WOOD : COVER.MOOR;
  }
  for (let y = 0; y < W; y += 12) for (let x = 0; x < W; x++) role[y * W + x] = y % 60 ? ROLE.LINE : ROLE.IDX;
  return { world: { size: N, height, cover, level: { id }, pois: [] }, sheet: { W, role, bare: role, label: new Uint8Array(W * W) } };
}
function draw(id, more = {}, s = scene(id)) {
  const lut = palettesFor(id === 'cairngorm' ? 'survey' : id).day, p = createPlates(), fb = new Uint32Array(SW * SH), camX = 40, camY = 200;
  p.reset(s.world, s.sheet);
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) fb[y * SW + x] = lut[s.sheet.role[(y + camY) * W + x + camX]];
  const raw = fb.slice(), o = { camX, camY, clock: 3, beat: 0.5, lut, lutB: lut, sweep: -1, sx: SX, sy: SY, vx: 5, vy: 1, grip: 0.5, power: 0, still: false, ...more };
  const t0 = performance.now(); p.paint(fb, o); p.over(fb, o);
  return { fb, raw, lut, s, o, p, ms: performance.now() - t0 };
}

test('every glen has a grammar, a cut and (past the first) its own furniture; all in palette', () => {
  const seen = new Set();
  for (const { id } of LEVELS) {
    assert.ok(CUTS[id], id); if (id !== 'corryvreckan') assert.ok(SKINS[id], id + ' skin');
    for (const power of [0, 1]) for (const c of draw(id, { power }).fb) assert.ok(IN.has(c), `${id} at power ${power}`);
    const { fb, raw } = draw(id); let n = 0; for (let i = 0; i < fb.length; i++) if (fb[i] !== raw[i]) n++;
    assert.ok(n > 1500, `${id} redraws its ground (${n} px)`);
    let h = 0; for (let i = 0; i < fb.length; i += 7) h = (Math.imul(h, 31) + (fb[i] === raw[i] ? 0 : 1)) | 0; seen.add(h);
  }
  assert.equal(seen.size, 8, 'no two are drawn alike');
});

test('index contours are never painted out, whatever wakes', () => {
  for (const { id } of LEVELS) for (const power of [0, 1]) {
    if (id === 'lyon') continue;                                    // the ice moves them: checked below
    const { fb, s, o, lut } = draw(id, { power }); let n = 0, kept = 0;
    for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) if (s.sheet.role[(y + o.camY) * W + x + o.camX] === ROLE.IDX) { n++; const c = fb[y * SW + x]; if (c === lut[ROLE.IDX] || (id === 'nevis' && c === PAL_U32.flame)) kept++; }
    assert.ok(kept / n > 0.97, `${id} at power ${power}: ${kept}/${n}`);
  }
});

test('close to the stone the print is honest: no broken lines, and quieter ground', () => {
  for (const { id } of LEVELS) {
    const { fb, raw, s, o } = draw(id);
    for (let y = SY - 20; y <= SY + 20; y++) for (let x = SX - 20; x <= SX + 20; x++) {
      if (Math.hypot(x - SX, y - SY) > 20) continue;
      if (s.sheet.role[(y + o.camY) * W + x + o.camX] === ROLE.IDX && !(id === 'nevis' && fb[y * SW + x] === PAL_U32.flame)) assert.equal(fb[y * SW + x], raw[y * SW + x], id);
    }
  }
});

test('stillness is still, the cut is two colours and a line, and skins stay in palette', () => {
  for (const { id } of LEVELS) {
    assert.deepEqual(draw(id, { still: true, clock: 1 }).fb, draw(id, { still: true, clock: 9 }).fb, id);
    const lut = palettesFor(id).day, c = cutLut(id, lut);
    assert.notEqual(c[ROLE.BASE], c[ROLE.IDX]); assert.notEqual(c[ROLE.BASE], c[ROLE.LINE]); assert.notEqual(lut, c);
    const S = SKINS[id]; if (!S) continue;
    for (const v of Object.values(S)) assert.ok(Object.values(PAL).includes(v), id);
    assert.notEqual(S[PAL.paper] || PAL.paper, S[PAL.ink] || PAL.ink, id + ' text shows on its panel');
  }
});

test('the figure stands only on white, and goes when its ground is printed', () => {
  const { p, fb, o } = draw('cairngorm'); let printed = () => false;
  const before = fb.slice(); for (const clock of [1, 10, 13]) p.stranger(fb, { ...o, clock }, printed);
  assert.notDeepEqual(fb, before, 'it is there');
  printed = () => true; const now = fb.slice(); p.stranger(fb, { ...o, clock: 14 }, printed);
  assert.deepEqual(fb, now, 'it is not');
});
