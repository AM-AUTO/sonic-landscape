/**
 * What each glen plays: a bed and the track over it. Corryvreckan's bed was patched by hand; the other seven play the desk's own starting
 * patches (desk/patches.js) exactly as they stand there, so a change on the desk is a change here. To give a glen a bed of its own, put it
 * in beds/ and name it below. `beds` in a track names a patch for each stage; without it the glen keeps one patch throughout.
 */
import { PATCHES } from '../../../desk/patches.js';
import corryvreckanBed from './beds/corryvreckan.js';
import corryvreckan from './tracks/corryvreckan.js';
import cruachan from './tracks/cruachan.js';
import lyon from './tracks/lyon.js';
import cuillin from './tracks/cuillin.js';
import rannoch from './tracks/rannoch.js';
import cairngorm from './tracks/cairngorm.js';
import coe from './tracks/coe.js';
import nevis from './tracks/nevis.js';
export const BEDS = { skirt: corryvreckanBed, ...Object.fromEntries(PATCHES.map((p) => [p.id, { cables: p.cables, knobs: p.knobs }])) };
const stock = (track, name) => ({ track, bed: BEDS[name], beds: BEDS, stock: true });
export const GLENS = {
  corryvreckan: { track: corryvreckan, bed: corryvreckanBed },
  cruachan: stock(cruachan, 'limp'), lyon: stock(lyon, 'contours'), cuillin: stock(cuillin, 'washtub'), rannoch: stock(rannoch, 'peat'),
  cairngorm: stock(cairngorm, 'fret'), coe: stock(coe, 'washtub'), nevis: stock(nevis, 'contours'),
};
