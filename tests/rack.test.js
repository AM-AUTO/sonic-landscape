/** The bed and the track over it: the patch is sound, the form follows the stone, and nothing depends on the recording. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, RACK } from '../desk/rack.js';
import { GLENS } from '../src/audio/rack/glens.js';
import { Performer } from '../src/audio/rack/performer.js';
import { Listener } from '../src/audio/rack/listen.js';
import { TRACKS } from '../src/audio/v3/tracks/index.js';
import { LEVELS } from '../src/world/levels/index.js';
import { PATCHES } from '../desk/patches.js';
import { LEVEL_BPM } from '../src/world/codes.js';

const SR = 22050, land = { height: 0.2, slope: 0.4, speed: 0.4, ground: 0.5, gulf: 0, air: 0 };
const hoot = () => Float32Array.from({ length: SR * 16 }, (_, i) => (i % (SR * 4) < SR ? 0.6 : 0) * Math.sin(i / SR * 652 * 2 * Math.PI));
function play(p, secs, over = {}) {
  const n = Math.floor(secs * SR), L = new Float32Array(n), R = new Float32Array(n); let e = 0;
  for (let i = 0; i < n; i += 512) { p.feed({ ...land, ...over }); if (i % 5120 === 0) p.event('contour', { v: 0.6 }); p.process(L.subarray(i, i + 512), R.subarray(i, i + 512), Math.min(512, n - i)); }
  for (let i = 0; i < n; i++) { assert.ok(Math.abs(L[i]) <= 1 && Math.abs(R[i]) <= 1, 'finite and inside full scale'); e += L[i] ** 2 + R[i] ** 2; }
  return 10 * Math.log10(e / n / 2 + 1e-12);
}
const only = process.env.RACK_GLEN;          // one glen at a time, to run several side by side
for (const [id, G] of Object.entries(GLENS)) {
  if (only && only !== id) continue; const keys = Object.values(G.track.keys), first = keys[0], built = !G.track.plainStart;
  test(`${id}: every cable and knob of the bed exists on the desk`, () => {
    const type = (m) => TYPES[RACK.find((r) => r.id === m)?.type];
    for (const [a, b, v] of [...G.bed.cables, ...(G.track.bedCables || [])]) { const [am, ao] = a.split('.'), [bm, bi] = b.split('.'); assert.ok(type(am)?.outs.includes(ao), a); assert.ok(type(bm)?.ins.includes(bi), b); assert.ok(Number.isFinite(v)); }
    for (const [k, v] of Object.entries(G.bed.knobs)) { const [m, q] = k.split('.'), d = type(m)?.knobs.find((x) => x.id === q); assert.ok(d && v >= d.min && v <= d.max, `${k} ${v}`); }
  });
  test(`${id}: the form is whole, and the beat is the one the physics expects`, () => {
    const T = G.track; assert.equal(T.bpm, LEVEL_BPM[id]);
    for (const [s, list] of Object.entries(T.stages)) for (const n of list) { const c = T.scenes[n]; assert.ok(c, `${s} wants ${n}`); if (c.chords) assert.ok(T.chords[c.chords], n); if (c.beat) assert.ok(T.kits[c.beat]?.every((r) => r.length === 16), n); }
    const level = LEVELS.find((l) => l.id === id); for (const k of level.gate.chain) assert.ok(T.keys[k], k);
  });
  if (!built) test(`${id}: its patches are the desk's own, untouched, and a new one goes in where the form says`, () => {
    assert.ok(G.stock && !(G.track.bedCables || []).length); const names = G.track.beds ? Object.values(G.track.beds) : [PATCHES.find((q) => q.cables === G.bed.cables)?.id]; for (const n of names) { const q = PATCHES.find((d) => d.id === n); if (n !== 'skirt') assert.ok(q && G.beds[n].cables === q.cables && G.beds[n].knobs === q.knobs, String(n)); }
    const p = new Performer(SR, { ...G, seed: 3 }); play(p, 2); assert.equal(p.rack.sample, null); if (G.track.beds) { p.event('wake', { id: 'x', key: first }); play(p, 3); assert.equal(p.bedName, G.track.beds.k1); }
  });
  if (!built) test(`${id}: it starts on the patch alone, grows as places wake, peaks at the gate and ends on the bed`, () => {
    const p = new Performer(SR, { ...G, seed: 4 }); play(p, 2); const bare = play(p, 10); assert.ok(bare > -40, `begins inaudible: ${bare}`); keys.forEach((key, i) => { p.event('wake', { id: 'p' + i, key }); play(p, 5); assert.equal(p.stage, 'k' + (i + 1)); }); const woken = play(p, 6);
    p.event('opening', { seconds: 6 }); play(p, 5); assert.equal(p.stage, 'rise'); p.event('open'); assert.equal(p.stage, 'peak'); play(p, 3); const peak = play(p, 9); p.event('complete'); play(p, 9); assert.equal(p.stage, 'record'); p.event('end'); assert.equal(p.stage, 'after'); play(p, 10); const after = play(p, 3); assert.ok(peak > bare + 2, `${bare} ${peak}`); assert.ok(after < peak - 3, `${woken} ${peak} ${after}`);
  });
  if (!built) test(`${id}: it has quiet scenes and wild ones, and the picture is told which`, () => { const v = Object.values(G.track.scenes).map((c) => { const p = Object.create(Performer.prototype); p.scene = c; return p.mood.storm; }); assert.ok(Math.min(...v) < 0.1 && Math.max(...v) >= 0.6, v.join()); });
  if (built) test(`${id}: it comes up from almost nothing to a blow, grows as places wake, peaks at the gate and ends on the bed`, () => {
    const p = new Performer(SR, { ...G, sample: hoot(), seed: 4 }); const first = play(p, 4); play(p, 12); const near = play(p, 12); play(p, 5); const blow = play(p, 2); let hole = 0, bare = 0; for (let i = 0; i < 20; i++) { const v = play(p, 1); hole = Math.min(hole, v); bare += 10 ** (v / 10) / 20; } bare = 10 * Math.log10(bare);
    p.event('wake', { id: 'x', key: 'water' }); play(p, 3); assert.equal(p.stage, 'water'); const woken = play(p, 6);
    p.event('wake', { id: 'y', key: 'stone' }); p.event('opening', { seconds: 6 }); play(p, 3); assert.equal(p.stage, 'rise'); play(p, 3);
    p.event('open'); assert.equal(p.stage, 'peak'); const peak = play(p, 6); p.event('complete'); play(p, 1); assert.equal(p.stage, 'record'); p.event('end'); assert.equal(p.stage, 'after'); play(p, 8); const after = play(p, 3);
    assert.ok(first > -46, `begins inaudible: ${first}`); assert.ok(near > first + 5 && blow > near + 5, `${first} ${near} ${blow}`); assert.ok(blow > hole + 5, `${blow} ${hole}`); assert.ok(peak > bare + 2, `${bare} ${peak}`); assert.ok(peak > woken + 1.5, `${woken} ${peak}`); assert.ok(after < peak - 5, `${peak} ${after}`);
  });
  test(`${id}: things go wrong with it once a place is awake, never the same one twice running, and it always comes back`, () => {
    const p = new Performer(SR, { ...G, sample: hoot(), seed: 9 }); play(p, 24); assert.equal(p.log.filter((l) => l[1] === 'odd').length, 0); p.event('wake', { id: 'x', key: first }); let quiet = 0; for (let i = 0; i < 70; i++) { quiet = play(p, 1) < -45 ? quiet + 1 : 0; assert.ok(quiet < 4, 'stuck in silence'); }
    const odd = p.log.filter((l) => l[1] === 'odd').map((l) => l[2]); assert.ok(odd.length >= (G.track.oddEvery && G.track.oddEvery[1] > 25 ? 2 : 3), odd.join()); odd.forEach((k, i) => assert.ok(k !== odd[i - 1], odd.join())); assert.ok(p.shift === 0 || p.after);
  });
  test(`${id}: drawing back and holding winds the sound up slowly, and letting go lets it off`, () => {
    const p = new Performer(SR, { ...G, sample: hoot(), seed: 2 }), land = { height: 0.2, slope: 0.1, speed: 0, ground: 1, gulf: 0, air: 0 }, L = new Float32Array(735), R = new Float32Array(735), run = (secs, pull) => { for (let i = 0; i < secs * 60; i++) { p.feed({ ...land, pull }); p.process(L, R, 735); assert.ok(L.every(Number.isFinite)); } };
    run(3, 0); run(0.3, 1); assert.equal(p.wound, null, 'a quick pull leaves the music alone'); run(0.4, 1); assert.ok(p.wound); const loose = p.wound.h; assert.ok(loose > 2 && p.wound.deep < 0.4); run(1.5, 1); assert.ok(p.wound.h < loose && p.wound.h === 1); p.event('sling', { v: 1 }); assert.equal(p.wound, null); run(1, 0); assert.equal(p.wound, null);
  });
  test(`${id}: every kind of place has a sound of its own, heard over the music, and what is played there goes round after`, () => {
    const what = ['lochan', 'cairn', 'stone', 'bothy', 'waterfall', 'crag', 'summit'], sum = {}, land = { height: 0.3, slope: 0.1, speed: 0.4, ground: 1, gulf: 0, air: 0, pull: 0 };
    for (const w of [null, ...what]) { const p = new Performer(SR, { ...G, sample: hoot(), seed: 6, solo: w ? ['tune', 'kit', 'cry', 'beast'] : null }); p.join({ keys: [first] }); if (w) { p.step = () => {}; } const L = new Float32Array(735), R = new Float32Array(735); let e = 0, z = 0, n = 0; if (!w) for (let i = 0; i < 300; i++) { p.feed(land); p.process(L, R, 735); } if (w) p.event('part', { id: 'q', what: w, kind: 'x', note: 2, v: 0.5 });
      for (let i = 0; i < (w ? 18 : 240); i++) { p.feed(land); p.process(L, R, 735); for (let k = 1; k < 735; k++) { e += L[k] ** 2; z += (L[k] - L[k - 1]) ** 2; n++; } } sum[w] = { db: 10 * Math.log10(e / n + 1e-12), bright: Math.sqrt(z / e) }; }
    for (const w of what) assert.ok(sum[w].db > sum.null.db - 9, `${w} is buried: ${JSON.stringify(sum)}`); 
    const p = new Performer(SR, { ...G, sample: hoot(), seed: 6 }); p.join({ keys: [first] }); play(p, 1); p.event('enter', { id: 'c' }); for (let i = 0; i < 4; i++) { p.event('part', { id: 'c', what: 'stone', note: i, v: 0.5 }); play(p, 0.4); } p.event('leave', { id: 'c' }); assert.equal(p.loops.length, 1); assert.equal(p.loops[0].at.size, 4);
    p.event('enter', { id: 'd' }); p.event('part', { id: 'd', what: 'crag', note: 1 }); p.event('leave', { id: 'd' }); assert.equal(p.loops.length, 1, 'one strike is not a phrase');
  });
  test(`${id}: plays without its recording, and two runs are not the same`, () => {
    const a = new Performer(SR, { ...G, seed: 1 }), b = new Performer(SR, { ...G, seed: 2 }); for (const p of [a, b]) { p.event('wake', { id: 'y', key: first }); play(p, 14); }
    assert.notDeepEqual(a.rows.flat().concat(a.line, a.turn, a.variation), b.rows.flat().concat(b.line, b.turn, b.variation));
  });
  test(`${id}: the first score is still there to go back to`, () => assert.ok(Object.values(TRACKS).some((t) => t.id === id)));
}
test('a place wakes once, and a run joined part way starts where it is', () => {
  const level = LEVELS[0], G = GLENS.corryvreckan, ear = new Listener(level, G.track), poi = level.pois.find((q) => q.type === 'lochan'), st = { t: 1, player: { x: 1, y: 1 }, events: [{ type: 'poi', full: true, poi }] };
  assert.deepEqual(ear.read(st).events.map((e) => e[0]), ['wake']); assert.equal(ear.read(st).events.length, 0);
  const late = new Listener(level, G.track).joined({ awake: [{ poiId: poi.id, type: 'lochan' }], gateOpen: false }); assert.deepEqual(late.keys, ['water']);
});
