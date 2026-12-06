import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, normalize, mergeData, backfillEditedBy } from '../www/js/data.js';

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

test('normalize keeps editedBy only when it is a non-empty string', () => {
  const r = normalize({ items: [{ title: 'a', editedBy: 'Alex' }, { title: 'b', editedBy: 5 }, { title: 'c', editedBy: '' }] });
  assert.equal(r.items[0].editedBy, 'Alex');
  assert.equal('editedBy' in r.items[1], false);
  assert.equal('editedBy' in r.items[2], false);
});

test('backfillEditedBy fills only missing names and keeps updated', () => {
  const d = { items: [{ id: '1', editedBy: 'Sam', updated: 5 }, { id: '2', updated: 7 }] };
  assert.equal(backfillEditedBy(d, 'Alex'), 1);
  assert.equal(d.items[0].editedBy, 'Sam');
  assert.equal(d.items[1].editedBy, 'Alex');
  assert.equal(d.items[1].updated, 7);
});

test('normalize keeps review fields', async () => {
  const { normalize } = await import('../www/js/data.js');
  const ok = normalize({ items: [{ title: 'x', review: true, from: 'Sam QX4', srcId: 's1', sentUpdated: 5, reviewTagColors: { kicks: { name: 'Red', hex: '#D64040' }, bad: { name: 'B', hex: 'nope' } } }] }).items[0];
  assert.equal(ok.review, true);
  assert.equal(ok.from, 'Sam QX4');
  assert.equal(ok.sentUpdated, 5);
  assert.equal(ok.srcId, 's1');
  assert.deepEqual(ok.reviewTagColors, { kicks: { name: 'Red', hex: '#d64040' } });
  const bad = normalize({ items: [{ title: 'x', review: 'yes', sentUpdated: 'x', from: '' }] }).items[0];
  assert.equal('review' in bad, false);
  assert.equal('sentUpdated' in bad, false);
  assert.equal('from' in bad, false);
  assert.equal('reviewTagColors' in bad, false);
});

test('built-in pure white loads as off-white; a white the user set stays', async () => {
  const { normalize } = await import('../www/js/data.js');
  const a = normalize({ items: [], colors: [{ id: 'white', name: 'White', hex: '#ffffff' }] });
  assert.deepEqual(a.colors.find(c => c.id === 'white'), { id: 'white', name: 'Off-white', hex: '#f2efe8' });
  const b = normalize({ items: [], colors: [{ id: 'white', name: 'Snow', hex: '#fafafa' }] });
  assert.deepEqual(b.colors.find(c => c.id === 'white'), { id: 'white', name: 'Snow', hex: '#fafafa' });
  assert.equal(normalize({ items: [] }).colors.find(c => c.id === 'white').hex, '#f2efe8');
});

test('saved colour order and edited built-in colours are kept; missing built-ins come back at the end', async () => {
  const { normalize } = await import('../www/js/data.js');
  const d = normalize({ items: [], colors: [{ id: 'c_x', name: 'Purple', hex: '#800080' }, { id: 'red', name: 'Crimson', hex: '#990000' }, { id: 'black', name: 'Black', hex: '#1a1a1a' }] });
  assert.deepEqual(d.colors.map(c => c.id), ['c_x', 'red', 'black', 'white', 'yellow', 'green', 'blue']);
  assert.deepEqual(d.colors[1], { id: 'red', name: 'Crimson', hex: '#990000' });
});

test('editColour changes name and hex; moveColour shifts within bounds', async () => {
  const { normalize, editColour, moveColour } = await import('../www/js/data.js');
  const d = normalize({ items: [] });
  editColour(d, 'black', { name: ' Navy ', hex: '#1e3a8a' });
  assert.deepEqual(d.colors[0], { id: 'black', name: 'Navy', hex: '#1e3a8a' });
  assert.throws(() => editColour(d, 'black', { name: 'X', hex: 'nope' }));
  moveColour(d, 'black', 1);
  assert.deepEqual(d.colors.slice(0, 2).map(c => c.id), ['white', 'black']);
  moveColour(d, 'white', -1);
  assert.equal(d.colors[0].id, 'white');
  moveColour(d, 'blue', 1);
  assert.equal(d.colors.at(-1).id, 'blue');
});

test('clearing a library removes notes, the review pile and colours, and keeps the name', async () => {
  const { clearLibrary, DEFAULT_COLORS } = await import('../www/js/data.js');
  const before = { app: 'organiser', version: 1, title: 'Kung Fu notes',
    colors: [...DEFAULT_COLORS.map(c => ({ ...c })), { id: 'c1', name: 'Mine', hex: '#123456' }],
    tagColors: { kicks: 'c1' },
    items: [{ id: '1', title: 'A', notes: '', tags: ['Kicks'], images: [] }, { id: '2', title: 'B', notes: '', tags: [], images: [], review: true }] };
  const copy = JSON.parse(JSON.stringify(before));
  const after = clearLibrary(before);
  assert.equal(after.title, 'Kung Fu notes');
  assert.deepEqual(after.items, []);
  assert.deepEqual(after.tagColors, {});
  assert.deepEqual(after.colors, DEFAULT_COLORS);
  assert.notEqual(after.colors[0], DEFAULT_COLORS[0]);
  assert.deepEqual(before, copy, 'the old library is untouched, so Undo can put it back');
});
