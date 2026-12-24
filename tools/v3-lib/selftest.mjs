// Known-answer tests for the analysis. node tools/v3-lib/selftest.mjs  (exit 1 on any miss; cross-checks loudness with ffmpeg if present)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { analyseTrack, compareRuns } from './analysis.mjs';
import { encodeWav } from '../lib/wav.mjs';

const SR = 44100;
let fails = 0;
const check = (name, ok, got) => { if (!ok) fails++; console.log((ok ? 'ok   ' : 'FAIL ') + name.padEnd(58) + JSON.stringify(got)); };
const buf = (sec) => [new Float32Array(Math.round(sec * SR)), new Float32Array(Math.round(sec * SR))];
let seed = 1; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const tone = (b, t0, dur, f, amp, pan = 0, env = () => 1) => { for (let i = Math.round(t0 * SR); i < Math.min(b[0].length, (t0 + dur) * SR); i++) { const t = i / SR - t0; const v = amp * env(t) * Math.sin(2 * Math.PI * f * t); b[0][i] += v * (1 - pan); b[1][i] += v * (1 + pan); } };
const drum = (b, t, amp) => { for (let k = 0; k < 0.12 * SR; k++) { const i = Math.round(t * SR) + k; if (i >= b[0].length) break; const v = amp * Math.exp(-k / (0.02 * SR)) * (rnd() * 2 - 1) * Math.min(1, k / 20); b[0][i] += v; b[1][i] += v; } };
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
const fade = (d) => (t) => Math.min(1, t / 0.01, (d - t) / 0.02);

// 1. loudness: EBU reference — stereo 1 kHz sine at -23 dBFS peak reads -23 LUFS
{ const b = buf(12); tone(b, 0, 12, 1000, Math.pow(10, -23 / 20));
  const a = analyseTrack(...b, SR, {});
  check('1 kHz -23 dBFS stereo sine = -23.0 LUFS', Math.abs(a.level.lufs + 23) < 0.15, a.level.lufs);
  check('crest of a sine = 3.0 dB', Math.abs(a.level.crestDb - 3.01) < 0.1, a.level.crestDb);
  check('true peak = -23 dBTP', Math.abs(a.level.truePeakDb + 23) < 0.2, a.level.truePeakDb);
  check('no clicks / gaps in a steady sine', a.clicks.count === 0 && a.silence.gaps.length === 0, [a.clicks.count, a.silence.gaps.length]);
  check('low-band correlation (mono) = 1', a.stereo.below150 > 0.99, a.stereo);
}
// 2. inter-sample peak: fs/4 sine at 45 deg has samples 3 dB under its true peak
{ const b = buf(3); for (let i = 0; i < b[0].length; i++) b[0][i] = b[1][i] = 0.7 * Math.sin(Math.PI / 2 * i + Math.PI / 4);
  const a = analyseTrack(...b, SR, {});
  check('fs/4 45deg: true peak 3 dB above sample peak', Math.abs(a.level.truePeakDb - a.level.peakDb - 3.01) < 0.25, [a.level.peakDb, a.level.truePeakDb]);
}
// 3. tempo, grid, key, A prevalence, structure
function song(bpm, keyRoot, bars, sections = false) {
  const beat = 60 / bpm, b = buf(bars * 4 * beat);
  const prog = [[0, 4, 7], [5, 9, 12], [7, 11, 14], [0, 4, 7]];
  for (let bar = 0; bar < bars; bar++) {
    const B = sections && Math.floor(bar / 8) % 2 === 1;
    const ch = B ? [[9, 12, 16], [2, 5, 9]][bar % 2] : prog[bar % 4];
    for (const n of ch) tone(b, bar * 4 * beat, 4 * beat, midi(48 + keyRoot + n), 0.07, 0, fade(4 * beat));
    tone(b, bar * 4 * beat, 4 * beat, midi(36 + keyRoot + ch[0]), 0.1, 0, fade(4 * beat));
    for (let s = 0; s < 8; s++) { drum(b, bar * 4 * beat + s * beat / 2, s % 2 ? 0.08 : s % 4 === 0 ? 0.35 : 0.2); if (B) drum(b, bar * 4 * beat + s * beat / 2 + beat / 4, 0.1); }
  }
  return b;
}
for (const [bpm, root, name] of [[120, 0, 'C major'], [90, 9, 'A major'], [160, 7, 'G major'], [60, 2, 'D major']]) {
  const b = song(bpm, root, Math.round(bpm / 4));
  const a = analyseTrack(...b, SR, { bpm });
  const t = a.rhythm.tempo;
  check(`tempo ${bpm}: stated supported, estimate a metrical level`, t.statedSupport > 0.6 && [0.5, 1, 2].some((m) => Math.abs(t.estimate - bpm * m) < 1.6), [t.estimate, t.statedSupport]);
  check(`tempo ${bpm}: 8th grid coherence high`, t.gridCoherence8 > 0.85, t.gridCoherence8);
  const w = analyseTrack(...b, SR, { bpm: bpm * 1.13 }).rhythm.tempo;
  check(`tempo ${bpm}: wrong stated bpm rejected`, w.statedSupport < 0.5 && (w.gridCoherence8 ?? 0) < 0.5, [w.statedSupport, w.gridCoherence8]);
  check(`key ${name}`, a.tonal.key.key === name, a.tonal.key);
  check(`onset rate ~ ${(bpm / 30).toFixed(1)}/s (8ths)`, Math.abs(a.rhythm.onsetsPerSec - bpm / 30) < 0.4, a.rhythm.onsetsPerSec);
}
// 4. sections: AAAA BBBB at 8-bar blocks
{ const a = analyseTrack(...song(120, 0, 32, true), SR, { bpm: 120 });
  const at = a.structure.boundaries.map((x) => x.bar);
  check('novelty finds boundaries at bars 8, 16, 24', [8, 16, 24].every((k) => at.some((x) => Math.abs(x - k) <= 1)) && at.length <= 4, at);
  check('repetition high on a looped song', a.structure.repetition > 0.6, [a.structure.repetition, a.structure.adjacentSim]);
}
// 5. A prevalence / not fooled by noise
{ const b = buf(16); for (let i = 0; i < b[0].length; i++) { b[0][i] = (rnd() - 0.5) * 0.3; b[1][i] = (rnd() - 0.5) * 0.3; }
  const n = analyseTrack(...b, SR, { bpm: 60 });
  check('white noise: flatness > 0.4, weak key', n.timbre.flatness > 0.4 && n.tonal.key.r < 0.7, [n.timbre.flatness, n.tonal.key.r]);
  check('white noise: low tempo periodicity', n.rhythm.tempo.statedAcf < 0.15, n.rhythm.tempo);
  check('white noise: no clicks', n.clicks.count === 0, n.clicks.count);
  check('uncorrelated noise: low-band correlation ~0', Math.abs(n.stereo.below150) < 0.3, n.stereo.below150);
  tone(b, 0, 16, 220, 0.05);
  const m = analyseTrack(...b, SR, {});
  check('A buried in noise still ranks first', m.tonal.A.rank === 1, m.tonal.A);
}
// 6. gaps, clicks, anti-phase bass
{ const b = buf(10); tone(b, 0, 3, 220, 0.3, 0, fade(3)); tone(b, 4.5, 5.5, 220, 0.3, 0, fade(5.5));
  b[0][Math.round(6.5 * SR)] += 0.6; b[0][Math.round(7.25 * SR)] -= 0.4;
  const a = analyseTrack(...b, SR, {});
  check('finds the 1.5 s gap at 3 s', a.silence.gaps.length === 1 && Math.abs(a.silence.gaps[0].t - 3) < 0.05 && Math.abs(a.silence.gaps[0].dur - 1.5) < 0.06, a.silence.gaps);
  check('finds exactly the 2 planted clicks', a.clicks.count === 2, a.clicks);
  const q = buf(5); for (let i = 0; i < q[0].length; i++) { const v = Math.sign(Math.sin(2 * Math.PI * 55 * i / SR)) * 0.4; q[0][i] = v; q[1][i] = -v; }
  const s = analyseTrack(...q, SR, {});
  check('55 Hz square wave is not counted as clicks', s.clicks.count <= 1, s.clicks.count);
  check('anti-phase bass: low correlation = -1', s.stereo.below150 < -0.95, s.stereo.below150);
  check('anti-phase bass still has spectral energy (no mono cancel)', s.timbre.bandsPct.sub + s.timbre.bandsPct.bass > 40, s.timbre.bandsPct);
}
// 7. event response and speed coupling
{ const b = buf(40); tone(b, 0, 40, 110, 0.03);
  const events = [8, 17, 29].map((t) => ({ t, type: 'poi', full: true }));
  for (const e of events) { for (let k = 0; k < 6; k++) drum(b, e.t + 0.1 + k * 0.12, 0.5); tone(b, e.t + 0.1, 3, 1760, 0.15, 0, fade(3)); }
  const updates = []; for (let t = 0; t < 40; t += 0.05) { const speed = 2 + 6 * (Math.floor(t / 5) % 2); updates.push({ t, speed }); }
  for (let s = 0; s < 40; s++) { const n = Math.floor(s / 5) % 2 ? 6 : 1; for (let k = 0; k < n; k++) drum(b, s + 0.5 / n + k / n, 0.12); }
  const a = analyseTrack(...b, SR, { events, updates });
  const p = a.eventResponse.poiFull;
  check('event response: onset latency ~0.1 s', Math.abs(p.latency[0] - 0.1) < 0.04, p.latency);
  check('event response: level and centroid rise beyond chance', p.level1s[1] > 90 && p.centroid1s[1] > 80 && p.accent[1] > 80, p);
  check('speed -> onset density correlation high', a.speedCoupling.onsetDensity.r > 0.85, a.speedCoupling.onsetDensity);
}
// 8. two runs
{ const x = analyseTrack(...song(120, 0, 24, true), SR, { bpm: 120 }), y = analyseTrack(...song(120, 3, 24, false), SR, { bpm: 120 });
  check('identical runs: sameBarVsUnrelated = 0', compareRuns(x, x).sameBarVsUnrelated === 0, compareRuns(x, x));
  check('different runs: clearly > 0', compareRuns(x, y).sameBarVsUnrelated > 0.5, compareRuns(x, y));
}
// 9. ffmpeg cross-check on dynamic material
try {
  const b = song(90, 9, 20); for (let i = 0; i < b[0].length; i++) { const g = i < b[0].length / 2 ? 0.25 : 1; b[0][i] *= g; b[1][i] *= g * 0.7; }
  const a = analyseTrack(...b, SR, {});
  const f = path.join(os.tmpdir(), 'v3-selftest.wav'); fs.writeFileSync(f, encodeWav(b, SR, { bits: 32 }));
  const out = execFileSync('sh', ['-c', `ffmpeg -nostats -i "${f}" -af ebur128=peak=true -f null - 2>&1`]).toString();
  fs.unlinkSync(f);
  const sum = out.slice(out.lastIndexOf('Summary'));
  const I = +/I:\s*(-?[\d.]+)/.exec(sum)[1], LRA = +/LRA:\s*([\d.]+)/.exec(sum)[1], TP = +/Peak:\s*(-?[\d.]+)/.exec(sum)[1];
  check('ffmpeg ebur128 integrated within 0.2 LU', Math.abs(I - a.level.lufs) <= 0.2, [I, a.level.lufs]);
  check('ffmpeg ebur128 LRA within 1.0 LU', Math.abs(LRA - a.level.lra) <= 1.0, [LRA, a.level.lra]);
  check('ffmpeg true peak within 0.4 dB', Math.abs(TP - a.level.truePeakDb) <= 0.4, [TP, a.level.truePeakDb]);
} catch (e) { console.log('ffmpeg cross-check skipped:', e.message); }
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
process.exit(fails ? 1 : 0);
