/** Where a sheet sits on the record: always read from LEVELS (by id), never from a number written into render code. */
import { LEVELS } from '../world/levels/index.js';

export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
export function albumPos(level, list = LEVELS) {
  const id = typeof level === 'string' ? level : level && level.id;
  const i = list.findIndex((l) => l.id === id);
  return i >= 0 ? i : (level && level.index) | 0;
}
export const numeralOf = (level, list = LEVELS) => ROMAN[albumPos(level, list)] || String(albumPos(level, list) + 1);
