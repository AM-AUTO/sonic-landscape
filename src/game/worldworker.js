/**
 * Builds sheets off the main thread (the album's last record shows all eight). Takes a level id, returns the
 * world as plain data: no methods, no level definition (both are put back by buildWorld).
 */
import { LEVELS } from '../world/levels/index.js';
import { buildWorld } from '../world/terrain.js';

self.onmessage = (e) => {
  const def = LEVELS.find((l) => l.id === e.data);
  if (!def) return;
  const data = {};
  for (const [key, v] of Object.entries(buildWorld(def))) if (key !== 'level' && typeof v !== 'function') data[key] = v;
  self.postMessage({ id: def.id, data });
};
