import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDate, splitParagraphs, splitBlocks } from '../www/js/text.js';

test('formatDate gives dd/mm/yyyy', () => {
  assert.equal(formatDate(new Date(2027, 10, 12).getTime()), '12/11/2027');
  assert.equal(formatDate(new Date(2026, 0, 3).getTime()), '03/01/2026');
});

test('splitParagraphs splits on blank lines', () => {
  assert.deepEqual(splitParagraphs('A\n\nB\n \n\nC'), ['A', 'B', 'C']);
  assert.deepEqual(splitParagraphs('A\nstill A\n\nB'), ['A\nstill A', 'B']);
});

test('splitParagraphs falls back to lines when there are no blank lines', () => {
  assert.deepEqual(splitParagraphs('one\ntwo'), ['one', 'two']);
});

test('splitParagraphs handles one paragraph and empty text', () => {
  assert.deepEqual(splitParagraphs('single'), ['single']);
  assert.deepEqual(splitParagraphs(''), []);
  assert.deepEqual(splitParagraphs('  \n \n'), []);
});

test('splitBlocks splits only on blank lines', () => {
  assert.deepEqual(splitBlocks('one\ntwo'), ['one\ntwo']);
  assert.deepEqual(splitBlocks('A\n\nB'), ['A', 'B']);
  assert.deepEqual(splitBlocks(''), []);
});
