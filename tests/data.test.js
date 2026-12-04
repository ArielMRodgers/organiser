import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, normalize, mergeData } from '../www/js/data.js';

const sample = () => ({
  app: 'organiser', version: 1, title: 'Kung Fu',
  items: [
    { id: 'a', title: 'Front kick', notes: 'n', tags: ['Kick'], images: [], created: 1, updated: 10 },
    { id: 'b', title: 'Jab', notes: '', tags: ['Punch'], images: [], created: 2, updated: 2 }
  ],
  colors: [{ id: 'c_x', name: 'Purple', hex: '#800080' }],
  tagColors: { kick: 'yellow', punch: 'c_x' }
});

test('parse accepts the current format', () => {
  const r = parse(JSON.stringify(sample()));
  assert.equal(r.items.length, 2);
  assert.equal(r.title, 'Kung Fu');
  assert.equal(r.colors.length, 7);
  assert.deepEqual(r.tagColors, { kick: 'yellow', punch: 'c_x' });
});

test('parse accepts a bare array', () => {
  const r = parse('[{"title":"A"}]');
  assert.equal(r.items[0].title, 'A');
  assert.equal(r.title, 'Organiser');
});

test('parse rejects junk', () => {
  assert.equal(parse('nope'), null);
  assert.equal(parse('{"x":1}'), null);
});

test('normalize dedupes tags case-insensitively', () => {
  const r = normalize({ items: [{ title: 'x', tags: ['Kick', 'kick', ' Punch '] }] });
  assert.deepEqual(r.items[0].tags, ['Kick', 'Punch']);
});

test('normalize drops non-image strings from images', () => {
  const r = normalize({ items: [{ title: 'x', images: ['data:image/jpeg;base64,AA', 'http://x'] }] });
  assert.deepEqual(r.items[0].images, ['data:image/jpeg;base64,AA']);
});

test('mergeData: newer updated wins', () => {
  const cur = normalize(sample());
  const newer = normalize({ items: [{ id: 'a', title: 'Front kick v2', created: 1, updated: 20 }] });
  const older = normalize({ items: [{ id: 'a', title: 'Old', created: 1, updated: 5 }] });
  assert.equal(mergeData(cur, newer).items.find(i => i.id === 'a').title, 'Front kick v2');
  assert.equal(mergeData(cur, older).items.find(i => i.id === 'a').title, 'Front kick');
});

test('mergeData adds new items, colours and missing tag colours, keeps existing tag colours', () => {
  const cur = normalize(sample());
  const inc = normalize({
    items: [{ id: 'z', title: 'Sweep', tags: ['Leg'], created: 3, updated: 3 }],
    colors: [{ id: 'c_y', name: 'Teal', hex: '#008080' }],
    tagColors: { kick: 'red', leg: 'c_y' }
  });
  const m = mergeData(cur, inc);
  assert.equal(m.items.length, 3);
  assert.ok(m.colors.some(c => c.id === 'c_y'));
  assert.ok(m.colors.some(c => c.id === 'c_x'));
  assert.equal(m.tagColors.kick, 'yellow');
  assert.equal(m.tagColors.leg, 'c_y');
});

test('mergeData does not mutate inputs', () => {
  const cur = normalize(sample());
  const inc = normalize({ items: [{ id: 'z', title: 'Sweep' }], colors: [{ id: 'c_y', name: 'T', hex: '#008080' }], tagColors: { sweep: 'c_y' } });
  const curCopy = JSON.stringify(cur), incCopy = JSON.stringify(inc);
  mergeData(cur, inc);
  assert.equal(JSON.stringify(cur), curCopy);
  assert.equal(JSON.stringify(inc), incCopy);
});
