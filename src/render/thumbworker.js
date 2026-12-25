/** Off the main thread: build a level and reduce it to the small sheet the record and track list show. */
import { LEVELS } from '../world/levels/index.js';
import { buildWorld } from '../world/terrain.js';
import { thumbSheet } from './playback.js';

self.onmessage = (e) => {
  const { key, id, n } = e.data;
  const level = LEVELS.find((l) => l.id === id);
  if (!level) return;
  const world = buildWorld(level);
  self.postMessage({ key, thumb: thumbSheet(world, n), size: world.size });
};
