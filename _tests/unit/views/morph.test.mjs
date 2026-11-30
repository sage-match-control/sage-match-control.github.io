// views/morph.js: redrawing a panel in place. There is no DOM in the unit tests, so this covers the fallback (an
// element that isn't a document's: innerHTML, written only when it differs); keeping nodes on a real page is checked by
// the comparison harness's pages.
import test from 'node:test';
import assert from 'node:assert/strict';

const { morph } = await import('../../../lib/v1/views/morph.js');

test('morph without a document: writes innerHTML only when it changes, and says whether it wrote', () => {
  const el = { innerHTML: '' };
  assert.equal(morph(el, '<b>1</b>'), true);
  assert.equal(el.innerHTML, '<b>1</b>');
  assert.equal(morph(el, '<b>1</b>'), false, 'the same markup writes nothing');
  assert.equal(morph(el, '<b>2</b>'), true);
  assert.equal(el.innerHTML, '<b>2</b>');
});

test('morph of nothing writes nothing', () => {
  assert.equal(morph(null, '<b>1</b>'), false);
});
