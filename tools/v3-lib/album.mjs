// The album as the game defines it: ids and order from the levels, tempo from the tracks. Tools select levels by id.
import { LEVELS } from '../../src/world/levels/index.js';
import { TRACKS } from '../../src/audio/v3/tracks/index.js';

export const IDS = LEVELS.map((l) => l.id);
export const BPM = Object.fromEntries(IDS.map((id) => [id, TRACKS[id].bpm]));
/** the album in two halves for two parallel processes (split by id, so a reorder does not move a track between halves) */
export const HALVES = [['corryvreckan', 'cruachan', 'lyon', 'cuillin'], ['rannoch', 'cairngorm', 'coe', 'nevis']];
