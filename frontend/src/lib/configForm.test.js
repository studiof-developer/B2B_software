import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getPath, setPath, toList, toNumberOrNull } from './configForm.js';

test('setPath no muta el original y respeta el resto', () => {
  const a = { fobRange: { min: 1, max: 2 }, moq: 5 };
  const b = setPath(a, 'fobRange.min', 9);
  assert.equal(a.fobRange.min, 1);
  assert.deepEqual(b, { fobRange: { min: 9, max: 2 }, moq: 5 });
  assert.equal(getPath(b, 'fobRange.min'), 9);
});

test('conversiones de texto', () => {
  assert.equal(toNumberOrNull(' '), null);
  assert.equal(toNumberOrNull('12'), 12);
  assert.deepEqual(toList('a, b,, c '), ['a', 'b', 'c']);
});

import { fromDraft, toDraft } from './configForm.js';
test('toDraft y fromDraft son inversos en las listas', () => {
  const c = { products: ['a', 'b'], hsCodes: ['1.1'], sequence: { daysBetweenSteps: [0, 3, 7, 13] } };
  const back = fromDraft(toDraft(c));
  assert.deepEqual(back.products, ['a', 'b']);
  assert.deepEqual(back.sequence.daysBetweenSteps.map(Number), [0, 3, 7, 13]);
});
