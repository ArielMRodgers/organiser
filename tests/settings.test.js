import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadSettings, saveSettings } from '../www/js/settings.js';

const fakeStore = (init = {}) => { const m = { ...init }; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; };

test('loadSettings defaults when missing or damaged', () => {
  assert.deepEqual(loadSettings(fakeStore()), { name: '' });
  assert.deepEqual(loadSettings(fakeStore({ 'organiser-settings': '{' })), { name: '' });
});

test('saveSettings round-trips the name', () => {
  const s = fakeStore();
  saveSettings({ name: 'Ariel' }, s);
  assert.deepEqual(loadSettings(s), { name: 'Ariel' });
});
