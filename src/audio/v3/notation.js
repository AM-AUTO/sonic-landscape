/**
 * The score's written language. Pure functions, no Web Audio (runs in Node).
 *
 *   note names     'A4' 'C#5' 'Bb3'  (C4 = 60)
 *   melody bar     16 tokens, one per 16th: a note starts it, '.' holds what is sounding, '~' is a written rest
 *   drum row       16 chars: X accent · x hit · o soft · - ghost · r triple retrig · R accelerating retrig · . nothing
 *   slice bar      16 tokens: '.' or a break-slice index 0..15 with suffixes: r reverse, *n retrig n times,
 *                  ^s pitch in semitones, v quiet            e.g.  "0 . . . 2 . . . 4 . 4*3 . 2r . 6^-5 ."
 */
const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midi(name) {
  if (typeof name === 'number') return name;
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) throw new Error('bad note ' + name);
  return (Number(m[3]) + 1) * 12 + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

export const pc = (n) => ((Math.round(n) % 12) + 12) % 12;

/** 'A2 E3 B3' → [45, 52, 59] */
export const chordNotes = (s) => s.trim().split(/\s+/).map(midi);

const toks = (bar) => {
  const t = bar.trim().split(/\s+/);
  if (t.length !== 16) throw new Error('bar needs 16 tokens, has ' + t.length + ': ' + bar);
  return t;
};

/** parse melody bars → [{step, midi, dur, flags}] with step counted from the first bar; holds carry over bar lines */
export function melody(bars) {
  const out = [];
  let cur = null;
  bars.forEach((bar, b) => {
    toks(bar).forEach((tk, i) => {
      const step = b * 16 + i;
      if (tk === '.') { if (cur) cur.dur++; return; }
      if (tk === '~') { cur = null; return; }
      const m = /^([A-G][#b]?-?\d)([!/]*)$/.exec(tk);
      if (!m) throw new Error('bad token ' + tk);
      cur = { step, midi: midi(m[1]), dur: 1, accent: m[2].includes('!'), slide: m[2].includes('/') };
      out.push(cur);
    });
  });
  return out;
}

/** melody of one bar → map step(0..15) → note */
export function barMap(bar) {
  const map = [];
  for (const n of melody([bar])) map[n.step] = n;
  return map;
}

const VEL = { X: 1, x: 0.78, o: 0.5, '-': 0.26, r: 0.7, R: 0.8 };

/** { kick:'x...', snare:'....X...' } → array(16) of [{name, vel, retrig}] */
export function hitBar(rows) {
  const out = Array.from({ length: 16 }, () => []);
  for (const [name, row] of Object.entries(rows)) {
    if (name === 'slices') continue;
    const s = row.replace(/[\s|]/g, '');
    if (s.length !== 16) throw new Error(`drum row ${name} has ${s.length} steps: ${row}`);
    for (let i = 0; i < 16; i++) {
      const c = s[i];
      if (c === '.') continue;
      if (!(c in VEL)) throw new Error('bad drum char ' + c);
      out[i].push({ name, vel: VEL[c], retrig: c === 'r' ? 3 : c === 'R' ? 5 : 0, curve: c === 'R' ? 0.7 : 1 });
    }
  }
  return out;
}

export function sliceBar(str) {
  return toks(str).map((tk) => {
    if (tk === '.') return null;
    const m = /^(\d+)((?:r|\*\d+|\^-?\d+|v)*)$/.exec(tk);
    if (!m) throw new Error('bad slice token ' + tk);
    const suf = m[2];
    const n = /\*(\d+)/.exec(suf), p = /\^(-?\d+)/.exec(suf);
    return {
      i: Number(m[1]), reverse: suf.includes('r'), retrig: n ? Number(n[1]) : 0,
      pitch: p ? Number(p[1]) : 0, vel: suf.includes('v') ? 0.45 : 0.85,
    };
  });
}

/** a drum pattern bar = hit rows and/or a slices line */
export function drumBar(def) {
  return { hits: hitBar(def), slices: def.slices ? sliceBar(def.slices) : null };
}

/** nearest midi of pitch class `p` to `near` */
export function nearestPc(p, near) {
  let best = near, bd = 99;
  for (let m = near - 6; m <= near + 6; m++) if (pc(m) === p && Math.abs(m - near) < bd) { bd = Math.abs(m - near); best = m; }
  return best;
}

/** fold a note into [lo, hi] by octaves */
export function fold(m, lo, hi) {
  while (m < lo) m += 12;
  while (m > hi) m -= 12;
  return m;
}

/** chord tones spread upward from `from`, n of them (for arps and set pieces) */
export function ladder(chordMidis, from, n) {
  const pcs = [...new Set(chordMidis.map(pc))];
  const out = [];
  for (let m = from; out.length < n && m < 108; m++) if (pcs.includes(pc(m))) out.push(m);
  return out;
}
