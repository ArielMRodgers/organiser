import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSettings, saveSettings } from '../www/js/settings.js';

const fakeStore = (init = {}) => { const m = { ...init }; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

test('loadSettings defaults when missing or damaged', () => {
  assert.deepEqual(loadSettings(fakeStore()), { name: '', backfilled: false });
  assert.deepEqual(loadSettings(fakeStore({ 'organiser-settings': '{' })), { name: '', backfilled: false });
});

test('saveSettings round-trips the name', () => {
  const s = fakeStore();
  saveSettings({ name: 'Alex' }, s);
  assert.deepEqual(loadSettings(s), { name: 'Alex', backfilled: false });
});

test('saveName backfills only the first time a name is saved', async () => {
  const { saveName } = await import('../www/js/settings.js');
  const s = fakeStore();
  const data = { items: [{ id: '1', updated: 1 }] };
  assert.equal(saveName(data, 'Alex', s), 1);
  data.items.push({ id: '2', updated: 2 });
  assert.equal(saveName(data, 'Alex', s), 0);
  assert.equal('editedBy' in data.items[1], false);
  assert.equal(loadSettings(s).name, 'Alex');
});

test('saveName with an empty name does not use up the backfill', async () => {
  const { saveName } = await import('../www/js/settings.js');
  const s = fakeStore();
  const data = { items: [{ id: '1', updated: 1 }] };
  assert.equal(saveName(data, '', s), 0);
  assert.equal(saveName(data, 'Alex', s), 1);
});

test('saveName backfill skips review notes', async () => {
  const { saveName } = await import('../www/js/settings.js');
  const data = { items: [{ id: '1', updated: 1 }, { id: '2', updated: 1, review: true }] };
  assert.equal(saveName(data, 'Alex', fakeStore()), 1);
  assert.equal('editedBy' in data.items[1], false);
});
