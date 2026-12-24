import corryvreckan from './corryvreckan.js';
import cruachan from './cruachan.js';
import lyon from './lyon.js';
import rannoch from './rannoch.js';
import cairngorm from './cairngorm.js';
import coe from './coe.js';
import cuillin from './cuillin.js';
import nevis from './nevis.js';

export const ALBUM = [corryvreckan, cruachan, lyon, rannoch, cairngorm, coe, cuillin, nevis];
export const TRACKS = Object.fromEntries(ALBUM.map((t) => [t.id, t]));
