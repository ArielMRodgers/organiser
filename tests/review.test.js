import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteHash, addToPile, matchFor, planApproveAll, approve, approveAll, renamePileTag } from '../www/js/review.js';
import { DEFAULT_COLORS } from '../www/js/data.js';

const lib = (items = [], extra = {}) => ({ items, colors: DEFAULT_COLORS.map(c => ({ ...c })), tagColors: {}, ...extra });
const note = (o) => ({ id: o.id || 'n' + Math.random(), title: 'T', notes: '', tags: [], images: [], created: 1, updated: 1, ...o });
const pile = d => d.items.filter(i => i.review === true);

test('noteHash ignores title case, tag order and editor', async () => {
  const a = await noteHash(note({ title: 'Bow', tags: ['A', 'b'], editedBy: 'Sam' }));
  const b = await noteHash(note({ title: ' bow ', tags: ['B', 'a'], editedBy: 'Ariel', updated: 9 }));
  assert.equal(a, b);
  assert.notEqual(a, await noteHash(note({ title: 'Bow', tags: ['A', 'b'], notes: 'x' })));
});

test('addToPile drops identical notes', async () => {
  const d = lib([note({ id: 'a', title: 'Bow', notes: 'x' })]);
  const r = await addToPile(d, [note({ id: 'z', title: 'bow', notes: 'x' }), note({ id: 'y', title: 'Crane' })], { from: 'Sam QX4', colors: {} });
  assert.deepEqual(r, { added: 1, replaced: 0, identical: 1 });
  assert.equal(pile(d).length, 1);
});

test('addToPile replaces same id from same sender, keeps both from different senders', async () => {
  const d = lib();
  await addToPile(d, [note({ id: 's1', title: 'A', notes: 'v1' })], { from: 'Sam QX4', colors: {} });
  pile(d)[0].notes = 'my edit';
  const r = await addToPile(d, [note({ id: 's1', title: 'A', notes: 'v2' })], { from: 'Sam QX4', colors: {} });
  assert.equal(r.replaced, 1);
  assert.equal(pile(d).length, 1);
  assert.equal(pile(d)[0].notes, 'v2');
  await addToPile(d, [note({ id: 's1', title: 'A', notes: 'v3' })], { from: 'Kim AB7', colors: {} });
  assert.equal(pile(d).length, 2);
  assert.notEqual(pile(d)[0].id, pile(d)[1].id);
});

test('addToPile stamps from, srcId, sentUpdated, updated, review and tag colours', async () => {
  const d = lib();
  const before = Date.now();
  await addToPile(d, [note({ id: 's1', title: 'A', tags: ['Kicks'], updated: 5 })], { from: 'Sam QX4', colors: { kicks: { name: 'Red', hex: '#d64040' }, other: { name: 'X', hex: '#000000' } } });
  const p = pile(d)[0];
  assert.equal(p.review, true);
  assert.equal(p.from, 'Sam QX4');
  assert.equal(p.srcId, 's1');
  assert.equal(p.sentUpdated, 5);
  assert.ok(p.updated >= before);
  assert.deepEqual(p.reviewTagColors, { kicks: { name: 'Red', hex: '#d64040' } });
});

test('matchFor by title, by id, and id-plus-other-title clash', () => {
  const x = note({ id: 'x', title: 'X' }), y = note({ id: 'y', title: 'Y' });
  const d = lib([x, y]);
  assert.equal(matchFor(d, note({ review: true, srcId: 'q', title: 'x' })).target, x);
  assert.equal(matchFor(d, note({ review: true, srcId: 'y', title: 'New' })).target, y);
  const m = matchFor(d, note({ review: true, srcId: 'x', title: 'Y' }));
  assert.equal(m.target, x);
  assert.equal(m.clash, y);
  assert.equal(matchFor(d, note({ review: true, srcId: 'q', title: 'Q' })).target, null);
});

test('matchFor newer flag uses sentUpdated', () => {
  const d = lib([note({ id: 'x', title: 'X', updated: 10 })]);
  assert.equal(matchFor(d, note({ review: true, srcId: 'q', title: 'X', updated: 99, sentUpdated: 5 })).newer, true);
  assert.equal(matchFor(d, note({ review: true, srcId: 'q', title: 'X', updated: 1, sentUpdated: 20 })).newer, false);
});

test('planApproveAll lists overwrites with newer marked', () => {
  const d = lib([note({ id: 'x', title: 'X', updated: 10 }), note({ id: 'p1', title: 'X', review: true, srcId: 's', sentUpdated: 5 }), note({ id: 'p2', title: 'New', review: true, srcId: 't' })]);
  assert.deepEqual(planApproveAll(d), { overwrites: [{ title: 'X', newer: true }], stop: null });
});

test('planApproveAll stops on duplicate titles inside the pile', () => {
  const d = lib([note({ id: 'p1', title: 'A', review: true, srcId: 's' }), note({ id: 'p2', title: 'a', review: true, srcId: 't' })]);
  assert.match(planApproveAll(d).stop, /both called 'A'/);
});

test('planApproveAll stops on clash', () => {
  const d = lib([note({ id: 'x', title: 'X' }), note({ id: 'y', title: 'Y' }), note({ id: 'p', title: 'Y', review: true, srcId: 'x' })]);
  assert.match(planApproveAll(d).stop, /'Y'/);
});

test('approve replace keeps target id and editedBy unless edited', () => {
  const d = lib([note({ id: 'x', title: 'X', notes: 'old', editedBy: 'Ariel' }), note({ id: 'p', title: 'x', notes: 'new', review: true, srcId: 's', from: 'Sam QX4', editedBy: 'Sam', updated: 50, sentUpdated: 5 })]);
  approve(d, d.items[1], { mode: 'replace', editorName: 'Ariel', edited: false });
  assert.equal(d.items.length, 1);
  assert.deepEqual([d.items[0].id, d.items[0].notes, d.items[0].editedBy, d.items[0].from, d.items[0].updated], ['x', 'new', 'Sam', 'Sam QX4', 50]);
  assert.equal('review' in d.items[0], false);
  const d2 = lib([note({ id: 'x', title: 'X' }), note({ id: 'p', title: 'X', review: true, srcId: 's', editedBy: 'Sam' })]);
  approve(d2, d2.items[1], { mode: 'replace', editorName: 'Ariel', edited: true });
  assert.equal(d2.items[0].editedBy, 'Ariel');
});

test('approve rename gives new id on id clash and checks the title', () => {
  const d = lib([note({ id: 's', title: 'X' }), note({ id: 'p', title: 'X', review: true, srcId: 's' })]);
  assert.throws(() => approve(d, d.items[1], { mode: 'rename', newTitle: 'x', editorName: 'A', edited: false }), /already exists/);
  approve(d, d.items[1], { mode: 'rename', newTitle: 'X two', editorName: 'A', edited: false });
  assert.equal(d.items.length, 2);
  assert.notEqual(d.items[1].id, 's');
  assert.equal(d.items[1].title, 'X two');
  assert.equal('srcId' in d.items[1], false);
});

test('approve new keeps the sender id when free', () => {
  const d = lib([note({ id: 'p', title: 'New', review: true, srcId: 's1', reviewTagColors: {} })]);
  approve(d, d.items[0], { mode: 'new', editorName: 'A', edited: false });
  assert.equal(d.items[0].id, 's1');
  assert.equal('reviewTagColors' in d.items[0], false);
});

test('approve reuses colour with same hex, adds and returns a new colour otherwise, known tag keeps colour', () => {
  const d = lib([note({ id: 'k', title: 'K', tags: ['Known'] })], { tagColors: { known: 'blue' } });
  d.items.push(note({ id: 'p', title: 'P', tags: ['Known', 'Same', 'Fresh'], review: true, srcId: 's',
    reviewTagColors: { known: { name: 'Pink', hex: '#ff00ff' }, same: { name: 'Rouge', hex: '#d64040' }, fresh: { name: 'Teal', hex: '#008080' } } }));
  const { newColours } = approve(d, d.items[1], { mode: 'new', editorName: 'A', edited: false });
  assert.equal(d.tagColors.known, 'blue');
  assert.equal(d.tagColors.same, 'red');
  assert.deepEqual(newColours.map(c => [c.name, c.hex]), [['Teal', '#008080']]);
  assert.equal(d.colors.find(c => c.id === d.tagColors.fresh).hex, '#008080');
});

test('approveAll replaces matches and adds the rest, sharing new colours', () => {
  const d = lib([note({ id: 'x', title: 'X', notes: 'old' }),
    note({ id: 'p1', title: 'X', notes: 'new', review: true, srcId: 'a' }),
    note({ id: 'p2', title: 'N1', tags: ['T'], review: true, srcId: 'b', reviewTagColors: { t: { name: 'Teal', hex: '#008080' } } }),
    note({ id: 'p3', title: 'N2', tags: ['T'], review: true, srcId: 'c', reviewTagColors: { t: { name: 'Teal', hex: '#008080' } } })]);
  const { newColours } = approveAll(d, 'Ariel');
  assert.equal(pile(d).length, 0);
  assert.equal(d.items.length, 3);
  assert.equal(d.items.find(i => i.id === 'x').notes, 'new');
  assert.equal(newColours.length, 1);
});

test('renamePileTag all renames across the pile and merges into a known tag', () => {
  const d = lib([note({ id: 'k', title: 'K', tags: ['Kicks'] }),
    note({ id: 'p1', title: 'A', tags: ['kix'], review: true, srcId: 'a', reviewTagColors: { kix: { name: 'R', hex: '#ff0000' } } }),
    note({ id: 'p2', title: 'B', tags: ['Kix', 'Other'], review: true, srcId: 'b', reviewTagColors: { kix: { name: 'R', hex: '#ff0000' } } })]);
  renamePileTag(d, d.items[1], 'kix', 'kicks', true);
  assert.deepEqual(d.items[1].tags, ['kicks']);
  assert.deepEqual(d.items[2].tags, ['kicks', 'Other']);
  assert.equal('kix' in d.items[1].reviewTagColors, false);
  assert.equal('kicks' in d.items[1].reviewTagColors, false);
  renamePileTag(d, d.items[2], 'Other', 'Else', false);
  assert.deepEqual(d.items[2].tags, ['kicks', 'Else']);
});

test('planApproveAll stops when two pile notes come from the same original note', () => {
  const d = lib([note({ id: 'p1', title: 'Kicks v2', review: true, srcId: 'x', from: 'Bob' }), note({ id: 'p2', title: 'Kick drill', review: true, srcId: 'x', from: 'Carol' })]);
  assert.match(planApproveAll(d).stop, /same note/);
});

test('planApproveAll stops when two pile notes would replace the same library note', () => {
  const d = lib([note({ id: 'x', title: 'Kicks' }), note({ id: 'p1', title: 'Kicks', review: true, srcId: 'a' }), note({ id: 'p2', title: 'Other', review: true, srcId: 'x' })]);
  assert.match(planApproveAll(d).stop, /same note/);
});
