import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleKey, titleError, findDuplicateTitles, liveItems } from '../www/js/titles.js';

test('titleKey trims and ignores case', () => {
  assert.equal(titleKey('  Bow Stance '), 'bow stance');
});

test('titleError blocks a clash with another note', () => {
  assert.equal(titleError([{ id: 'a', title: 'Bow stance' }], 'bow stance', null), "A note called 'Bow stance' already exists");
});

test('titleError allows unchanged duplicate title', () => {
  assert.equal(titleError([{ id: 'a', title: 'X' }, { id: 'b', title: 'x' }], 'x', 'b'), null);
});

test('titleError still blocks renaming onto another title', () => {
  assert.equal(titleError([{ id: 'a', title: 'X' }, { id: 'b', title: 'Y' }], 'x', 'b'), "A note called 'X' already exists");
});

test('titleError ignores review notes', () => {
  assert.equal(titleError([{ id: 'a', title: 'X', review: true }], 'X', null), null);
});

test('findDuplicateTitles groups live notes only', () => {
  assert.deepEqual(findDuplicateTitles([{ title: 'A' }, { title: 'a ' }, { title: 'B' }, { title: 'A', review: true }]), [['A', 'a ']]);
});

test('liveItems excludes review notes', () => {
  assert.deepEqual(liveItems({ items: [{ id: '1' }, { id: '2', review: true }] }).map(i => i.id), ['1']);
});
