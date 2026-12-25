// Side/mid and mono fold-down by band. S/M dB = side energy over mid energy. fold dB = level of the mono sum (L+R)/2 relative
// to the mean power of L and R: 0 for a centred source, -3 for uncorrelated channels, below -3 means cancellation.
import { fft } from './dsp.mjs';

export const WBANDS = [['<120', 20, 120], ['120-500', 120, 500], ['500-2k', 500, 2000], ['2-5k', 2000, 5000], ['5-10k', 5000, 10000], ['10-16k', 10000, 16000], ['>2k', 2000, 16000]];

export function widthReport(L, R, sr) {
  const N = 8192, m = new Float64Array(WBANDS.length), s = new Float64Array(WBANDS.length);
  const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  for (let o = 0; o + N <= L.length; o += N / 2) {
    const mr = new Float64Array(N), mi = new Float64Array(N), sre = new Float64Array(N), si = new Float64Array(N);
    for (let i = 0; i < N; i++) { mr[i] = (L[o + i] + R[o + i]) * 0.5 * win[i]; sre[i] = (L[o + i] - R[o + i]) * 0.5 * win[i]; }
    fft(mr, mi); fft(sre, si);
    WBANDS.forEach(([, lo, hi], b) => { for (let k = Math.ceil((lo * N) / sr); k < (hi * N) / sr && k < N / 2; k++) { m[b] += mr[k] * mr[k] + mi[k] * mi[k]; s[b] += sre[k] * sre[k] + si[k] * si[k]; } });
  }
  return WBANDS.map(([name], b) => ({ name, sm: 10 * Math.log10((s[b] + 1e-20) / (m[b] + 1e-20)), fold: 10 * Math.log10((m[b] + 1e-20) / (m[b] + s[b] + 1e-20)), power: 10 * Math.log10(m[b] + s[b] + 1e-20) }));
}
export const formatWidth = (r) => r.map((x) => `${x.name} ${x.sm.toFixed(1)}`).join('  ') + `  | worst fold ${Math.min(...r.map((x) => x.fold)).toFixed(1)}`;
