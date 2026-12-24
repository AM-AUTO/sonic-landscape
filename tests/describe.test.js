import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POI_TYPES } from '../src/world/codes.js';
import { GESTURES } from '../src/game/pois.js';
import { describeCondition, conditionGlyph, TYPE_LABEL, TYPE_ROLE } from '../src/game/describe.js';

const KINDS = POI_TYPES.map((t) => GESTURES[t]);

test('describeCondition: one short plain instruction for every gesture, by name or by POI', () => {
  const seen = new Set();
  for (const t of POI_TYPES) {
    const s = describeCondition(GESTURES[t]);
    assert.ok(s.endsWith('.') && s.length < 90, s);
    assert.equal(describeCondition('gesture', { type: t, gesture: GESTURES[t] }), s);
    seen.add(s);
  }
  assert.equal(seen.size, 8);
  assert.match(describeCondition('fall'), /SPACE/);
  assert.match(describeCondition('bide'), /SHIFT/);
  assert.equal(typeof describeCondition('bogus', {}), 'string');
  assert.equal(typeof describeCondition('gesture', undefined), 'string');
});

test('conditionGlyph: a distinct short tag per gesture', () => {
  const tags = KINDS.map((k) => conditionGlyph(k));
  assert.equal(new Set(tags).size, 8);
  for (const t of tags) assert.ok(/^[A-Z]{3,6}$/.test(t), t);
  assert.equal(typeof conditionGlyph('nope'), 'string');
});

test('TYPE_LABEL / TYPE_ROLE cover all eight types', () => {
  assert.equal(POI_TYPES.length, 8);
  for (const t of POI_TYPES) {
    assert.ok(TYPE_LABEL[t] && TYPE_LABEL[t] === TYPE_LABEL[t].toUpperCase(), t);
    assert.ok(TYPE_ROLE[t] && !TYPE_ROLE[t].includes('\n'), t);
  }
  assert.equal(TYPE_LABEL.trig, 'TRIG PILLAR');
  assert.equal(TYPE_LABEL.stone, 'STAUNIN STANE');
  assert.equal(TYPE_LABEL.waterfall, 'LINN');
});
