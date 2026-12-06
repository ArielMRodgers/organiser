import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rankMatches } from '../www/js/search.js';

const n = (title, notes = '', tags = []) => ({ id: title, title, notes, tags, images: [] });
const titles = list => list.map(i => i.title);

test('two words: phrase in title, phrase in text, all words, then some words', () => {
  const items = [n('Front stance'), n('Side kick'), n('Kick, then front'), n('Kicks', 'Drill the front  kick slowly'), n('Front kick'), n('Jab')];
  const r = rankMatches(items, 'front kick');
  assert.deepEqual(titles(r.strong), ['Front kick', 'Kicks', 'Kick, then front']);
  assert.deepEqual(titles(r.weak), ['Front stance', 'Side kick']);
});

test('within a group the incoming order (the chosen sort) is kept', () => {
  const items = [n('B front kick'), n('A front kick'), n('Z kick'), n('Y front')];
  const r = rankMatches(items, 'Front Kick');
  assert.deepEqual(titles(r.strong), ['B front kick', 'A front kick']);
  assert.deepEqual(titles(r.weak), ['Z kick', 'Y front']);
});

test('partial matches with more of the words come first', () => {
  const items = [n('Kick'), n('Front kick'), n('Low front'), n('Low front knee')];
  const r = rankMatches(items, 'low front kick knee');
  assert.deepEqual(titles(r.weak), ['Low front knee', 'Front kick', 'Low front', 'Kick']);
});

test('tags count as text', () => {
  const r = rankMatches([n('Drill', '', ['Front', 'Kick']), n('Other', '', ['Front kick'])], 'front kick');
  assert.deepEqual(titles(r.strong), ['Other', 'Drill']);
});

test('one word or nothing: same as before, no partial group', () => {
  const items = [n('Front kick'), n('Jab', 'kicks too'), n('Elbow')];
  assert.deepEqual(titles(rankMatches(items, ' kick ').strong), ['Front kick', 'Jab']);
  assert.deepEqual(rankMatches(items, 'kick').weak, []);
  assert.deepEqual(titles(rankMatches(items, '').strong), ['Front kick', 'Jab', 'Elbow']);
});
