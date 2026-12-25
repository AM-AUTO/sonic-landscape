/**
 * Builds sheets off the main thread (see worldloader.js). Takes a level id; posts back progress, then the world
 * as plain data: no methods, no level definition (worldFromData puts both back).
 */
import { LEVELS } from '../world/levels/index.js';
import { buildWorldSteps } from '../world/terrain.js';

self.postMessage({ ready: true });

self.onmessage = (e) => {
  const id = e.data, def = LEVELS.find((l) => l.id === id);
  try {
    if (!def) throw new Error('no such level ' + id);
    const gen = buildWorldSteps(def);
    let r, told = performance.now();
    while (!(r = gen.next()).done) {
      if (r.value !== undefined && performance.now() - told > 80) { told = performance.now(); self.postMessage({ id, progress: r.value }); }
    }
    const data = {};
    for (const [key, v] of Object.entries(r.value)) if (key !== 'level' && typeof v !== 'function') data[key] = v;
    self.postMessage({ id, data });
  } catch (err) {
    self.postMessage({ id, error: String((err && err.stack) || err) });
  }
};
