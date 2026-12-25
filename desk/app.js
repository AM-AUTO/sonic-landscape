import { TYPES, RACK, SCALES, defaults, signals } from './rack.js';
import { PATCHES, PLACES } from './patches.js';
const $ = (i) => document.getElementById(i), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), copy = (x) => JSON.parse(JSON.stringify(x));
const say = (t) => { $('state').textContent = t; }, el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const KN = Object.fromEntries(RACK.flatMap((m) => TYPES[m.type].knobs.map((k) => [`${m.id}.${k.id}`, k])));
let ride = null, saved = [], notes = [], sounds = [], places = { ...PLACES }, db = null;
let cur = { id: PATCHES[0].id, name: '', cables: copy(PATCHES[0].cables), knobs: { ...PATCHES[0].knobs } }, past = [], next = [];
let ctx = null, node = null, vol = null, on = false, sound = null;
const send = (m) => node && node.port.postMessage(m), val = (k) => cur.knobs[k] ?? KN[k].def, all = () => [...PATCHES, ...saved], find = (id) => all().find((p) => p.id === id);
const plain = (p) => ({ cables: copy(p.cables), knobs: { ...p.knobs } });

// ---- sound
async function start() {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'playback' }); vol = ctx.createGain(); vol.gain.value = $('vol').value ** 2; vol.connect(ctx.destination);
    await ctx.audioWorklet.addModule(new URL('rack.js', import.meta.url)); node = new AudioWorkletNode(ctx, 'rack', { numberOfInputs: 0, outputChannelCount: [2] }); node.connect(vol);
    node.port.onmessage = ({ data }) => { lights(data.p); if (data.fault) say('A module overloaded and was reset.'); }; send({ patch: plain(cur), now: true }); if (sound) send({ sample: sound });
  }
  await ctx.resume(); on = true; send({ on: true }); $('play').textContent = 'Stop';
}
function stop() { on = false; send({ on: false }); $('play').textContent = 'Play'; }
$('play').onclick = () => (on ? stop() : start().catch((e) => say('Sound could not start: ' + e.message)));
$('vol').oninput = () => { if (vol) vol.gain.setTargetAtTime($('vol').value ** 2, ctx.currentTime, 0.02); };

// ---- patch state, undo
const keep = () => { try { localStorage.setItem('desk-draft', JSON.stringify(cur)); } catch { /* private window */ } };
function mark() { past.push(copy(cur)); if (past.length > 80) past.shift(); next = []; bar(); }
function bar() { $('undo').disabled = !past.length; $('redo').disabled = !next.length; }
function show(p, sound_ = true) { cur = copy(p); cur.name ??= ''; $('pop').hidden = true; sel = -1; if (sound_) send({ patch: plain(cur) }); for (const k in KN) turn(k); wires(); list(); keep(); bar(); }
function load(id) { const p = find(id); if (!p) return; mark(); show({ id: p.id, name: p.mine ? p.name : '', ...plain(p) }); $('name').value = p.mine ? p.name : ''; }
$('undo').onclick = () => { if (past.length) { next.push(copy(cur)); show(past.pop()); } }; $('redo').onclick = () => { if (next.length) { past.push(copy(cur)); show(next.pop()); } };
$('clear').onclick = () => { mark(); show({ ...cur, cables: [] }); say('All cables out. Undo puts them back.'); };
$('nudge').onclick = () => { mark(); const live = reach(), n = copy(cur); for (const k in KN) { const [m] = k.split('.'), d = KN[k]; if (!live.has(m) || m === 'mix' || /scale|length/.test(k) || Math.random() > 0.5) continue; n.knobs[k] = unpos(d, clamp(pos(d, val(k)) + (Math.random() - 0.5) * 0.24, 0, 1)); } show(n); say('Nudged about half the knobs in use.'); };
function list() {
  $('list').replaceChildren(...all().map((p) => { const b = el('button', '', p.name); b.setAttribute('aria-pressed', String(p.id === cur.id)); b.onclick = () => load(p.id); return b; }));
  const p = find(cur.id); $('about').textContent = p ? p.about || 'Your patch.' : '';
}
const dirty = () => { const p = find(cur.id); return !p || JSON.stringify(p.cables) !== JSON.stringify(cur.cables) || Object.keys(KN).some((k) => (p.knobs[k] ?? KN[k].def) !== val(k)); };
const reach = () => { const s = new Set(['mix']), q = ['mix']; while (q.length) { const m = q.pop(); for (const [a, b] of cur.cables) if (b.split('.')[0] === m) { const x = a.split('.')[0]; if (!s.has(x)) { s.add(x); q.push(x); } } } return s; };

// ---- rack
const pos = (k, v) => (k.exp ? Math.log(v / k.min) / Math.log(k.max / k.min) : (v - k.min) / (k.max - k.min)), unpos = (k, p) => (k.exp ? k.min * (k.max / k.min) ** p : k.min + p * (k.max - k.min));
const STEP = /\.(length|count|base|scale|bits)$/, text = (id, v) => (id.endsWith('.scale') ? SCALES[Math.round(v)].name : STEP.test(id) ? String(Math.round(v)) : v >= 1000 ? (v / 1000).toFixed(1) + 'k' : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const colour = (o) => { const [m, j] = o.split('.'); return m === 'land' ? 'land' : /pitch/.test(j) ? 'pitch' : /gate|beat|x4|by |moved|end|square/.test(j) || m === 'burst' ? 'gate' : /cv|drift|step|sine|ramp/.test(j) || /^env/.test(m) ? 'mod' : 'audio'; };
const kEl = {}, jEl = {}, mEl = {}; let arm = null, sel = -1;
for (const m of RACK) {
  const T = TYPES[m.type], box = el('section', m.id === 'mix' ? 'm wide' : 'm'), ks = el('div', 'ks'); mEl[m.id] = box; box.append(el('h3', '', m.name));
  for (const k of T.knobs) {
    const id = `${m.id}.${k.id}`, d = el('div', 'k'), v = el('b'); d.append(el('i'), el('span', '', k.name), v); d.tabIndex = 0; d.setAttribute('role', 'slider'); d.setAttribute('aria-label', `${m.name}, ${k.name}`); d.setAttribute('aria-valuemin', k.min); d.setAttribute('aria-valuemax', k.max); kEl[id] = [d, v]; ks.append(d);
    let y0 = 0, p0 = 0, moved = false; const set = (p) => { let x = unpos(k, clamp(p, 0, 1)); if (STEP.test(id)) x = Math.round(x); cur.knobs[id] = x; turn(id); send({ knob: id, v: x }); keep(); };
    d.onpointerdown = (e) => { d.setPointerCapture(e.pointerId); y0 = e.clientY; p0 = pos(k, val(id)); moved = false; };
    d.onpointermove = (e) => { if (!d.hasPointerCapture(e.pointerId)) return; const dy = y0 - e.clientY; if (!moved && Math.abs(dy) < 2) return; if (!moved) { moved = true; mark(); } set(p0 + dy / (e.shiftKey ? 700 : 170)); };
    d.ondblclick = () => { mark(); cur.knobs[id] = k.def; turn(id); send({ knob: id, v: k.def }); keep(); };
    d.onkeydown = (e) => { const s = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (!s) return; e.preventDefault(); if (!e.repeat) mark(); set(pos(k, val(id)) + s * (STEP.test(id) ? 1 / (k.max - k.min) : 0.02)); };
  }
  const jacks = (names, side) => { const r = el('div', 'js'); for (const n of names) { const id = `${m.id}.${n}`, b = el('button', 'j ' + side); b.append(el('i'), el('span', '', n)); b.style.setProperty('--c', side === 'out' ? `var(--${colour(id)})` : 'var(--soft)'); b.setAttribute('aria-label', `${m.name}, ${n}, ${side === 'out' ? 'output' : 'input'}`); b.dataset.j = id; b.dataset.s = side; jEl[side + id] = b; grab(b); r.append(b); } return r; };
  box.append(ks); if (T.ins.length) box.append(jacks(T.ins, 'in')); if (T.outs.length) box.append(jacks(T.outs, 'out')); $('rack').append(box);
}
function turn(id) { const [d, v] = kEl[id], x = val(id); d.style.setProperty('--r', `${-135 + 270 * clamp(pos(KN[id], x), 0, 1)}deg`); v.textContent = text(id, x); d.setAttribute('aria-valuenow', x); d.setAttribute('aria-valuetext', text(id, x)); }
function lights(p) { for (const m of RACK) { const a = p[m.id]; TYPES[m.type].outs.forEach((o, i) => jEl[`out${m.id}.${o}`].style.setProperty('--v', a ? clamp(a[i], 0, 1).toFixed(2) : 0)); } }
function plug(a, b) { if (cur.cables.some((c) => c[0] === a && c[1] === b)) return say('That cable is already there.'); mark(); cur.cables.push([a, b, 1]); send({ cables: cur.cables }); wires(); keep(); say(`${label(a)} now goes to ${label(b)}.`); }
const label = (j) => { const [m, n] = j.split('.'); return `${RACK.find((r) => r.id === m).name} ${n}`; };
let ghost = null;
function setArm(j) { for (const k in jEl) jEl[k].classList.remove('arm', 'can'); arm = j; if (!j) return; jEl[j.s + j.id].classList.add('arm'); for (const k in jEl) if (jEl[k].dataset.s !== j.s) jEl[k].classList.add('can'); }
function grab(b) {
  const me = () => ({ id: b.dataset.j, s: b.dataset.s }), join = (x, y) => plug(x.s === 'out' ? x.id : y.id, x.s === 'out' ? y.id : x.id); let from = null, moved = false, x0 = 0, y0 = 0;
  b.onpointerdown = (e) => { from = me(); moved = false; x0 = e.clientX; y0 = e.clientY; b.setPointerCapture(e.pointerId); };
  b.onpointermove = (e) => { if (!from) return; if (!moved && Math.hypot(e.clientX - x0, e.clientY - y0) < 8) return; if (!moved) setArm(from); moved = true; const r = $('rackwrap').getBoundingClientRect(); ghost = [from, e.clientX - r.left, e.clientY - r.top]; wires(); };
  b.onpointerup = (e) => { if (from && moved) { const t = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.j'); ghost = null; if (t && t.dataset.s !== from.s) join(from, { id: t.dataset.j, s: t.dataset.s }); setArm(null); wires(); } from = null; };
  b.onpointercancel = () => { from = null; ghost = null; setArm(null); wires(); };
  b.onclick = () => { if (moved) { moved = false; return; } const m = me(); if (arm && arm.s !== m.s) { join(arm, m); setArm(null); } else if (arm && arm.id === m.id) setArm(null); else { setArm(m); say(`Now pick ${m.s === 'out' ? 'an input' : 'an output'} for ${label(m.id)}.`); } };
}
const NS = 'http://www.w3.org/2000/svg';
function wires() {
  const R = $('rackwrap').getBoundingClientRect(), at = (b) => { const r = b.firstChild.getBoundingClientRect(); return [r.left + r.width / 2 - R.left, r.top + r.height / 2 - R.top]; }, out = [];
  const draw = ([x, y], [u, v], c, i) => { const sag = 24 + Math.hypot(u - x, v - y) * 0.16, d = `M${x},${y} C${x},${y + sag} ${u},${v + sag} ${u},${v}`, p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); p.style.stroke = `var(--${c})`; if (i === sel) p.classList.add('sel'); out.push(p); if (i >= 0) { const h = document.createElementNS(NS, 'path'); h.setAttribute('d', d); h.classList.add('hit'); h.onclick = (e) => pick(i, e.clientX - R.left, e.clientY - R.top); out.push(h); } };
  cur.cables.forEach(([a, b], i) => { const A = jEl['out' + a], B = jEl['in' + b]; if (A && B) draw(at(A), at(B), colour(a), i); });
  if (ghost) draw(at(jEl[ghost[0].s + ghost[0].id]), [ghost[1], ghost[2]], 'land', -2);
  $('wires').replaceChildren(...out); const live = reach(); for (const m of RACK) mEl[m.id].classList.toggle('off', !live.has(m.id));
}
let amtMark = false;
function pick(i, x, y) { sel = i; amtMark = false; const c = cur.cables[i]; $('popname').textContent = `${label(c[0])} to ${label(c[1])}`; $('amt').value = c[2]; $('popv').textContent = (+c[2]).toFixed(2); const p = $('pop'); p.hidden = false; p.style.left = clamp(x - 118, 0, $('rackwrap').clientWidth - 236) + 'px'; p.style.top = y + 14 + 'px'; wires(); }
const shut = () => { $('pop').hidden = true; sel = -1; wires(); }; $('shut').onclick = shut;
$('amt').oninput = () => { if (sel < 0) return; if (!amtMark) { mark(); amtMark = true; } cur.cables[sel][2] = +$('amt').value; $('popv').textContent = (+$('amt').value).toFixed(2); send({ cables: cur.cables }); keep(); };
$('cut').onclick = () => { if (sel < 0) return; mark(); cur.cables.splice(sel, 1); send({ cables: cur.cables }); keep(); shut(); };
addEventListener('keydown', (e) => { const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName); if (e.key === 'Escape') { setArm(null); shut(); } if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !typing) { e.preventDefault(); $(e.shiftKey ? 'redo' : 'undo').click(); } });
const ro = new ResizeObserver(() => { wires(); if (ride) { base = null; } }); ro.observe($('rack'));
document.fonts?.ready.then(() => wires());

// ---- the glen
const cv = $('map'), g = cv.getContext('2d'); let base = null, T = 0, last = 0, evi = 0, hand = null, S = null, band = 0, wet = false, zone = '';
const css = (n) => getComputedStyle(cv).getPropertyValue(n), res = (n) => { const e = el('i'); e.style.color = `var(${n})`; cv.after(e); const c = getComputedStyle(e).color; e.remove(); return c; };
const hAt = (x, y) => { const n = ride.n, u = clamp(x / ride.cell - 0.5, 0, n - 1.001), v = clamp(y / ride.cell - 0.5, 0, n - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, H = ride.height; return (H[j * n + i] * (1 - a) + H[j * n + i + 1] * a) * (1 - b) + (H[j * n + n + i] * (1 - a) + H[j * n + n + i + 1] * a) * b; };
const cAt = (x, y) => +ride.cover[clamp(y / ride.cell | 0, 0, ride.n - 1) * ride.n + clamp(x / ride.cell | 0, 0, ride.n - 1)];
const view = () => { const w = cv.width, h = cv.height, k = w / 330; return { k, ox: -40 * k, oy: h / 2 - 190 * k, w, h }; };
let cam = { x: 200, y: 100, k: 1 };
function paint() {   // the sheet, drawn once: water, relief as contours, names
  const n = ride.n, Z = 8, c = el('canvas'); c.width = c.height = n * Z; const q = c.getContext('2d'); q.fillStyle = res('--panel'); q.fillRect(0, 0, c.width, c.height); q.fillStyle = res('--bg');
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (ride.cover[y * n + x] === '8' || ride.cover[y * n + x] === '7') q.fillRect(x * Z, y * Z, Z + 0.5, Z + 0.5);
  q.strokeStyle = res('--brown'); const H = ride.height, L = ride.interval * 2;
  for (let lv = L; lv < 800; lv += L) { q.lineWidth = lv % (L * 5) === 0 ? 1.8 : 0.7; q.beginPath(); for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) { const a = H[y * n + x], b = H[y * n + x + 1], d = H[(y + 1) * n + x], e = H[(y + 1) * n + x + 1], p = []; const X = (u, v, s, t) => { if ((u < lv) !== (v < lv)) p.push(s, t, (lv - u) / (v - u)); };
    if ((a < lv) !== (b < lv)) p.push([x + (lv - a) / (b - a), y]); if ((b < lv) !== (e < lv)) p.push([x + 1, y + (lv - b) / (e - b)]); if ((d < lv) !== (e < lv)) p.push([x + (lv - d) / (e - d), y + 1]); if ((a < lv) !== (d < lv)) p.push([x, y + (lv - a) / (d - a)]);
    for (let i = 0; i + 1 < p.length; i += 2) { q.moveTo((p[i][0] + 0.5) * Z, (p[i][1] + 0.5) * Z); q.lineTo((p[i + 1][0] + 0.5) * Z, (p[i + 1][1] + 0.5) * Z); } } q.stroke(); }
  return c;
}
function draw() {
  const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } base ??= paint();
  const k = Math.max(w / 150, 1), half = [w / 2 / k, h / 2 / k], M = ride.n * ride.cell; cam.x += (clamp(S[0] / 10, half[0], M - half[0]) - cam.x) * 0.06; cam.y += (clamp(S[1] / 10, half[1], M - half[1]) - cam.y) * 0.06; cam.k = k; const X = (x) => (x - cam.x) * k + w / 2, Y = (y) => (y - cam.y) * k + h / 2;
  g.drawImage(base, X(0), Y(0), M * k, M * k); const ink = C.ink, f = Math.round(14 * dpr); g.font = `600 ${f}px Overpass, sans-serif`; g.fillStyle = ink;
  for (const m of ride.marks) { g.beginPath(); g.arc(X(m.x), Y(m.y), 4 * dpr, 0, 7); g.fill(); const t = m.name; g.fillText(t, clamp(X(m.x) + 8 * dpr, X(m.x) - 200 * dpr, w - g.measureText(t).width - 6), Y(m.y) + 5 * dpr); }
  g.strokeStyle = C.land; g.lineWidth = 2.5 * dpr; g.beginPath(); for (let i = 0; i < trail.length; i++) g[i ? 'lineTo' : 'moveTo'](X(trail[i][0]), Y(trail[i][1])); g.stroke();
  if (hand) { g.setLineDash([6 * dpr, 6 * dpr]); g.beginPath(); g.moveTo(X(S[0] / 10), Y(S[1] / 10)); g.lineTo(X(hand.tx), Y(hand.ty)); g.stroke(); g.setLineDash([]); }
  g.fillStyle = C.land; g.beginPath(); g.arc(X(S[0] / 10), Y(S[1] / 10), (S[6] ? 11 : 8) * dpr, 0, 7); g.fill(); g.strokeStyle = C.panel; g.lineWidth = 2 * dpr; g.stroke();
}
let C = {}, trail = []; const theme = () => { C = { ink: res('--ink'), land: res('--land'), panel: res('--panel') }; base = null; };
new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
const spanOf = () => { const v = $('where').value, L = ride.frames.length / ride.hz; if (v === 'all') return [0, L]; const i = ride.cuts.findIndex((c) => c[1] === v); return [ride.cuts[i][0], ride.cuts[i + 1]?.[0] ?? L]; };
const seek = (t) => { T = t; trail = []; evi = ride.events.findIndex((e) => e[0] >= t); if (evi < 0) evi = ride.events.length; };
function roll(dt) {   // by hand: the same land, a simpler stone
  const h = hand, e = 1.5, gx = (hAt(h.x + e, h.y) - hAt(h.x - e, h.y)) / 120, gy = (hAt(h.x, h.y + e) - hAt(h.x, h.y - e)) / 120, dx = h.tx - h.x, dy = h.ty - h.y, D = Math.hypot(dx, dy) + 1e-6, pull = h.down ? Math.min(26, D * 2.2) : 0;
  h.vx += (dx / D * pull - gx * 30 - h.vx * 0.7) * dt; h.vy += (dy / D * pull - gy * 30 - h.vy * 0.7) * dt; const v = Math.hypot(h.vx, h.vy); if (v > 24) { h.vx *= 24 / v; h.vy *= 24 / v; }
  const nx = clamp(h.x + h.vx * dt, 3, 380), ny = clamp(h.y + h.vy * dt, 3, 380), c = cAt(nx, ny), isWet = c === 8;
  if ((c === 4 || (isWet && !wet)) && v > 3) { send({ gate: 'knock', v: clamp(v / 16, 0.3, 1) }); if (c === 4) { h.vx *= -0.5; h.vy *= -0.5; } } wet = isWet; if (c !== 4) { h.x = nx; h.y = ny; } else { h.x = clamp(h.x + h.vx * dt * 2, 3, 380); h.y = clamp(h.y + h.vy * dt * 2, 3, 380); }
  const z = hAt(h.x, h.y), b = Math.floor(z / ride.interval); if (b !== band) { if (on) send({ gate: 'contour', v: b % 5 ? 0.6 : 1 }); band = b; }
  S = [h.x * 10, h.y * 10, z, Math.atan(Math.hypot(gx, gy)) * 57.3, Math.min(24, v) * 10, c, 0];
}
let shownPlace = '';
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000 || 0); last = now;
  if (ride) {
    if (hand) roll(dt); else {
      const [a, b] = spanOf(); if (T < a || T >= b) seek(a); const was = T; if (on) T += dt; if (T >= b) seek(a);
      const u = T * ride.hz, i = Math.min(ride.frames.length - 1, u | 0), f = ride.frames[i], n = ride.frames[Math.min(i + 1, ride.frames.length - 1)], far = Math.hypot(n[0] - f[0], n[1] - f[1]) > 60; S = far ? f : f.map((v, q) => (q < 5 ? v + (n[q] - v) * (u - i) : v)); if (T < was) trail = [];
      while (evi < ride.events.length && ride.events[evi][0] <= T) { const e = ride.events[evi++]; if (on) send({ gate: e[1], v: e[2] }); }
      if ($('where').value === 'all') { const p = ride.cuts.filter((c) => c[0] <= T).at(-1)[1]; if (p !== shownPlace) { shownPlace = p; trail = []; const q = find(places[p]); if (q && on) { if (dirty()) mark(); show({ id: q.id, name: q.mine ? q.name : '', ...plain(q) }); say(`${ride.places.find((z) => z.id === p).name}: ${q.name}`); } } } else shownPlace = '';
    }
    const l = trail.at(-1); if (!l || Math.hypot(l[0] - S[0] / 10, l[1] - S[1] / 10) > 0.5) { if (l && Math.hypot(l[0] - S[0] / 10, l[1] - S[1] / 10) > 12) trail = []; trail.push([S[0] / 10, S[1] / 10]); if (trail.length > 260) trail.shift(); }
    if (on) send({ land: signals(S, ride.whirl) }); draw();
  }
  requestAnimationFrame(frame);
}
const point = (e) => { const r = cv.getBoundingClientRect(), d = cv.width / r.width; return [((e.clientX - r.left) * d - cv.width / 2) / cam.k + cam.x, ((e.clientY - r.top) * d - cv.height / 2) / cam.k + cam.y]; };
let letGo = 0;
cv.onpointerdown = (e) => { if (!ride) return; clearTimeout(letGo); cv.setPointerCapture(e.pointerId); const [tx, ty] = point(e); if (!hand) hand = { x: S[0] / 10, y: S[1] / 10, vx: 0, vy: 0 }; Object.assign(hand, { tx, ty, down: true }); band = Math.floor(hAt(hand.x, hand.y) / ride.interval); if (!on) start().catch((x) => say('Sound could not start: ' + x.message)); };
cv.onpointermove = (e) => { if (hand?.down) [hand.tx, hand.ty] = point(e); };
cv.onpointerup = cv.onpointercancel = () => { if (hand) { hand.down = false; letGo = setTimeout(() => { hand = null; trail = []; }, 5000); } };

// ---- what is kept
const stamp = () => new Date().toISOString(), uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
async function put(path, data, ok) { if (!db) { say('Not saved: this view can’t reach the desk’s store. Open the page signed in to claude.ai.'); return false; } try { await db.doc(path).set(data); if (ok) say(ok); return true; } catch (e) { say(`Not saved (${e?.code || 'error'}). Try again.`); return false; } }
$('save').onclick = async () => { const name = $('name').value.trim(); if (!name) { $('name').focus(); return say('Give the patch a name first.'); } const same = saved.find((p) => p.name === name), id = same ? same.id : 'my-' + uid(); $('save').disabled = true; const ok = await put('patches/' + id, { name, cables: JSON.stringify(cur.cables), knobs: JSON.stringify(cur.knobs), from: cur.id, at: stamp() }, same ? `Saved over “${name}”.` : `Saved “${name}”.`); $('save').disabled = false; if (ok) { cur.id = id; cur.name = name; list(); } };
function placeRows() { if (!ride) return; $('places').replaceChildren(...ride.places.map((z) => { const l = el('label'), s = el('select'); l.style.cssText = 'display:grid;gap:4px;font-weight:600'; s.id = 'place-' + z.id; s.append(...all().map((p) => new Option(p.name, p.id))); s.value = find(places[z.id]) ? places[z.id] : PLACES[z.id]; s.style.width = '100%'; s.onchange = () => { places = { ...places, [z.id]: s.value }; shownPlace = ''; put('glen/places', places, 'Saved where that patch plays.'); }; l.append(cap(z.name), s); return l; })); }
const cap = (s) => s[0].toUpperCase() + s.slice(1);
$('addnote').onclick = async () => { const text = $('note').value.trim(); if (!text || !ride) return; const z = $('where').value, i = ride.cuts.findIndex((c, q) => T >= c[0] && T < (ride.cuts[q + 1]?.[0] ?? 1e9)); if (await put('notes/' + uid(), { text, patch: cur.id, patchName: find(cur.id)?.name || '', state: JSON.stringify({ cables: cur.cables, knobs: cur.knobs }), place: hand ? 'by hand' : ride.cuts[i][1], moment: +(T - ride.cuts[i][0]).toFixed(1), view: z, at: stamp() }, 'Note kept.')) $('note').value = ''; };
function row(text, sub, acts) { const li = el('li'), d = el('div'); d.append(el('div', '', text), el('div', 'soft', sub)); const r = el('div', 'row'); for (const [t, f] of acts) { const b = el('button', '', t); b.onclick = f; r.append(b); } li.append(d, r); return li; }
const drop = async (p, m) => { try { await db.doc(p).delete(); say(m); } catch { say('Could not remove it. Try again.'); } };
function noteRows() { $('notes').replaceChildren(...[...notes].sort((a, b) => (a.at < b.at ? 1 : -1)).map((n) => row(n.text, `${n.patchName || 'Unsaved patch'}, ${ride?.places.find((z) => z.id === n.place)?.name || n.place}, ${n.moment}s in`, [['Remove', () => drop('notes/' + n.id, 'Note removed.')]]))); }
function use(f32, rate, name) { const r = ctx ? ctx.sampleRate : 48000, n = Math.floor(f32.length * r / rate), y = new Float32Array(n); for (let i = 0; i < n; i++) { const p = i * rate / r, j = p | 0; y[i] = f32[j] + ((f32[j + 1] ?? 0) - f32[j]) * (p - j); } sound = y; send({ sample: y }); $('nosound').disabled = false; const live = reach().has('grain'); say(`“${name}” is in Grains.` + (live ? '' : ' Run Grains left and right to the mixer to hear it.')); }
$('nosound').onclick = () => { sound = null; send({ sample: null }); $('nosound').disabled = true; say('Grains is back to listening to the patch only.'); };
$('file').onchange = async () => {
  const f = $('file').files[0]; if (!f) return; $('file').value = ''; try {
    say('Reading the file…'); const raw = await f.arrayBuffer(), o = new OfflineAudioContext(1, 1, 24000), b = await o.decodeAudioData(raw), n = Math.min(b.length, 20 * 24000), m = new Float32Array(n); for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) m[i] += d[i] / b.numberOfChannels; } let pk = 1e-6; for (const v of m) pk = Math.max(pk, Math.abs(v)); for (let i = 0; i < n; i++) m[i] *= 0.9 / pk; use(m, 24000, f.name);
    if (!db) return; const i16 = Int16Array.from(m, (v) => Math.round(v * 32767)), u = new Uint8Array(i16.buffer), id = uid(), P = 150000, parts = Math.ceil(u.length / P); for (let p = 0; p < parts; p++) { let s = ''; const q = u.subarray(p * P, p * P + P); for (let i = 0; i < q.length; i += 8192) s += String.fromCharCode(...q.subarray(i, i + 8192)); if (!(await put(`soundparts/${id}-${p}`, { d: btoa(s) }))) return; } await put('sounds/' + id, { name: f.name.slice(0, 80), rate: 24000, parts, sec: +(n / 24000).toFixed(1), at: stamp() }, `“${f.name}” is in Grains and kept with the desk.`);
  } catch { say('That file could not be read as audio. Try WAV or MP3.'); }
};
async function recall(s) { try { say('Fetching the sound…'); const u = []; for (let p = 0; p < s.parts; p++) { const d = (await db.doc(`soundparts/${s.id}-${p}`).get()).data(), b = atob(d.d); for (let i = 0; i < b.length; i++) u.push(b.charCodeAt(i)); } use(Float32Array.from(new Int16Array(Uint8Array.from(u).buffer), (v) => v / 32768), s.rate, s.name); } catch { say('Could not fetch that sound. Try again.'); } }
const soundRows = () => $('sounds').replaceChildren(...sounds.map((s) => row(s.name, `${s.sec} seconds`, [['Use in Grains', () => recall(s)], ['Remove', async () => { for (let p = 0; p < s.parts; p++) await db.doc(`soundparts/${s.id}-${p}`).delete().catch(() => {}); drop('sounds/' + s.id, 'Sound removed.'); }]])));
async function store() {
  db = window.claude?.use ? await window.claude.use('db') : null; if (!db) { say('You can play and patch here, but saving needs the page open on claude.ai.'); return; }
  const lost = () => say('Lost touch with the saved patches. Reload to try again.');
  db.collection('patches').onSnapshot((q) => { saved = q.docs.map((d) => { const v = d.data(); try { return { id: d.id, name: String(v.name), cables: JSON.parse(v.cables), knobs: JSON.parse(v.knobs), mine: true, at: v.at }; } catch { return null; } }).filter(Boolean).sort((a, b) => (a.at < b.at ? -1 : 1)); list(); placeRows(); }, lost);
  db.collection('notes').onSnapshot((q) => { notes = q.docs.map((d) => ({ id: d.id, ...d.data() })); noteRows(); }, lost); db.collection('sounds').onSnapshot((q) => { sounds = q.docs.map((d) => ({ id: d.id, ...d.data() })); soundRows(); }, lost);
  db.doc('glen/places').onSnapshot((d) => { if (d.exists) { places = { ...PLACES, ...d.data() }; placeRows(); } }, lost);
}

// ---- begin
try { const d = JSON.parse(localStorage.getItem('desk-draft')); if (d?.cables && d?.knobs) { cur = d; } } catch { /* no draft */ }
window.claude?.hot?.snapshot?.(() => ({ note: $('note').value, name: $('name').value })); window.claude?.hot?.ready?.((d) => { if (d?.note) $('note').value = d.note; if (d?.name) $('name').value = d.name; });
theme(); show(cur, false); store();
fetch(new URL('ride.json', import.meta.url)).then((r) => r.json()).then((r) => { ride = r; $('where').append(...r.places.map((z) => new Option(cap(z.name), z.id)), new Option('The whole glen', 'all')); $('where').onchange = () => { shownPlace = ''; hand = null; seek(spanOf()[0]); }; seek(0); S = r.frames[0]; cam.x = S[0] / 10; cam.y = S[1] / 10; placeRows(); noteRows(); requestAnimationFrame(frame); }).catch(() => say('The map did not load. Reload to try again.'));
