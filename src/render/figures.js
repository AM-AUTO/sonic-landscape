/**
 * What stands over each kind of place: eight shapes that share nothing, each doing slowly what the stone has to do there, and each
 * coming undone in its own way once woken. All of it is lines and flat plates in the air above the parts that are struck.
 *
 *   trig      a mast with an arm going round it            woken: three arms at three heights
 *   cairn     slabs stacked with air between them          woken: thrown up, and never come down
 *   lochan    nothing but rings, and one drop falling      woken: it rains upwards
 *   waterfall a curtain of falling dashes on two posts     woken: it runs backwards
 *   bothy     a black box with a slit of light             woken: the lid is off
 *   stone     a hoop over the stones, strung as it's hit   woken: a star, turning
 *   crag      a fan of blades                              woken: burst apart round a crack
 *   summit    hoops sinking down a needle                  woken: a screw into the sky
 *
 * P: { x, y, t, beat, done, k (0..1 of the way to waking), tall, seed, open (the stone is inside: outlines only) }
 * D: { line(a, b, tone), plate(points, tone) }  points are [x, y, cells up]; tone 'body' | 'edge' | 'faint' | 'live'
 */
const TAU = Math.PI * 2, h1 = (n) => { const v = Math.sin(n * 127.1 + 11.7) * 43758.5453; return v - Math.floor(v); };
const at = (P, a, r, z) => [P.x + Math.cos(a) * r, P.y + Math.sin(a) * r, z];
function hoop(P, D, r, z, tone, from = 0, share = 1, n = 20, tilt = 0) { let last = null; for (let i = 0; i <= n * share; i++) { const a = from + (i / n) * TAU, p = at(P, a, r, z + Math.sin(a) * tilt); if (last) D.line(last, p, tone); last = p; } }
/** a slow turn that moves on the beat, so that things standing about keep time */
const step = (P, beats) => { const b = P.beat / beats, f = Math.floor(b), u = Math.min(1, (b - f) * 3); return f + u * u * (3 - 2 * u); };

export const FIGURES = Object.freeze({
  trig(P, D) {
    const H = 17 * P.tall, a = step(P, 2) * TAU / 8; for (let i = 0; i < 3; i++) D.line(at(P, i * TAU / 3 + 0.4, 3.4, 0), [P.x, P.y, H * 0.55], 'edge'); D.plate([[P.x - 0.35, P.y, 0], [P.x + 0.35, P.y, 0], [P.x + 0.35, P.y, H], [P.x - 0.35, P.y, H]], 'body');
    for (let i = 0; i < (P.done ? 3 : 1); i++) { const b = a * (i & 1 ? -1 : 1) + i * 2.1, z = H * (1 - i * 0.24), tip = at(P, b, 8.5, z); D.line(at(P, b + Math.PI, 3, z), tip, P.done ? 'live' : 'edge'); D.line(tip, at(P, b, 8.5, 0), 'faint'); }
    for (let i = 0; i < 16; i++) { const b = i / 16 * TAU; D.line(at(P, b, 7.2, 0.1), at(P, b, 8.4, 0.1), i / 16 < P.k ? 'live' : 'faint'); }
  },
  cairn(P, D) {
    for (let i = 0; i < 6; i++) { const r = 4.6 - i * 0.62, lift = P.done ? 1.2 + i * 1.1 + Math.sin(P.t * 0.7 + i) * 0.5 : 0, z = (1.2 + i * 2.3 + lift * 1.6) * P.tall, a = h1(P.seed + i) * 1.5 + (P.done ? step(P, 4) * (i & 1 ? 0.5 : -0.5) : P.k * i * 0.2), dr = P.done ? 2.2 * h1(i + 5) : 0, c = { x: P.x + Math.cos(i * 2.4) * dr, y: P.y + Math.sin(i * 2.4) * dr }, q = [0, 1, 2, 3].map((j) => at(c, a + j * TAU / 4, r, z)), low = q.map((p) => [p[0], p[1], z - 1.1 * P.tall]);
      for (let j = 0; j < 4; j++) D.plate([low[j], low[(j + 1) % 4], q[(j + 1) % 4], q[j]], 'body', P.done && i % 2 ? 'live' : 'edge'); }
  },
  lochan(P, D) {
    const f = ((P.beat / 4) % 1 + 1) % 1, H = 24 * P.tall; for (let i = 0; i < 4; i++) { const u = (f + i) / 4; hoop(P, D, 1 + 13 * u, 0.15, P.done || u < P.k ? 'live' : u < 0.6 ? 'edge' : 'faint', i, 0.86, 26); }
    if (!P.done) { D.line([P.x, P.y, 0], [P.x, P.y, H], 'faint'); const z = H * (1 - f * f); D.line([P.x, P.y, z], [P.x, P.y, z + 2.6], 'live'); D.line([P.x - 0.3, P.y, z], [P.x - 0.3, P.y, z + 2], 'edge'); }
    else for (let i = 0; i < 26; i++) { const a = i * 2.4, r = 1.5 + 2.1 * Math.sqrt(i), z = ((P.t * (5 + 6 * h1(i)) + 40 * h1(i + 9)) % 30); D.line(at(P, a, r, z), at(P, a, r, z + 2.2), i % 4 ? 'edge' : 'live'); }
  },
  waterfall(P, D) {
    const H = 21 * P.tall, w = 5.5, n = 15, c = Math.cos(P.turn), s = Math.sin(P.turn), q = (u, z) => [P.x + c * u, P.y + s * u, z]; for (const e of [-1, 1]) D.plate([q(e * w, 0), q(e * (w + 0.8), 0), q(e * (w + 0.8), H + 2), q(e * w, H + 2)], 'body'); D.line(q(-w, H), q(w, H), P.done ? 'live' : 'edge');
    for (let i = 0; i < n; i++) { const u = -w + (i + 0.5) / n * 2 * w, sp = 9 + 9 * h1(i + P.seed), len = 1.5 + 4 * h1(i * 3); for (let j = 0; j < 3; j++) { const v = ((P.t * sp + j * H / 3 + h1(i) * H) % H + H) % H, z = P.done ? v : H - v; D.line(q(u, z), q(u, Math.min(H, z + len)), i / n < P.k || (P.done && i % 5 === 0) ? 'live' : j ? 'edge' : 'faint'); } }
  },
  bothy(P, D) {
    const w = 4.6, H = 8.5 * P.tall, up = P.done ? 3.4 + Math.sin(P.t * 0.6) * 0.7 : 0.5 * P.k, a = P.turn, q = (j, z, g = 1) => at(P, a + Math.PI / 4 + j * TAU / 4, w * 1.414 * g, z);
    for (let j = 0; j < 4; j++) D.plate([q(j, 0), q(j + 1, 0), q(j + 1, H), q(j, H)], 'body');
    D.plate([q(0, H + up), q(1, H + up), q(2, H + up), q(3, H + up)], 'body', P.done ? 'live' : 'edge');
    if (P.done) { hoop(P, D, 3, H + up * 0.5, 'live', P.t, 0.8, 8); for (let j = 0; j < 4; j++) D.line(q(j, H), q(j, H + up), 'faint'); }
    for (const o of [-0.12, 0, 0.12]) D.line(at(P, a + o, w + 0.15, 0.4), at(P, a + o, w + 0.15, H * (0.35 + 0.6 * P.k)), P.done || P.k ? 'live' : 'edge');
  },
  stone(P, D) {
    const z = 13 * P.tall, a = step(P, 4) * TAU / 20, r = 8, n = 10, v = (i) => at(P, a + i * TAU / n, r, z); if (!P.done) { hoop(P, D, r, z, 'edge', a, 1, 10); for (let i = 0; i < n; i++) if (i / n < P.k) D.line(v(i), v(i + 3), 'live'); }
    else { for (let i = 0; i < n; i++) { D.line(v(i), v(i + 3), i % 2 ? 'live' : 'edge'); D.line(at(P, -a * 2 + i * TAU / n, 4, z + 5), at(P, -a * 2 + (i + 3) * TAU / n, 4, z + 5), 'faint'); } }
  },
  crag(P, D) {
    const n = 7; for (let i = 0; i < n; i++) { const u = (i - (n - 1) / 2) / ((n - 1) / 2), out = P.done ? 2.6 : 0.4 * P.k, a = P.turn, c = Math.cos(a), s = Math.sin(a), base = u * (6 + out * 1.4), H = (22 - 9 * Math.abs(u) - 6 * h1(i + P.seed)) * P.tall, lean = u * (5 + out * 2.5), z0 = P.done ? h1(i) * 3 : 0, dep = (h1(i * 7) - 0.5) * 5;
      D.plate([[P.x + c * (base - 1) - s * dep, P.y + s * (base - 1) + c * dep, z0], [P.x + c * (base + 1.1) - s * dep, P.y + s * (base + 1.1) + c * dep, z0], [P.x + c * (base + lean) - s * dep, P.y + s * (base + lean) + c * dep, H + z0]], 'body', P.done && !(i % 3) ? 'live' : 'edge'); }
    if (P.done || P.k) { let last = [P.x, P.y, 0]; for (let i = 1; i < 9; i++) { const p = [P.x + (h1(i + Math.floor(P.beat)) - 0.5) * 5, P.y + (h1(i + 40) - 0.5) * 5, i * 2.6 * P.tall * (P.done ? 1 : P.k)]; D.line(last, p, 'live'); last = p; } }
  },
  summit(P, D) {
    const H = 34 * P.tall; D.line([P.x, P.y, 0], [P.x, P.y, H], P.done ? 'live' : 'edge'); D.line([P.x + 0.3, P.y, 0], [P.x + 0.3, P.y, H * 0.6], 'edge');
    if (P.done) { let last = null; for (let i = 0; i <= 64; i++) { const u = i / 64, p = at(P, u * TAU * 4 + P.t * 0.9, 0.8 + 6 * (1 - u) ** 1.5 + 2 * u, u * H); if (last) D.line(last, p, i % 4 ? 'edge' : 'live'); last = p; } }
    else for (let i = 0; i < 6; i++) { const u = 1 - ((P.beat / 8 + i / 6) % 1 + 1) % 1; hoop(P, D, 0.6 + 8 * (1 - u) ** 2, u * H, u < P.k ? 'live' : i % 2 ? 'edge' : 'faint', i, 1, 16); }
  },
});

/** how the ring that runs out from a woken place is shaped: a distance by which the ground lights */
export const FRONT = Object.freeze({
  trig: (d, x, y) => d + 26 * ((Math.atan2(y, x) / TAU + 1) % 1), cairn: (d, x, y) => d + 16 * h1((Math.floor(x / 5) * 57 + Math.floor(y / 5)) % 9973), lochan: (d) => d, waterfall: (d, x, y) => Math.abs(y) * 1.5 + Math.abs(x) * 0.35, bothy: (d, x, y) => Math.max(Math.abs(x), Math.abs(y)) * 1.15,
  stone: (d, x, y) => d * (1 + 0.28 * Math.cos(5 * Math.atan2(y, x))), crag: (d, x, y) => Math.abs(x * 0.8 + y * 0.6) + 14 * (((d / 9) | 0) & 1), summit: (d, x, y, dh) => Math.abs(dh) * 0.14 + d * 0.25,
});
