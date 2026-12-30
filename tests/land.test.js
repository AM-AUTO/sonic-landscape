import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createLand, GLENS } from '../src/render/land.js';
import { createRelief } from '../src/render/relief.js';
import { PAL_U32 as U } from '../src/render/palette.js';
import { SCREEN_W as SW, SCREEN_H as SH } from '../src/world/codes.js';

const N = 160, IDS = Object.keys(GLENS);
// a cone to the north of the stone, on flat ground
const height = new Float32Array(N * N).map((_, i) => 100 + Math.max(0, 900 - 32 * Math.hypot((i % N) - 80, ((i / N) | 0) - 40)));
const world = (id, more = {}) => ({ size: N, height, minH: 100, cover: new Uint8Array(N * N).fill(3), level: { id }, structures: [], pois: [], ...more });
const S = (o = {}) => ({ x: 80, y: 100, z: 0, vx: 0, vy: 0, clock: 3, beat: 2, dt: 1 / 60, structures: {}, stone() {}, ...o });
const shot = (id, o, w) => { const l = createLand(), fb = new Uint32Array(SW * SH); l.reset(w || world(id), 0); l.paint(fb, S(o)); return { l, fb }; };

test('the hill stands up: it is higher on the screen than the flat ground at the same distance, and hides what is behind it', () => {
  const r = createRelief(); r.reset(world('coe')); r.cast(80, 100, 0);
  const top = r.project(80, 40), flat = r.project(120, 40, 0, {}); assert.ok(top.y < flat.y - 30);
  let behind = 0; for (let y = 0; y < SH; y++) { const q = y * SW + SW / 2; if (r.mz[q] && r.my[q] < 25 && r.my[q] > 12) behind++; } assert.equal(behind, 0);
});
test('a point put on the screen is the ground drawn there', () => {
  const r = createRelief(); r.reset(world('coe')); for (const yaw of [0, 0.7, -2.4]) { r.cast(80, 100, yaw); const c = r.cam, x = 80 + c.fx * 14 + c.rx * 6, y = 100 + c.fy * 14 + c.ry * 6, e = r.project(x, y), q = Math.round(e.y) * SW + Math.floor(e.x); assert.ok(Math.hypot(r.mx[q] - x, r.my[q] - y) < 2, `yaw ${yaw}`); }
});
test('a lean on the screen is a lean on the map, whichever way the view faces', () => {
  const l = createLand(); l.reset(world('coe'), 0); const fb = new Uint32Array(SW * SH);
  for (const yaw of [0, 1.1, 3]) { l.face(yaw); l.paint(fb, S()); const a = l.lean(0, -1), b = l.lean(1, 0); assert.ok(Math.hypot(a.x - Math.sin(yaw), a.y + Math.cos(yaw)) < 1e-6); assert.ok(Math.hypot(b.x - Math.cos(yaw), b.y - Math.sin(yaw)) < 1e-6); assert.ok(Math.abs(Math.hypot(l.lean(0.6, 0.8).x, l.lean(0.6, 0.8).y) - 1) < 1e-6); }
});
test('the view comes round behind the stone, and holds still while it does not move', () => {
  const l = createLand(), fb = new Uint32Array(SW * SH); l.reset(world('coe'), 0); for (let i = 0; i < 240; i++) l.paint(fb, S({ vx: 9 })); assert.ok(Math.abs(l.yaw - Math.PI / 2) < 0.15); const y = l.yaw; for (let i = 0; i < 60; i++) l.paint(fb, S()); assert.equal(l.yaw, y);
});
test('every glen draws the same hill its own way', () => {
  const all = IDS.map((id) => shot(id).fb); for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) { let d = 0; for (let i = 0; i < all[a].length; i++) if (all[a][i] !== all[b][i]) d++; assert.ok(d > all[a].length * 0.2, IDS[a] + ' / ' + IDS[b]); }
});
test('marks last: ground the stone has crossed stays scored', () => {
  const l = createLand(), a = new Uint32Array(SW * SH), b = new Uint32Array(SW * SH); l.reset(world('coe'), 0); l.paint(a, S({ y: 104 })); for (let i = 0; i <= 40; i++) l.paint(b, S({ y: 104 - i / 10, still: false })); l.paint(b, S({ y: 104, still: true })); let d = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++; assert.ok(d > 20);
});
test('the open gate is seen over the hill; the shut one is not', () => {
  const w = world('coe', { gate: { x: 80, y: 10, side: 'N' } }), red = (o) => shot('coe', { clock: 3, ...o }, w).fb.reduce((n, c) => n + (c === U.ember ? 1 : 0), 0); assert.ok(red({ open: 1 }) > red({ open: 0 }) + 60);
});
test('nothing standing in front of the stone hides it', () => {
  const w = world('coe', { structures: [{ poiId: 'a', x: 80, y: 104, r: 6, parts: [{ id: 0, kind: 'wall', x: 70, y: 104, x2: 90, y2: 104, r: 0.3, z: 1.8, solid: true }] }] });
  const mark = 0xff123456, fb = shot('coe', { stone(f, e) { for (let y = -8; y <= 8; y++) for (let x = -8; x <= 8; x++) f[(Math.round(e.y) - 8 + y) * SW + Math.round(e.x) + x] = mark; } }, w).fb; let n = 0; for (const c of fb) if (c === mark) n++; assert.ok(n > 289 * 0.8, String(n));
});
test('no deer and no stilt figure anywhere in the drawing code or the levels', () => {
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d + '/' + e.name) : [d + '/' + e.name])), root = new URL('../src', import.meta.url).pathname;
  for (const f of walk(root + '/render')) assert.ok(!/deer|\bstag\b|antler|\bhinds?\b|\bherd\b|watchers/i.test(readFileSync(f, 'utf8')), f);
  assert.ok(!/'deer'/.test(readFileSync(root + '/world/levels/rannoch.js', 'utf8')));
});
test('eight kinds of place, eight shapes, and each changes when it is woken', () => {
  const kinds = ['trig', 'cairn', 'lochan', 'waterfall', 'bothy', 'stone', 'crag', 'summit'], pic = (type, on) => { const w = world('corryvreckan', { pois: [{ id: 'q', type, x: 80, y: 84 }] }); return shot('corryvreckan', { awake: () => on }, w).fb; }, diff = (a, b) => a.reduce((n, c, i) => n + (c !== b[i] ? 1 : 0), 0), off = kinds.map((k) => pic(k, false)), on = kinds.map((k) => pic(k, true));
  for (let i = 0; i < 8; i++) { assert.ok(diff(off[i], on[i]) > 60, kinds[i] + ' ' + diff(off[i], on[i])); for (let j = 0; j < i; j++) assert.ok(diff(off[i], off[j]) > 80, kinds[i] + ' / ' + kinds[j] + ' ' + diff(off[i], off[j])); }
});
test('calm is nearly bare and a storm is not', () => { const all = [], bad = []; for (const id of IDS) { const edges = (storm) => { const l = createLand(), a = new Uint32Array(SW * SH); l.reset(world(id), 0); for (let i = 0; i < 3; i++) l.paint(a, S({ y: 104, still: false, storm, beat: 1, odd: null })); let n = 0; const lum = (v) => (v & 255) * 0.21 + ((v >> 8) & 255) * 0.72 + ((v >> 16) & 255) * 0.07; for (let i = 1; i < a.length; i++) if (Math.abs(lum(a[i]) - lum(a[i - 1])) > 90) n++; return n; }, c = edges(0), w = edges(1); all.push(`${id} ${c} ${w}`); if (!(w > c * 1.4)) bad.push(id); } assert.deepEqual(bad, [], all.join(', ')); });
