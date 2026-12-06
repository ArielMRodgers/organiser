import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mixHex, contrast, themeVars, loadTheme, saveTheme } from '../www/js/theme.js';

const fakeStore = (init = {}) => { const m = { ...init }; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };
const T = { bg: '#eef1f2', panel: '#ffffff', ink: '#1d2a33', accent: '#1f5f7a' };

test('mixHex blends two colours by weight', () => {
  assert.equal(mixHex('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mixHex('#ff0000', '#0000ff', 1), '#ff0000');
  assert.equal(mixHex('#ff0000', '#0000ff', 0), '#0000ff');
});

test('contrast matches the WCAG ratio', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff')), 21);
  assert.equal(contrast('#777777', '#777777'), 1);
});

test('themeVars sets the four colours and derives the rest', () => {
  const v = themeVars(T);
  assert.equal(v['--bg'], T.bg);
  assert.equal(v['--panel'], T.panel);
  assert.equal(v['--ink'], T.ink);
  assert.equal(v['--accent'], T.accent);
  for (const k of ['--muted', '--line', '--chip', '--accent-ink']) assert.match(v[k], /^#[0-9a-f]{6}$/);
  assert.equal(v['--accent-ink'], '#ffffff');
  assert.equal(themeVars({ ...T, accent: '#f0e060' })['--accent-ink'], '#000000');
});

test('themeVars picks a light or dark colour scheme from the background', () => {
  assert.equal(themeVars(T)['color-scheme'], 'light');
  assert.equal(themeVars({ ...T, bg: '#101418' })['color-scheme'], 'dark');
});

test('loadTheme returns null when missing, damaged or incomplete', () => {
  assert.equal(loadTheme(fakeStore()), null);
  assert.equal(loadTheme(fakeStore({ 'organiser-theme': '{' })), null);
  assert.equal(loadTheme(fakeStore({ 'organiser-theme': JSON.stringify({ ...T, ink: 'red' }) })), null);
});

test('saveTheme round-trips, and null clears it', () => {
  const s = fakeStore();
  saveTheme(T, s);
  assert.deepEqual(loadTheme(s), T);
  saveTheme(null, s);
  assert.equal(loadTheme(s), null);
});
