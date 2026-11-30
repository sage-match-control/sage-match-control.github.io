// views/wall-fit.js: the pure parts of fitting the standings wall to its screen (the search for the largest size that
// fits, the numbers of tables to a row worth trying). What fits on a page is measured in the browser; the walls'
// rendering is checked by the comparison harness.
import test from 'node:test';
import assert from 'node:assert/strict';

const { largestFitting, columnCandidates } = await import('../../../lib/v1/views/wall-fit.js');

test('largestFitting: the largest size that fits, to the step, between min and max', () => {
  assert.equal(largestFitting(px => px <= 17.3, { min: 8, max: 30, step: 0.5 }), 17);
  assert.equal(largestFitting(px => px <= 40, { min: 8, max: 30, step: 0.5 }), 30, 'max when max fits');
  assert.equal(largestFitting(() => false, { min: 8, max: 30, step: 0.5 }), 8, 'min when nothing fits');
  assert.equal(largestFitting(px => px <= 8, { min: 8, max: 30, step: 0.5 }), 8);
});

test('largestFitting: tries few sizes (a binary search)', () => {
  let calls = 0;
  largestFitting(px => { calls++; return px <= 21; }, { min: 9, max: 33, step: 0.5 });
  assert.ok(calls <= 9, `${calls} tries`);
});

test('columnCandidates: around the square root of the number of tables, never more than there are', () => {
  assert.deepEqual(columnCandidates(14), [3, 4, 5, 6, 7]);
  assert.deepEqual(columnCandidates(4), [1, 2, 3, 4]);
  assert.deepEqual(columnCandidates(2), [1, 2]);
  assert.deepEqual(columnCandidates(1), [1]);
  assert.deepEqual(columnCandidates(0), [1]);
});
