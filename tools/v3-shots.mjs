#!/usr/bin/env node
// The team's eyes: run the real index.html under the autopilot and capture the interesting moments.
//
//   node tools/v3-shots.mjs [--level id|N,..] [--max 150] [--parallel 2] [--out out/v3/shots]
//   node tools/v3-shots.mjs --live [--level id|N,..] [--seconds 20] [--muted]      (real time, audio on; --muted = baseline)
//
// Capture mode drives requestAnimationFrame itself (virtual 60 fps), so moments are exact and deterministic; images are 2x
// (1536x864). Per level: <out>/<id>/NN-<moment>.png, sheet.png, shots.json (frame-time stats, moments, errors).
// Frame times are main-thread cost of one game frame (sim + draw) in headless software rendering, not a device's fps.
// Live mode writes <out>/live.json: audio errors, console errors, long tasks, fps, audio clock vs wall clock.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './lib/serve.mjs';
import { launch } from './v3-lib/browser.mjs';
import { contactSheet } from './v3-lib/sheet.mjs';
import { IDS } from './v3-lib/album.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const val = (n, d = null) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const live = argv.includes('--live');
const levels = (val('--level') && val('--level') !== 'all' ? val('--level').split(',') : live && !val('--level') ? ['0'] : IDS).map((l) => (/^\d+$/.test(l) ? Number(l) : IDS.indexOf(l)));
if (levels.some((n) => n < 0 || n >= IDS.length)) { console.error('unknown level; use 0..7 or ' + IDS.join(',')); process.exit(2); }
const outDir = path.resolve(root, val('--out', 'out/v3/shots'));
fs.mkdirSync(outDir, { recursive: true });
const { url, close } = await startServer(root, 0, { routes: { '/favicon.ico': async (req, res) => { res.writeHead(204); } } });
const browser = await launch();
const failures = [];
const stat = (a) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), p = (q) => +s[Math.min(s.length - 1, Math.floor(q * s.length))].toFixed(2); return { n: s.length, p50: p(0.5), p95: p(0.95), p99: p(0.99), max: p(1), mean: +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(2) }; };

async function open(query, init) {
  const context = await browser.newContext({ viewport: { width: 768, height: 432 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack || e.message)));
  page.on('requestfailed', (r) => errors.push('requestfailed: ' + r.url()));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`); });
  await page.addInitScript(init);
  await page.goto(url + '/index.html?' + query);
  await page.waitForFunction('window.__contours && window.__contours.game.state', null, { timeout: 60000, polling: 200 }).catch(async () => { await context.close(); throw new Error('game did not start: ' + (errors.join(' | ') || 'no errors logged')); });
  return { context, page, errors };
}

// ------------------------------------------------------------------ capture
const PUMP = () => {
  const q = [];
  let now = 0;
  window.requestAnimationFrame = (fn) => { q.push(fn); return q.length; };
  window.__costs = [];
  window.__frame = () => {
    now += 1000 / 60;
    const fns = q.splice(0);
    const a = performance.now();
    for (const f of fns) f(now);
    window.__costs.push(performance.now() - a);
  };
};

function installWatch() {
  const g = window.__contours.game;
  window.__ev = [];
  const step = g.step.bind(g);
  g.step = (...a) => { const s = step(...a); for (const e of s.events) window.__ev.push(e); return s; };
  const W = window.__watch = { frame: 0, taken: {}, pending: [], best: 6, periodic: 0 };
  const LIMIT = { air: 2, speed: 2, wake: 3, partial: 1, 'gate-open': 1, complete: 1, record: 1, map: 1, start: 1, hud: 1, skim: 1, land: 1 };
  const last = {};
  const want = (name, delay, gap = 6) => {
    const base = name.split(':')[0];
    if ((W.taken[name] || 0) >= (LIMIT[base] ?? 1)) return;
    if (last[base] !== undefined && W.frame - last[base] < gap * 60) return;
    last[base] = W.frame;
    W.taken[name] = (W.taken[name] || 0) + 1;
    W.pending.push({ name, at: W.frame + delay });
  };
  /** run up to n frames; return early with the name of a moment to capture now */
  window.__run = (n) => {
    for (let i = 0; i < n; i++) {
      window.__frame(); W.frame++;
      const s = g.state, p = s.player;
      if (W.frame === 90) want('start', 0);
      if (p.airborne && (p.airTime || 0) > 0.25) want('air', 0);
      if (p.speed > W.best * 1.12) { W.best = p.speed; want('speed', 0, 10); }
      const G = { orbit: 'trig', strike: 'cairn', skim: 'lochan', fall: 'waterfall', bide: 'bothy', ring: 'stone', ricochet: 'crag', drop: 'summit' };
      const gname = (...v) => { const x = v.find((q) => typeof q === 'string' && q) || 'x'; return 'gesture:' + (G[x] || x); };
      if (s.gesture && s.gesture.progress > 0.25) want(gname(s.gesture.type, s.gesture.kind), 0, 0);
      for (const e of window.__ev.splice(0)) {
        if (e.type === 'poi') want(e.full ? 'wake' : 'partial', 20, 4);
        else if (e.type === 'gesture') want(gname(e.poi?.type, e.kind), 6, 0);
        else if (e.type === 'skim') want('skim', 2);
        else if (e.type === 'gate-open') want('gate-open', 45);
        
      }
      if (W.frame === 25 * 60) want('map', 0);
      const ui = window.__contours.ui;
      if (ui.screen === 'record' && ui.record) {
        W.sawRecord = true;
        if (ui.record.u > 0.15) want('record:early', 0, 0);
        if (ui.record.u > 0.75) want('record:late', 0, 0);
      }
      if (ui.screen === 'complete' && W.sawRecord) want('complete', 60);
      const due = W.pending.findIndex((x) => x.at <= W.frame);
      if (due >= 0) return { name: W.pending.splice(due, 1)[0].name, frame: W.frame, speed: +p.speed.toFixed(2), air: !!p.airborne };
    }
    return { name: null, frame: W.frame, done: !!g.state.levelComplete && !W.pending.length && (W.taken.complete || 0) > 0 };
  };
}

async function capture(n) {
  const id = IDS[n], dir = path.join(outDir, id);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const { context, page, errors } = await open(`level=${n}&autopilot=1&mute=1&fresh=1`, PUMP);
  await page.evaluate(installWatch);
  let maxFrames = Number(val('--max', 200)) * 60;
  const shots = [];
  let k = 0;
  const shoot = async (moment, info = {}) => {
    const file = `${String(++k).padStart(2, '0')}-${moment.replace(/[^a-z0-9-]+/gi, '-')}.png`;
    await page.screenshot({ path: path.join(dir, file) });
    shots.push({ file, moment, t: info.frame !== undefined ? +(info.frame / 60).toFixed(1) : null, speed: info.speed, air: info.air });
  };
  let frame = 0;
  let extended = false;
  const at = val('--at');
  const filler = (at ? at.split(',').map(Number) : [8, 15, 40, 60, 90, 120]).map((s) => s * 60);      // --at 9,10,11: stills at these seconds as well
  while (frame < maxFrames) {
    const next = filler.length ? filler[0] : maxFrames;
    const r = await page.evaluate((m) => window.__run(m), Math.max(1, Math.min(600, next - frame, maxFrames - frame)));
    frame = r.frame;
    // the record starts 2.2 s after the finish and runs up to 32 s: never cut it off
    if (!extended && await page.evaluate(() => window.__contours.game.state.levelComplete)) { extended = true; maxFrames = Math.max(maxFrames, frame + 45 * 60); }
    if (r.name === 'map') {
      await page.keyboard.press('m');
      await page.evaluate(() => { for (let i = 0; i < 40; i++) window.__frame(); });
      await shoot('map', r);
      await page.keyboard.press('m');
      await page.evaluate(() => window.__frame());
    } else if (r.name) await shoot(r.name, r);
    else {
      if (filler.length && frame >= filler[0]) { filler.shift(); if (at || shots.length < 8) await shoot('t' + Math.round(frame / 60) + 's', r); }
      if (r.done) break;
    }
  }
  if (!shots.some((s) => s.moment === 'map')) { await page.keyboard.press('m'); await page.evaluate(() => { for (let i = 0; i < 40; i++) window.__frame(); }); await shoot('map', { frame }); await page.keyboard.press('m'); await page.evaluate(() => window.__frame()); }
  while (shots.length < 10) { await page.evaluate(() => window.__run(120)); frame += 120; await shoot('extra', { frame }); }
  const info = await page.evaluate(() => ({ costs: window.__costs.slice(5), record: !!window.__watch.sawRecord, complete: window.__contours.game.state.levelComplete, gate: window.__contours.game.state.gateOpen, screen: window.__contours.ui.screen, taken: window.__watch.taken }));
  await context.close();
  const res = { id, simSeconds: +(frame / 60).toFixed(1), complete: info.complete, record: info.record, gateOpen: info.gate, frameMs: stat(info.costs), framesOver16ms: info.costs.filter((c) => c > 16.7).length, momentsSeen: info.taken, shots, errors: [...new Set(errors)] };
  fs.writeFileSync(path.join(dir, 'shots.json'), JSON.stringify(res, null, 1));
  await contactSheet(browser, shots.map((s) => ({ file: path.join(dir, s.file), label: `${s.moment}  ${s.t ?? ''}s` })), path.join(dir, 'sheet.png'), `${id}  (${res.simSeconds}s, ${res.complete ? 'complete' : res.gateOpen ? 'gate open' : 'gate shut'})`);
  console.log(`${id.padEnd(13)} ${String(shots.length).padStart(2)} shots  frame ms p50 ${res.frameMs.p50} p95 ${res.frameMs.p95} max ${res.frameMs.max}  ${res.complete ? 'complete' : res.gateOpen ? 'gate open' : 'gate shut'}  moments: ${Object.keys(info.taken).join(' ')}`);
  if (!res.record) console.log(`  ${id}: record screen NOT captured (${res.complete ? 'run too short' : 'level not finished within ' + Math.round(maxFrames / 60) + ' s of sim'})`);
  for (const e of res.errors) failures.push(`${id}: ${e.split('\n')[0]}`);
}

// ------------------------------------------------------------------ live
const OBSERVE = () => {
  window.__long = []; window.__gaps = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push({ t: Math.round(e.startTime), ms: Math.round(e.duration) }); }).observe({ entryTypes: ['longtask'] }); } catch (e) { window.__long = null; }
  let last = null;
  const tick = (now) => { if (last !== null) window.__gaps.push(now - last); last = now; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
};

async function runLive(n) {
  const secs = Number(val('--seconds', 20)), id = IDS[n];
  const muted = argv.includes('--muted');            // baseline: the same run without audio
  const { context, page, errors } = await open(`level=${n}&autopilot=1&fresh=1${muted ? '&mute=1' : ''}`, OBSERVE);
  await page.mouse.click(384, 216);                  // the user gesture that starts audio
  let audioUp = !muted;
  if (!muted) await page.waitForFunction('window.__contours.audio', null, { timeout: 30000, polling: 200 }).catch(() => { audioUp = false; errors.push('audio object never appeared'); });
  // the sheet unfolds first: measure play, not loading
  await page.waitForFunction("window.__contours.ui.screen === 'play'", null, { timeout: 45000, polling: 200 }).catch(() => errors.push('the level never reached the play screen'));
  const startup = await page.evaluate(() => ({ long: window.__long ? window.__long.slice() : null, gaps: window.__gaps.length }));
  await page.waitForTimeout(1500);
  const a = await page.evaluate(() => ({ wall: performance.now(), audio: window.__contours.audio?.ctx.currentTime ?? null, gaps: window.__gaps.length, long: window.__long?.length ?? 0, t: window.__contours.game.state.t }));
  await page.waitForTimeout(secs * 1000);
  const b = await page.evaluate(() => ({ wall: performance.now(), audio: window.__contours.audio?.ctx.currentTime ?? null, state: window.__contours.audio?.ctx.state ?? null, audioErrors: window.__contours.audio?.errors?.slice(0, 10) ?? [], logLen: window.__contours.audio?.log?.length ?? null, gaps: window.__gaps, long: window.__long, t: window.__contours.game.state.t }));
  await context.close();
  const wall = (b.wall - a.wall) / 1000, gaps = b.gaps.slice(a.gaps);
  const long = b.long ? b.long.slice(a.long) : null;
  const res = {
    id, muted, loadAvg: os.loadavg().map((v) => +v.toFixed(1)), cpus: os.cpus().length, seconds: +wall.toFixed(1), audioStarted: audioUp, audioState: b.state,
    audioClockRatio: b.audio !== null ? +((b.audio - a.audio) / wall).toFixed(3) : null,
    simClockRatio: +((b.t - a.t) / wall).toFixed(3),
    fps: +(gaps.length / wall).toFixed(1), frameIntervalMs: stat(gaps), droppedFramesPct: +(100 * gaps.filter((g) => g > 25).length / Math.max(1, gaps.length)).toFixed(1),
    longTasks: long && { count: long.length, totalMs: long.reduce((x, y) => x + y.ms, 0), maxMs: Math.max(0, ...long.map((l) => l.ms)) },
    startupLongTasks: startup.long && { count: startup.long.length, maxMs: Math.max(0, ...startup.long.map((l) => l.ms)) },
    audioLogEntries: b.logLen, audioErrors: b.audioErrors, errors: [...new Set(errors)],
  };
  if (levels.length === 1) console.log(JSON.stringify(res, null, 1));
  else console.log(`  ${id}: clock ${res.audioClockRatio}  fps ${res.fps}`);
  if (!muted && (!audioUp || res.audioState !== 'running')) failures.push(`${id}: audio not running`);
  if (res.audioClockRatio !== null && res.audioClockRatio < 0.97) failures.push(`${id}: audio clock ran at ${res.audioClockRatio}x wall clock (dropouts; load ${res.loadAvg[0]} on ${res.cpus} cpus)`);
  for (const e of [...res.audioErrors, ...res.errors]) failures.push(`${id}: ${String(e).split('\n')[0]}`);
  return res;
}

const t0 = Date.now();
if (live) {
  const out = [];
  for (const n of levels) { try { out.push(await runLive(n)); } catch (e) { failures.push(`${IDS[n]}: ${String(e.message || e).split('\n')[0]}`); } }   // one at a time: this measures performance
  fs.writeFileSync(path.join(outDir, 'live.json'), JSON.stringify(out, null, 1));
  console.log('\nlevel          clock    fps  dropped%  long tasks n/total/max ms  startup n/max ms  load  audio errors');
  for (const r of out) console.log(`${r.id.padEnd(13)} ${String(r.audioClockRatio ?? '-').padStart(6)} ${String(r.fps).padStart(6)} ${String(r.droppedFramesPct).padStart(9)}  ${r.longTasks ? `${r.longTasks.count}/${r.longTasks.totalMs}/${r.longTasks.maxMs}` : '-'}`.padEnd(68) + `${r.startupLongTasks ? `${r.startupLongTasks.count}/${r.startupLongTasks.maxMs}` : '-'}`.padEnd(18) + `${String(r.loadAvg[0]).padEnd(6)}${r.audioErrors.length + r.errors.length}`);
} else {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(Number(val('--parallel', 2)), levels.length) }, async () => {
    while (next < levels.length) { const n = levels[next++]; try { await capture(n); } catch (e) { failures.push(`${IDS[n]}: ${String(e.message || e).split('\n')[0]}`); } }
  }));
}
await browser.close(); await close();
console.log(`${((Date.now() - t0) / 1000).toFixed(0)} s -> ${path.relative(root, outDir)}`);
if (failures.length) console.log('FAILURES\n - ' + [...new Set(failures)].slice(0, 30).join('\n - '));
process.exit(failures.length ? 1 : 0);
