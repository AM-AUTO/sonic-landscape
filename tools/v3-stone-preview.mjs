// Mock-state frames for the rolling stone renderer (no sim needed).
// usage: node tools/v3-stone-preview.mjs [roll] [poi] [levels] [fx] [hud] [screens] [record] [reorder] [prints] [awake] [gesture] [gatef] [fast] [perf]
//        (default: all, several minutes; name the groups you want to stay under a minute)
//        writes out/v3-stone/*.png
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './lib/serve.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'out', 'v3-stone');
fs.mkdirSync(OUT, { recursive: true });
let pw;
try { pw = await import('playwright'); } catch { pw = createRequire(import.meta.url)(path.join(execSync('npm root -g').toString().trim(), 'playwright')); }
const want = process.argv.slice(2);
const sel = (k) => (k === 'reorder' ? want.includes(k) : !want.length || want.includes(k));

const PAGE = `<!doctype html><meta charset=utf-8><body><canvas id=c></canvas><script type=module>
import { createRenderer } from '/src/render/renderer.js';
import { rotateMatrix } from '/src/render/boulder.js';
import { buildWorld } from '/src/world/terrain.js';
import { LEVELS } from '/src/world/levels/index.js';
import { PAL_U32_LIST, tintAt } from '/src/render/palette.js';
import { Recorder, RecordShow, compactRoute } from '/src/game/record.js';
import { CELL_PX, COVER, dayPhase, seasonOf } from '/src/world/codes.js';
const canvas = document.getElementById('c');
const R = createRenderer(canvas);
const worlds = [];

const UNIQUE = { corryvreckan:'whirlpool', cruachan:'dam', lyon:'yew', cuillin:'pinnacle', rannoch:'viaduct', cairngorm:'scoop', coe:'staircase', nevis:'wire' };

let w, li = -1;
function level(i) { if (typeof i === 'string') i = LEVELS.findIndex(l => l.id === i); if (i !== li) { w = worlds[i] || (worlds[i] = buildWorld(LEVELS[i])); li = i; R.setWorld(w); } return w; }
const PAL = new Set(PAL_U32_LIST.map(u => u & 0xffffff));
let bad = 0;
function audit() { const u = new Uint32Array(canvas.getContext('2d').getImageData(0,0,384,216).data.buffer); for (const v of u) if (!PAL.has(v & 0xffffff)) bad++; }
const rotFor = (ax, ay, ang) => rotateMatrix([1,0,0,0,1,0,0,0,1], ax, ay, 0, ang);
let clock = 5;
function state(o) {
  const poi = o.poi != null ? (typeof o.poi === 'number' ? w.pois[o.poi] : w.pois.find(q => q.type === o.poi)) : null;
  const x = poi ? poi.x + (o.dx ?? 3) : o.x ?? w.spawn.x, y = poi ? poi.y + (o.dy ?? 2) : o.y ?? w.spawn.y;
  const vx = o.vx || 0, vy = o.vy || 0;
  const player = { x, y, vx, vy, speed: Math.hypot(vx, vy), heading: Math.atan2(vy, vx), elevation: w.heightAt(x, y), cover: o.cover ?? w.coverAt(x, y),
    moving: Math.hypot(vx, vy) > .3, z: o.z || 0, airborne: (o.z || 0) > .1, slip: o.slip || 0, radius: .55, rot: o.rot || rotFor(0,1,0),
    spin: { x: -vy/.55, y: vx/.55, rate: o.rate ?? Math.hypot(vx,vy)/.55 }, resting: !!o.resting };
  const tod = o.tod ?? .35;
  return { world: w, level: w.level, t: clock, player, timeOfDay: tod, phase: dayPhase(tod), events: [], proximity: [],
    awake: (o.awake || []).map(id => ({ poiId: id, type: w.pois.find(q=>q.id===id).type, t: 0 })),
    resonance: (o.awake || []).map(id => ({ poiId: id, type: w.pois.find(q=>q.id===id).type, strength: .8 })),
    chainProgress: w.gate.chain.map((type,i) => ({ type, resonating: i < (o.lit||0), remaining: 60, nearest: { x: w.gate.x, y: w.gate.y, dist: 40 } })),
    gateOpen: !!o.gateOpen, knowledge: o.knowledge || {}, discovered: [], trail: [], gesture: o.gesture || null };
}
function draw(s, ui) { R.draw(s, { screen: 'play', ...ui, time: clock }); }
function fresh() { R._R.light.phase = null; R._R.lastNow = null; R._R.cam.ready = false; clock += 20; R._R.stone.px = null; R._R.groove.reset(w.size*CELL_PX); R._R.parts.clear(); R._R.travel.clear(); R._R.ripples.length = 0; R._R.pulses.length = 0; R._R.poiFx.clear(); }
function still(o, ui = {}) { fresh(); const s = state(o); for (let i = 0; i < 4; i++) { clock += 1/60; draw(s, ui); } audit(); return s; }
function sheet(cols, rows, cw, ch, sc) { const c = document.createElement('canvas'); c.width = cols*(cw*sc+4)+4; c.height = rows*(ch*sc+4)+4; const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.fillStyle = '#ff00ff'; x.fillStyle = '#444'; x.fillRect(0,0,c.width,c.height);
  return { c, x, at(i, j, sx, sy) { x.drawImage(canvas, sx, sy, cw, ch, 4 + i*(cw*sc+4), 4 + j*(ch*sc+4), cw*sc, ch*sc); } }; }
const full = (sc) => { const c = document.createElement('canvas'); c.width = 384*sc; c.height = 216*sc; const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(canvas,0,0,c.width,c.height); return c.toDataURL(); };
/** run a path: fn(k) gives player overrides per 1/60 step */
function run(n, fn, ui) { let s; for (let k = 0; k < n; k++) { clock += 1/60; const o = fn(k); s = state(o); draw(s, typeof ui === 'function' ? ui(k) : ui || {}); if (o.ev) for (const [m, e] of o.ev) R[m](e); } audit(); return s; }
window.P = {
  site(li_, type, o = {}) {
    level(li_); const S = o.form ? w.structures.find(q => !['bowl','skittles','skerries','flume','room','circle','gully','ramp'].includes(q.form)) : w.structures.find(q => q.type === type);
    fresh(); const poi = S.poiId, hits = S.parts.slice(0, o.hits || 0).map(p => p.id);
    const mk = (k) => { const s = state({ x: S.x + (o.dx ?? 2), y: S.y + (o.dy ?? 2), tod: o.tod, vx: o.vx || 3, vy: o.vy || 1, awake: o.wake && k > 1 ? [poi] : [] });
      s.structures = { [poi]: { hits, broken: (o.broken || []).map(i => S.parts[i].id), done: !!o.done } }; if (o.rule) s.rule = o.rule; if (o.rule === 'lies') s.lie = { sources: [{ x: S.x, y: S.y, r: 120 }], settled: 0, woken: [], strength: 1, angle: .5, dx: 3, dy: -2 }; if (o.rule === 'ear') s.lamp = { x: -.8, y: -.6 }; return s; };
    for (let k = 0; k < (o.n || 6); k++) { clock += 1/60; draw(mk(k)); } audit(); return full(o.sc || 2);
  },
  blank(li_, o = {}) {
    level(li_); fresh(); const S = w.structures[0]; let s;
    let rv = null; const x0 = o.x ?? S.x - 34, y0 = o.y ?? S.y + 10, n = o.n || 300, trail = [];
    for (let k = 0; k < n; k++) { clock += 1/60; const a = k / 60; const x = x0 + a*9, y = y0 - Math.sin(a*1.3)*7;
      s = state({ x, y, vx: 9, vy: -5*Math.cos(a*1.3), tod: o.tod }); s.rule = 'blank'; s.survey = .1; s.structures = {};
      if (!rv) rv = { cell: 4, w: 96, h: 96, data: new Uint8Array(9216), version: 0 };
      for (let j = 0; j < 96; j++) for (let i = 0; i < 96; i++) if (!rv.data[j*96+i] && Math.hypot(i*4+2-x, j*4+2-y) < 34) { rv.data[j*96+i] = 1; rv.version++; } s.reveal = rv; draw(s); }
    audit(); return full(o.sc || 2);
  },

  /** a time of day at which this level really is in the named phase */
  tod(id, phase) { const lv = LEVELS.find(l => l.id === id); let hits = [];
    for (let t = 0; t < 1; t += 0.01) { const c = tintAt(t, lv.palette && lv.palette.tint, seasonOf(lv)); const ph = c.night > 0.75 ? 'night' : c.night > 0.06 || c.warm >= 0.25 ? 'dusk' : 'day'; if (ph === phase) hits.push(t); }
    return hits.length ? hits[hits.length >> 1] : null; },
  /** the album in another running order (nothing in render may care) */
  reorder(ids) { LEVELS.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)); li = -1; return LEVELS.map(l => l.id).join(' '); },
  bad: () => bad,
  roll() {
    const S = sheet(8, 6, 24, 24, 8);
    const rows = [ {lv:0, ax:0, ay:1, cover:0}, {lv:0, ax:-1, ay:0, cover:0}, {lv:5, ax:-.7, ay:.7, tod:.88, poi:1}, {lv:4, ax:0, ay:1, cover:COVER.SNOW}, {lv:0, ax:0, ay:1, rate:25}, {lv:0, ax:0, ay:1, cover: COVER.SCREE} ];
    rows.forEach((r, j) => { level(r.lv); for (let i = 0; i < 8; i++) {
      still({ poi: r.poi, dx: 9, dy: 8, x: w.spawn.x+6, y: w.spawn.y+10, rot: rotFor(r.ax, r.ay, i*Math.PI/4), tod: r.tod, cover: r.cover, rate: r.rate, vx: r.rate ? 12 : 0 });
      const p = R._R.stoneScreen; S.at(i, j, p.x-12, p.y-12); } });
    return S.c.toDataURL();
  },
  states() {   // hop heights and landing squash
    level(0); const S = sheet(8, 1, 32, 48, 6);
    [0, .5, 1, 2, 3].forEach((z, i) => { still({ z, rot: rotFor(0,1,.6) }); const p = R._R.stoneScreen; S.at(i, 0, p.x-16, p.y+Math.round(z*7.2)-36); });
    still({ rot: rotFor(0,1,.6) }); R.impact({ type: 'land', impact: .8, cover: 0 }); for (let k = 0; k < 3; k++) { const s = state({ rot: rotFor(0,1,.6) }); clock += 1/60; draw(s); const p = R._R.stoneScreen; S.at(5+k, 0, p.x-16, p.y-36); }
    return S.c.toDataURL();
  },
  poi(li_, tod) {
    level(li_); const types = ['trig','cairn','lochan','waterfall','bothy','stone','crag','summit']; const S = sheet(8, 4, 56, 56, 4);
    types.forEach((t, i) => { const q = w.pois.find(p => p.type === t); if (!q) return;
      const modes = [ {dx:16, dy:12}, {dx:5, dy:4, gesture: { poiId: q.id, type: t, kind: q.gesture, progress: .6, primed: true }}, {dx:14, dy:10, awake:[q.id]}, {dx:12, dy:9, awake:[q.id], hit:true} ];
      modes.forEach((m, j) => { still({ poi: t, tod, ...m }, { clock: { beat: 4.05 } }); if (m.hit) { R.impact({ type:'hit', kind: t, poiId: q.id, impact: .9 }); run(22, () => ({ poi: t, tod, ...m }), { clock: { beat: 4.6 } }); }
        const sx = Math.round(q.x*CELL_PX+2) - R._R.cam.drawX, sy = Math.round(q.y*CELL_PX+2) - R._R.cam.drawY; S.at(i, j, sx-28, sy-36); }); });
    return S.c.toDataURL();
  },
  level(i, tod) {
    level(i); fresh();
    const q = w.pois.find(p => p.type === w.gate.chain[0]);
    const x0 = q.x - 22, y0 = q.y + 10;
    let rot = [1,0,0,0,1,0,0,0,1];
    run(150, (k) => { const a = k/150; const x = x0 + a*20, y = y0 - Math.sin(a*3)*7; const vx = 8, vy = -Math.cos(a*3)*8.4; const sp = Math.hypot(vx,vy); rotateMatrix(rot, -vy/sp, vx/sp, 0, sp/60/.55); return { x, y, vx, vy, rot: rot.slice(), tod, lit: 1 }; }, (k) => ({ clock: { beat: k/45 + .7 } }));
    R.flashContour(Math.floor(w.heightAt(x0+20, y0 - Math.sin(3)*7)/w.contourInterval), 0, 1);
    run(14, () => ({ x: x0+20, y: y0 - Math.sin(3)*7, vx: 0.01, rot, tod, lit: 1 }), { clock: { beat: 8.5 } });
    return full(3);
  },
  fx(name) {
    level(name === 'snow' ? 4 : name === 'water' ? 0 : 0); fresh();
    const rot = [1,0,0,0,1,0,0,0,1];
    const q = w.pois.find(p => p.type === 'cairn') || w.pois[0];
    if (name === 'gate') { run(100, () => ({ x: w.spawn.x+4, y: w.spawn.y+20, gateOpen: true, tod: .35 })); return full(3); }
    if (name === 'gatenight') { level(5); fresh(); run(100, () => ({ x: w.spawn.x+4, y: w.spawn.y+20, gateOpen: true, tod: .88 })); return full(3); }
    if (name === 'tear') { level(5); still({ poi: 'crag' }); R.impact({ type:'hit', kind:'crag', impact: 1 }); run(5, () => ({ poi: 'crag' })); return full(3); }
    if (name === 'water') { let best; for (let y = 20; y < w.size-20 && !best; y++) for (let x = 20; x < w.size-20; x++) if (w.cover[y*w.size+x] === COVER.SHALLOW) { best = {x,y}; break; }
      run(50, (k) => ({ x: best.x + k*.12, y: best.y, vx: 7, cover: COVER.SHALLOW, ev: k === 20 || k === 40 ? [['skim', { n: k/20 }]] : null })); return full(3); }
    // groove: slow, fast, slip, hop, on one sweep
    run(240, (k) => { const a = k/240; rotateMatrix(rot, 0, 1, 0, .2); const v = k < 80 ? 2 : 11; const x = w.spawn.x + (k < 80 ? k*.07 : 5.6 + (k-80)*.16), y = w.spawn.y + 20 + Math.sin(a*9)*5; return { x, y, vx: v, vy: Math.cos(a*9)*3, z: k > 190 && k < 215 ? Math.sin((k-190)/25*Math.PI)*2 : 0, slip: k > 130 && k < 170 ? .8 : 0, rot: rot.slice(), cover: name === 'snow' ? COVER.SNOW : 0, ev: k === 191 ? [['hop', {}]] : k === 215 ? [['impact', { type: 'land', impact: .7, cover: 0 }]] : null }; });
    return full(3);
  },
  hud(mode) {
    level(0); const q = w.pois.find(p => p.type === 'trig');
    if (mode === 'prompt') still({ poi: 'trig', dx: 4, dy: 3, vx: 3, lit: 1, gesture: { poiId: q.id, type: 'trig', kind: 'orbit', progress: .45 } });
    if (mode === 'north') still({ poi: 'cairn', dx: 0, dy: 3, vy: -12, lit: 1 });
    if (mode === 'banner') still({ poi: 'cairn', dx: 8, dy: 3, vx: 16, vy: 12, lit: 1, awake: [w.pois[0].id] }, { message: 'ANE VOICE', messageT: 3, messageDur: 5, messageKind: 'artefact', messageSub: 'KEY 1/2' });
    if (mode === 'rest') still({ poi: 'bothy', dx: 4, dy: 3, resting: true });
    return full(3);
  },
  screen(name, li2 = 0) { level(li2); const s = state({ poi: 'cairn', lit: 1, gateOpen: name === 'complete' }); fresh(); for (let i = 0; i < 40; i++) { clock += 1/60; draw(s, { screen: name }); } audit(); return full(3); },
  perf(li_, o) { level(li_); fresh(); const rot = [1,0,0,0,1,0,0,0,1]; const ts = []; for (let k = 0; k < 260; k++) { clock += 1/60; rotateMatrix(rot,0,1,0,.25); const s = state({ x: w.spawn.x + k*.15, y: w.spawn.y+20, vx: 9, rot, ...o }); if (k % 12 === 0) R.flashContour(Math.floor(s.player.elevation/w.contourInterval), 0, 1); const a = performance.now(); draw(s, { clock: { beat: k/30 } }); if (k > 60) ts.push(performance.now()-a); } ts.sort((a,b)=>a-b); return { avg: ts.reduce((a,b)=>a+b,0)/ts.length, p95: ts[Math.floor(ts.length*.95)] }; },
};
/** a mock recorder: a looping run across the sheet with marks at the POIs it passes */
function mockRec(i) {
  const W = level(i); const pts = [W.spawn, ...W.pois.slice(0, 6).map(q => ({ x: q.x, y: q.y })), { x: W.gate.x, y: W.gate.y }];
  const samples = [], marks = []; let t = 0;
  for (let k = 0; k + 1 < pts.length; k++) { const a = pts[k], b = pts[k+1], L = Math.hypot(b.x-a.x, b.y-a.y), n = Math.max(2, L/1.2|0);
    for (let j = 0; j < n; j++) { const f = j/n, sw = Math.sin(f*Math.PI) * (k%2?1:-1) * L*.22, nx = -(b.y-a.y)/L, ny = (b.x-a.x)/L;
      samples.push({ t: t += .1, x: Math.max(4, Math.min(W.size-5, a.x+(b.x-a.x)*f+nx*sw)), y: Math.max(4, Math.min(W.size-5, a.y+(b.y-a.y)*f+ny*sw)), speed: 8 }); }
    marks.push({ t, x: b.x, y: b.y, kind: k + 2 === pts.length ? 'gate' : 'poi', type: k + 2 === pts.length ? 'gate' : 'poi' }); }
  return { samples, marks };
}
const routeOf = (rec) => ({ points: rec.samples.filter((_, i) => i % 6 === 0).map(p => [Math.round(p.x), Math.round(p.y)]), marks: rec.marks.map(m => ({ x: Math.round(m.x), y: Math.round(m.y), type: m.type })) });
Object.assign(window.P, {
  /** the gate opening (state.gate mocked): the stone has left the last POI toward the gate */
  opening(id, p) { level(id); const q = w.pois.find(a => a.type === w.gate.chain[w.gate.chain.length - 1]) || w.pois[0]; const dx = w.gate.x - q.x, dy = w.gate.y - q.y, D = Math.hypot(dx, dy);
    const o = { x: q.x + dx / D * 18, y: q.y + dy / D * 18, awake: [q.id], vx: dx / D * 8, vy: dy / D * 8, tod: 0.3 }; fresh(); R._R.stone.openFrom = null;
    for (let k = 0; k < 40; k++) { clock += 1/60; const s = state(o); s.gate = { phase: 'opening', p }; draw(s, { clock: { beat: 4 + k/40 } }); } audit(); return full(3); },
  /** the game's own recorder and record show driving the screen */
  real(id, at, album) { level(id); fresh(); const mr = mockRec(li); const rec = new Recorder(); const s0 = state({});
    mr.samples.forEach((p, k) => rec.push({ t: k / 10, form: 0, player: { ...s0.player, x: p.x, y: p.y, speed: 8, spin: { rate: 14 } }, events: k % 90 === 45 ? [{ type: 'poi', full: true, poi: { type: 'cairn' }, power: 1 }] : k % 37 === 9 ? [{ type: 'hit', kind: 'stone', impact: .5 }] : k === mr.samples.length - 1 ? [{ type: 'level-complete' }] : [] }));
    const show = album ? new RecordShow({ album: LEVELS.map(l => ({ levelId: l.id, route: l.id === id || l.id === 'cruachan' ? compactRoute(rec) : null })) }) : new RecordShow({ rec });
    let r; for (let k = 0; k < 40; k++) { r = show.update(k ? .1 : (album ? 28 : 14) * at - 3.9, false); clock += .1; R.draw(s0, { screen: 'record', time: clock, record: r.ui }); } audit(); return full(3); },
  record(i, u) { const rec = mockRec(i); fresh(); const s = state({}); const k = Math.min(rec.samples.length-1, Math.floor(u*rec.samples.length)); clock += .1; R.draw(s, { screen: 'record', time: clock, record: { u, seconds: 14, sample: rec.samples[k], rec } }); audit(); return full(3); },
  album(u) { const routes = {}; const done = u < 0 ? 4 : 8; for (let i = 0; i < done; i++) routes[LEVELS[i].id] = routeOf(mockRec(i)); u = Math.abs(u); level(7); const s = state({}); for (let k = 0; k < 60; k++) { clock += .1; R.draw(s, { screen: 'record', time: clock, progress: { routes }, record: { u, seconds: 28, album: true } }); } audit(); return full(3); },
  async finale(u, done = 8, cue = null) { const routes = {}; for (let i = 0; i < done; i++) routes[LEVELS[i].id] = routeOf(mockRec(i)); level(7); const s = state({});
    const one = () => { clock += .1; R.draw(s, { screen: 'record', time: clock, progress: { routes }, record: { u, seconds: 28, album: true, cue } }); };
    for (let k = 0; k < 80; k++) { one(); await new Promise(r => setTimeout(r, 250)); } one(); audit(); return full(3); },
  select() { const routes = { [LEVELS[0].id]: routeOf(mockRec(0)) }; level(0); clock += 1; const ui = { screen: 'select', time: clock, selected: 0, unlocked: 3, completed: [LEVELS[0].id], progress: { routes, completed: [LEVELS[0].id] }, levels: LEVELS }; R.draw(null, ui); R.draw(null, ui); audit(); return full(3); },
  place(li_, o) { level(li_); const q = o.poi != null ? w.pois.find(p => p.type === o.poi) : null; if (o.wake) o.awake = [q.id]; if (o.gate) { o.x = w.gate.x + (o.gx || 0); o.y = w.gate.y + (o.gy || 0); o.gateOpen = true; }
    if (o.gest) o.gesture = { poiId: q.id, type: o.poi, kind: q.gesture, progress: .5, primed: true, need: 7, have: 4.6 };
    fresh(); for (let k = 0; k < (o.n || 130); k++) { clock += 1/60; draw(state(o), { clock: { beat: 4 + k/40 } }); } audit(); return full(o.sc || 3); },
});
window.ready = true;
</script>`;

const srv = await startServer(root, 0, { routes: { '/_stone.html': (req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(PAGE); } } });
const browser = await pw.chromium.launch();
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });
await page.goto((srv.url || `http://127.0.0.1:${srv.port}`) + '/_stone.html');
await page.waitForFunction(() => window.ready, null, { timeout: 20000 });
const save = async (name, expr) => { const url = await page.evaluate(expr); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(url.split(',')[1], 'base64')); console.log('out/v3-stone/' + name + '.png'); };
const ORDER = ['corryvreckan', 'cruachan', 'lyon', 'cuillin', 'rannoch', 'cairngorm', 'coe', 'nevis'];
if (sel('reorder')) console.log('order', await page.evaluate(`P.reorder(${JSON.stringify(ORDER)})`));
if (sel('roll')) { await save('roll', 'P.roll()'); await save('hop', 'P.states()'); }
if (sel('poi')) for (const [i, t, n] of [[0, 0.35, 'i-day'], [0, 0.88, 'i-night'], [4, 0.35, 'v-day'], [6, 0.88, 'vii-night']]) await save('poi-' + n, `P.poi(${i},${t})`);
if (sel('levels')) for (let i = 0; i < 8; i++) { await save(`level-${i + 1}-day`, `P.level(${i},0.35)`); await save(`level-${i + 1}-night`, `P.level(${i},0.88)`); }
if (sel('fx')) for (const n of ['groove', 'snow', 'water', 'gate', 'gatenight', 'tear']) await save('fx-' + n, `P.fx('${n}')`);
if (sel('hud')) for (const n of ['prompt', 'north', 'banner', 'rest']) await save('hud-' + n, `P.hud('${n}')`);
if (sel('real')) { for (const id of ['coe','corryvreckan','rannoch','cairngorm','cuillin','nevis','lyon','cruachan']) await save('real-' + id, `P.real('${id}',0.8,false)`); await save('real-single', `P.real('coe',0.8,false)`); await save('real-album', `P.real('nevis',0.9,true)`); }
if (sel('maps')) for (const id of ['lyon','cuillin','cairngorm','rannoch']) await save('r5-map-' + id, `P.screen('map','${id}')`);
if (sel('screens')) for (const n of ['map', 'complete', 'pause']) await save('screen-' + n, `P.screen('${n}')`);
if (sel('cue')) { const c = (part, index, levelId, p) => JSON.stringify({ part, index, levelId, p }); let k = 0;
  for (const q of [c('cameo',0,'corryvreckan',.5), c('cameo',3,'coe',.6), c('home',1,'nevis',.5), c('final',0,'nevis',.5)]) await save(`cue-${k++}`, `P.finale(0.9,8,${q})`); }
if (sel('finale')) { await save('fin-all-55', 'P.finale(0.55)'); await save('fin-all-100', 'P.finale(1)'); await save('fin-one-55', 'P.finale(0.55,1)'); await save('fin-one-100', 'P.finale(1,1)'); }
if (sel('record')) { for (const [i, u] of [[0, 0.3], [6, 0.62], [0, 1], [5, 0.8]]) await save(`record-${i + 1}-${Math.round(u * 100)}`, `P.record(${i},${u})`); for (const u of [-0.5, 0.55, 1]) await save(`record-album-${Math.round(u * 100)}`, `P.album(${u})`); await save('select', 'P.select()'); }
if (sel('prints')) for (const id of ORDER) for (const ph of ['day', 'dusk', 'night']) { const t = await page.evaluate(`P.tod('${id}','${ph}')`); if (t == null) console.log('no', ph, id); else await save(`r3-${id}-${ph}`, `P.place('${id}',{tod:${t},n:8,sc:1})`); }
if (sel('awake')) for (const [id, t, tod] of [['corryvreckan', 'bothy', 0.35], ['corryvreckan', 'bothy', 0.88], ['cruachan', 'waterfall', 0.35], ['corryvreckan', 'waterfall', 0.35], ['lyon', 'waterfall', 0.35], ['coe', 'crag', 0.35], ['cairngorm', 'crag', 0.35], ['corryvreckan', 'stone', 0.35], ['rannoch', 'lochan', 0.35]]) await save(`r3-awake-${t}-${id}${tod > .8 ? '-night' : ''}`, `P.place('${id}',{poi:'${t}',dx:7,dy:5,wake:true,tod:${tod}})`);
if (sel('opening')) for (const [id, ps] of [['corryvreckan', [0.08, 0.35, 0.7, 1]], ['rannoch', [0.35]], ['cuillin', [0.5]]]) for (const p of ps) await save(`r4-open-${id}-${Math.round(p * 100)}`, `P.opening('${id}',${p})`);
if (sel('gesture')) for (const [i, t] of [[0, 'cairn'], [5, 'trig']]) await save('gest-' + t, `P.place(${i},{poi:'${t}',dx:8,dy:6,gest:true})`);
if (sel('gatef')) for (const [i, gx, gy] of [[0, 16, -14], [5, 20, 8]]) await save('gate-' + i, `P.place(${i},{gate:true,gx:${gx},gy:${gy},n:200})`);
if (sel('fast')) await save('fast', `P.place(5,{vx:17,vy:6,tod:.35,n:90})`);
if (sel('site')) for (const [id, t] of [['corryvreckan','cairn'],['corryvreckan','stone'],['corryvreckan','bothy'],['cairngorm','trig'],['cruachan','lochan'],['cruachan','waterfall'],['coe','crag'],['nevis','summit']]) await save(`r5-${t}-${id}`, `P.site('${id}','${t}',{dx:5,dy:3})`);
if (sel('form')) for (const id of ORDER) await save(`r5-form-${id}`, `P.site('${id}',null,{rule:'normal',form:true,dx:6,dy:7,tod:.35})`);
if (sel('hit')) { await save('r5-hit-stone', `P.site('corryvreckan','stone',{hits:5,dx:1,dy:1})`); await save('r5-done-cairn', `P.site('corryvreckan','cairn',{hits:5,broken:[0,1,4,6],done:true,dx:9,dy:6})`); await save('r5-bothy-in', `P.site('corryvreckan','bothy',{hits:2,dx:0,dy:0,tod:.88})`); }
if (sel('wk')) for (const [id,t,tod] of [['corryvreckan','bothy',.35],['nevis','summit',.88],['nevis','waterfall',.5]]) for (const n of [40,100,260]) await save(`r5-wake-${id}-${t}-${n}`, `P.site('${id}','${t}',{wake:true,done:true,dx:14,dy:9,tod:${tod},n:${n},sc:1})`);
if (sel('wk1')) for (const [id,t,tod] of [['corryvreckan','bothy',.35],['nevis','bothy',.35],['nevis','waterfall',.88]]) await save(`r5-w1-${id}-${t}`, `P.site('${id}','${t}',{wake:true,done:true,dx:14,dy:9,tod:${tod},n:55,sc:1})`);
if (sel('wk2')) for (const [id,t,tod] of [['corryvreckan','bothy',.35],['nevis','bothy',.35],['nevis','waterfall',.88]]) await save(`r5-w2-${id}-${t}`, `P.site('${id}','${t}',{wake:true,done:true,dx:14,dy:9,tod:${tod},n:230,sc:1})`);
if (sel('r2')) { await save('r6-summit-nevis', `P.site('nevis','summit',{dx:9,dy:7})`); await save('r6-summit-done', `P.site('coe','summit',{hits:3,done:true,dx:-9,dy:8})`); await save('r6-cairn', `P.site('corryvreckan','cairn',{dx:8,dy:5})`); await save('r6-lochan', `P.site('cruachan','lochan',{dx:8,dy:5,hits:3})`); await save('r6-circle', `P.site('corryvreckan','stone',{dx:6,dy:4})`); await save('r6-cairn-wake', `P.site('corryvreckan','cairn',{dx:14,dy:9,wake:true,n:230,hits:3})`); }
if (sel('r3')) for (const n of [40, 85, 230]) await save(`r6-wake-nevis-${n}`, `P.site('nevis','waterfall',{wake:true,done:true,dx:14,dy:9,tod:.88,n:${n}})`);
if (sel('r4')) await save('r6-wake-bothy', `P.site('corryvreckan','bothy',{wake:true,done:true,dx:14,dy:9,n:230})`);
if (sel('blank')) for (const n of [70, 360]) await save('r5-blank-' + n, `P.blank('cairngorm',{n:${n}})`);
if (sel('lies')) await save('r5-lies', `P.site('cuillin','stone',{rule:'lies',dx:14,dy:9})`);
if (sel('ear')) await save('r5-ear', `P.site('rannoch','lochan',{rule:'ear',dx:18,dy:12})`);
if (sel('perf')) for (const [i, o, n] of [[0, {}, 'I day'], [5, { tod: 0.88 }, 'VI night'], [5, { tod: 0.88, gateOpen: true }, 'VI night peak'], [4, { gateOpen: true }, 'V peak']]) console.log('draw()', n, JSON.stringify(await page.evaluate(`P.perf(${i},${JSON.stringify(o)})`)));
console.log('off-palette pixels:', await page.evaluate('P.bad()'));
await browser.close();
await srv.close();
