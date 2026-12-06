import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importInto, importForReview, selectionBackup, taggedItems, tagColourMap } from '../www/js/transfer.js';
import { DEFAULT_COLORS } from '../www/js/data.js';

const lib = (items = [], extra = {}) => ({ app: 'organiser', version: 1, title: 'L', items, colors: DEFAULT_COLORS.map(c => ({ ...c })), tagColors: {}, ...extra });
const note = (o) => ({ id: o.id || 'n' + Math.random(), title: 'T', notes: '', tags: [], images: [], created: 1, updated: 1, ...o });

test('replace keeps current review notes', async () => {
  const cur = lib([note({ id: 'a', title: 'A' }), note({ id: 'p', title: 'P', review: true, srcId: 's', from: 'Sam QX4' })]);
  const { data, toReview } = await importInto(cur, lib([note({ id: 'b', title: 'B' })]), 'replace', 'f.json');
  assert.deepEqual(data.items.map(i => i.id).sort(), ['b', 'p']);
  assert.equal(toReview, 0);
});

test('merge sends title clashes with different id to review', async () => {
  const cur = lib([note({ id: 'a', title: 'Bow', notes: 'mine' })]);
  const { data, toReview } = await importInto(cur, lib([note({ id: 'z', title: 'bow', notes: 'theirs' }), note({ id: 'a', title: 'Bow', notes: 'newer', updated: 9 }), note({ id: 'c', title: 'C' })]), 'merge', 'f.json');
  assert.equal(toReview, 1);
  const pile = data.items.filter(i => i.review);
  assert.deepEqual([pile[0].notes, pile[0].from], ['theirs', 'File: f.json']);
  assert.equal(data.items.find(i => i.id === 'a').notes, 'newer');
  assert.ok(data.items.some(i => i.id === 'c' && !i.review));
});

test('import keeps incoming review flag', async () => {
  const { data } = await importInto(lib(), lib([note({ id: 'p', title: 'P', review: true, from: 'Kim AB7' })]), 'merge', 'f.json');
  assert.equal(data.items[0].review, true);
});

test('importForReview stamps from with file name and skips identical', async () => {
  const cur = lib([note({ id: 'a', title: 'A' })]);
  const r = await importForReview(cur, lib([note({ id: 'x', title: 'A' }), note({ id: 'y', title: 'Y', tags: ['Kicks'] })], { tagColors: { kicks: 'red' } }), 'notes.json');
  assert.deepEqual(r, { added: 1, replaced: 0, identical: 1 });
  const p = cur.items.find(i => i.review);
  assert.equal(p.from, 'File: notes.json');
  assert.deepEqual(p.reviewTagColors, { kicks: { name: 'Red', hex: '#d64040' } });
});

test('tagColourMap maps tag keys to colour name and hex', () => {
  assert.deepEqual(tagColourMap(lib([], { tagColors: { kicks: 'red', gone: 'nope' } })), { kicks: { name: 'Red', hex: '#d64040' } });
});

test('selectionBackup includes only selected live notes and their tag colours', () => {
  const d = lib([note({ id: 'a', title: 'A', tags: ['K'] }), note({ id: 'b', title: 'B', tags: ['L'] }), note({ id: 'p', title: 'P', review: true })],
    { tagColors: { k: 'red', l: 'blue' } });
  const b = selectionBackup(d, new Set(['a', 'p']));
  assert.deepEqual(b.items.map(i => i.id), ['a']);
  assert.deepEqual(b.tagColors, { k: 'red' });
  assert.equal(b.app, 'organiser');
});

test('taggedItems all vs any ignores filter text', () => {
  const d = lib([note({ id: '1', tags: ['A', 'B'] }), note({ id: '2', tags: ['A'] }), note({ id: '3', tags: ['A', 'B'], review: true })]);
  assert.deepEqual(taggedItems(d, new Set(['a', 'b']), true).map(i => i.id), ['1']);
  assert.deepEqual(taggedItems(d, new Set(['a', 'b']), false).map(i => i.id), ['1', '2']);
  assert.deepEqual(taggedItems(d, new Set(), true).map(i => i.id), ['1', '2']);
});

test('cleanIncoming repairs malformed notes and drops unsafe pictures and colours', async () => {
  const { cleanIncoming } = await import('../www/js/transfer.js');
  const r = cleanIncoming([{ id: 'a', title: 'A', notes: 5, images: ['https://evil/x.png', 'data:image/png;base64,AA'], updated: 'x' }, null, 'junk'],
    { kicks: { name: 'Red', hex: '#d64040' }, bad: { name: 'X', hex: 'red;background:url(https://e)' }, none: null });
  assert.equal(r.items.length, 1);
  const it = r.items[0];
  assert.deepEqual(it.tags, []);
  assert.equal(it.notes, '5');
  assert.deepEqual(it.images, ['data:image/png;base64,AA']);
  assert.ok(Number.isFinite(it.updated));
  assert.deepEqual(r.colors, { kicks: { name: 'Red', hex: '#d64040' } });
  assert.deepEqual(cleanIncoming(undefined, undefined), { items: [], colors: {} });
});
