/**
 * Plain-language descriptions of the gestures. Pure JS, no DOM.
 * The poetic hints stay in the level files; these are the instructions revealed progressively.
 * All wording comes from src/text.js.
 */
import { HINT, GESTURE_TAG, TYPE_LABEL, TYPE_ROLE, TYPE_NOUN } from '../text.js';

// Display text lives in src/text.js; re-exported here so existing imports keep working.
export { TYPE_LABEL, TYPE_ROLE, TYPE_NOUN };

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * Plain instruction, imperative, one short sentence, naming the control where one is needed.
 * @param {string} key  gesture name (orbit|strike|skim|fall|bide|ring|ricochet|drop), or 'gesture'
 * @param {object} [poi] used to resolve 'gesture'
 */
export function describeCondition(key, poi, level) { // eslint-disable-line no-unused-vars
  const k = key === 'gesture' && poi ? poi.gesture : key;
  return has(HINT, k) ? HINT[k] : HINT.fallback;
}

/** Short tag for the map. */
export function conditionGlyph(key, poi) {
  const k = key === 'gesture' && poi ? poi.gesture : key;
  return has(GESTURE_TAG, k) ? GESTURE_TAG[k] : GESTURE_TAG.unknown;
}
