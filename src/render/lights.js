/** The light of each place: seven steps from its dark to its bright. Glens not listed keep the plain greys. */
export const LIGHTS = Object.freeze({
  corryvreckan: ['#07100f', '#10201f', '#1b3432', '#2f5650', '#5a8c80', '#9cc9b8', '#e6fff2'],
  lyon: ['#1c1214', '#35242a', '#523a42', '#775860', '#a3827f', '#cdb0a2', '#f6e6d6'],
  cuillin: ['#05060a', '#11141c', '#222836', '#3d475a', '#6d7b92', '#acb9cc', '#f2f7ff'],
  rannoch: ['#12130a', '#24261a', '#3d4029', '#5f623f', '#8b8c5e', '#b9b98a', '#f0efcc'],
  coe: ['#14131a', '#24242e', '#3a3b47', '#585a66', '#83848c', '#b3b0b0', '#f2ece4'],
  nevis: ['#0b0906', '#20180c', '#43300f', '#7d5614', '#c08a1f', '#f0c04a', '#fff3c4'],
});
/** '#rrggbb' as the picture stores it */
export const u32 = (c) => { const h = parseInt(c.slice(1), 16); return (0xff000000 | ((h & 255) << 16) | (h & 0xff00) | (h >> 16)) >>> 0; };
