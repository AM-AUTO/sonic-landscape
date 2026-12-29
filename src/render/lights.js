/** The light of each place: seven steps from its dark to its bright. Glens not listed keep the plain greys. */
export const LIGHTS = Object.freeze({
  corryvreckan: ['#07100f', '#10201f', '#1b3432', '#2f5650', '#5a8c80', '#9cc9b8', '#e6fff2'],
  cruachan: ['#0b0c10', '#1f2229', '#40434a', '#676a6e', '#8f908d', '#bbb9b0', '#f0ede2'],
  lyon: ['#1c1214', '#35242a', '#523a42', '#775860', '#a3827f', '#cdb0a2', '#f6e6d6'],
  cuillin: ['#05060a', '#11141c', '#222836', '#3d475a', '#6d7b92', '#acb9cc', '#f2f7ff'],
  rannoch: ['#12130a', '#24261a', '#3d4029', '#5f623f', '#8b8c5e', '#b9b98a', '#f0efcc'],
  coe: ['#14131a', '#24242e', '#3a3b47', '#585a66', '#83848c', '#b3b0b0', '#f2ece4'],
  nevis: ['#0b0906', '#20180c', '#43300f', '#7d5614', '#c08a1f', '#f0c04a', '#fff3c4'],
});
/** The one colour each place has of its own, and the one thing there that wears it. Red is never one of these: red is now. */
export const DYES = Object.freeze({
  corryvreckan: '#16d9a8',   // the sea
  cruachan: '#2f66ff',       // light from inside the mountain, through the punched holes
  lyon: '#7fa23c',           // one seam of the rock, yew green
  cuillin: '#8b5cf0',        // iron filings that feel the stone
  rannoch: '#cfee3a',        // standing water
  cairngorm: '#3d9be0',      // shadow in snow, and ice
  coe: '#8f1638',            // what runs down the hills when it rains
  nevis: '#2fa9b5',          // thaw water
});
/** seven steps through a dye, dark to light (light to dark on a white sheet) */
export function ramp(dye, white = false) {
  const h = parseInt(dye.slice(1), 16), c = [h >> 16, (h >> 8) & 255, h & 255], a = white ? 255 : 0, z = white ? 0 : 255, hex = (v) => Math.round(v).toString(16).padStart(2, '0');
  return [[a, 0.12], [a, 0.28], [a, 0.5], [a, 0.78], [a, 1], [z, 0.72], [z, 0.4]].map(([to, k]) => '#' + c.map((v) => hex(to + (v - to) * k)).join(''));
}
/** '#rrggbb' as the picture stores it */
export const u32 = (c) => { const h = parseInt(c.slice(1), 16); return (0xff000000 | ((h & 255) << 16) | (h & 0xff00) | (h >> 16)) >>> 0; };
