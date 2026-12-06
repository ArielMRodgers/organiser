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
  saveSettings({ name: 'Ariel' }, s);
  assert.deepEqual(loadSettings(s), { name: 'Ariel', backfilled: false });
});

test('saveName backfills only the first time a name is saved', async () => {
  const { saveName } = await import('../www/js/settings.js');
  const s = fakeStore();
  const data = { items: [{ id: '1', updated: 1 }] };
  assert.equal(saveName(data, 'Ariel', s), 1);
  data.items.push({ id: '2', updated: 2 });
  assert.equal(saveName(data, 'Ariel', s), 0);
  assert.equal('editedBy' in data.items[1], false);
  assert.equal(loadSettings(s).name, 'Ariel');
});

test('saveName with an empty name does not use up the backfill', async () => {
  const { saveName } = await import('../www/js/settings.js');
  const s = fakeStore();
  const data = { items: [{ id: '1', updated: 1 }] };
  assert.equal(saveName(data, '', s), 0);
  assert.equal(saveName(data, 'Ariel', s), 1);
});

test('saveName backfill skips review notes', async () => {
  const { saveName } = await import('../www/js/settings.js');
  const data = { items: [{ id: '1', updated: 1 }, { id: '2', updated: 1, review: true }] };
  assert.equal(saveName(data, 'Ariel', fakeStore()), 1);
  assert.equal('editedBy' in data.items[1], false);
});
