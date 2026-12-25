import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rasterBoulder, rotateMatrix, lightVector, TILE, BASE_R } from '../src/render/boulder.js';
import { renderPoiTile } from '../src/render/poiart.js';
import { createGroove, G } from '../src/render/groove.js';
import { createTravel } from '../src/render/seen.js';
import { gestureLabel, promptBox, needle, keyBoxLayout, activeGesture, GESTURE_BY_TYPE } from '../src/render/hud.js';
import { PAL_U32, PAL_U32_LIST } from '../src/render/palette.js';
import { SCREEN_W, SCREEN_H, COVER } from '../src/world/codes.js';

const PALETTE = new Set(PAL_U32_LIST);
const roll = (a, ax = 0, ay = 1) => rotateMatrix([1, 0, 0, 0, 1, 0, 0, 0, 1], ax, ay, 0, a);
const raster = (o) => rasterBoulder(new Uint32Array(TILE * TILE), { light: lightVector(), ...o });
const diff = (a, b) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);

test('rolling is rigid and right way round: the top of the stone moves with the travel', () => {
  const R = roll(0.3);                                  // travelling east: rotation about +y
  assert.ok(R[2] > 0, 'body +z (the top) has tipped toward +x');
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    const d = R[i * 3] * R[j * 3] + R[i * 3 + 1] * R[j * 3 + 1] + R[i * 3 + 2] * R[j * 3 + 2];
    assert.ok(Math.abs(d - (i === j ? 1 : 0)) < 1e-9);
  }
});

test('the stone: palette only, 11-17 px across, every eighth-turn looks different, rolling either axis', () => {
  for (const [ax, ay] of [[0, 1], [-1, 0], [-0.7, 0.7]]) {
    const frames = [];
    for (let i = 0; i < 8; i++) frames.push(raster({ rot: roll((i * Math.PI) / 4, ax, ay) }));
    for (let i = 0; i < 8; i++) assert.ok(diff(frames[i], frames[(i + 1) % 8]) > 40, `phase ${i} reads as turned`);
    for (const f of frames) {
      let x0 = TILE, x1 = 0;
      for (let i = 0; i < f.length; i++) if (f[i]) { assert.ok(PALETTE.has(f[i])); x0 = Math.min(x0, i % TILE); x1 = Math.max(x1, i % TILE); }
      const w = x1 - x0 + 1;
      assert.ok(w >= 13 && w <= 19, 'width with outline ' + w);
    }
  }
  assert.ok(BASE_R >= 5.5 && BASE_R <= 7.5);
});

test('the stone: squash widens it, high spin smears the marks, dark ground gets a pale rim', () => {
  const width = (f) => { let a = TILE, b = 0; f.forEach((v, i) => { if (v) { a = Math.min(a, i % TILE); b = Math.max(b, i % TILE); } }); return b - a; };
  assert.ok(width(raster({ sx: 1.2, sy: 0.8 })) > width(raster({})));
  assert.ok(diff(raster({ spinRate: 0 }), raster({ spinRate: 25, axis: [0, 1] })) > 30);
  assert.ok(raster({ rim: PAL_U32.frost }).includes(PAL_U32.frost));
});

test('every POI type draws its own silhouette in every state, palette only', () => {
  const types = Object.keys(GESTURE_BY_TYPE);
  const masks = new Set();
  for (const type of types) for (const state of ['idle', 'primed', 'awake']) {
    const t = renderPoiTile(type, { state, beat: 1.05, t: 3, progress: 0.5, hitAge: -1, accent: 'lamp' });
    let n = 0;
    for (const v of t) if (v) { assert.ok(PALETTE.has(v), type); n++; }
    assert.ok(n > 90, `${type}/${state} has presence (${n})`);
    if (state === 'idle') masks.add(Array.from(t, (v) => (v ? 1 : 0)).join(''));
  }
  assert.equal(masks.size, types.length);
});

test('the groove: cut on the ground, broken in the air, not on water, persistent', () => {
  const g = createGroove();
  g.reset(256);
  const p = { speed: 6, cover: COVER.MOOR, airborne: false };
  for (let x = 20; x <= 60; x += 2) g.cut(x, 50, p, x / 100, [-0.5, -0.5]);
  for (let x = 62; x <= 90; x += 2) g.cut(x, 50, { ...p, airborne: true }, x / 100);
  for (let x = 92; x <= 130; x += 2) g.cut(x, 50, p, x / 100);
  for (let x = 20; x <= 60; x += 2) g.cut(x, 100, { ...p, cover: COVER.SHALLOW }, 2);
  for (let x = 20; x <= 60; x += 2) g.cut(x, 150, { ...p, cover: COVER.SNOW }, 3);
  const d = g.data, at = (x, y) => d[y * 256 + x];
  assert.equal(at(40, 50), G.CUT);
  assert.equal(at(76, 50), G.NONE);
  assert.equal(at(110, 50), G.CUT);
  assert.equal(at(40, 100), G.NONE);
  assert.ok(at(40, 150) === G.SNOW && at(40, 152) === G.SNOW_EDGE);
});

test('a crossed contour carries light along its own line', () => {
  const W = 128, lvl = new Int16Array(W * W), t = createTravel();
  for (let x = 4; x < 120; x++) lvl[60 * W + x] = 205;
  t.reset({ lvl, W });
  const n = t.start(205, 40, 63, 0);
  assert.ok(n > 80, 'flooded ' + n);
  const fb = new Uint32Array(SCREEN_W * SCREEN_H);
  t.paint(fb, 0, 0, 0.2, 0);
  assert.ok(fb[60 * SCREEN_W + 75] !== 0 && fb[60 * SCREEN_W + 40] === 0, 'the head has moved outward');
  assert.equal(t.start(999, 40, 60, 1), 0);
});

test('gesture prompt: a label for every kind, boxed in the bottom margin clear of the key bar, with a need needle', () => {
  for (const kind of Object.values(GESTURE_BY_TYPE)) assert.ok(gestureLabel(kind).length > 1);
  for (const chain of [0, 2, 3, 4, 5]) {
    const B = promptBox(70, chain);
    assert.ok(B.x >= 0 && B.x + B.w <= SCREEN_W && B.y > SCREEN_H * 0.6 && B.y + B.h <= SCREEN_H);
    if (chain) { const k = keyBoxLayout(chain); assert.ok(B.x >= k.x + k.w || B.y + B.h <= k.y, 'clear of the key bar at ' + chain); }
  }
  const n = needle({ need: 7, have: 3.5 });
  assert.ok(n.have < n.need && !n.met);
  assert.ok(needle({ need: 7, have: 8 }).met);
  assert.ok(needle({ progress: 0.5 }).have > 0);
  const world = { pois: [{ id: 'a', type: 'trig', x: 10, y: 10 }] };
  assert.equal(activeGesture({ world, player: { x: 12, y: 10 } }).kind, 'orbit');
  assert.equal(activeGesture({ world, player: { x: 40, y: 10 } }), null);
});
