import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TUTORIAL, tutorialDue, markTutorialSeen, restartTutorial } from '../www/js/tutorial.js';

const store = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; };

test('three short pages: add, organise, share', () => {
  assert.equal(TUTORIAL.length, 3);
  assert.deepEqual(TUTORIAL.map(p => p.title), ['Add notes', 'Organise', 'Share']);
  TUTORIAL.forEach(p => assert.ok(p.text.length < 200));
});

test('shows once, then not again until restarted', () => {
  const s = store();
  assert.equal(tutorialDue(s), true);
  markTutorialSeen(s);
  assert.equal(tutorialDue(s), false);
  restartTutorial(s);
  assert.equal(tutorialDue(s), true);
});

test('a device that saw an older tutorial sees the current one once', () => {
  const s = store();
  s.setItem('organiser-tutorial', '0');
  assert.equal(tutorialDue(s), true);
});

test('storage that throws (private mode) never blocks the app', () => {
  const bad = { getItem(){ throw new Error('no'); }, setItem(){ throw new Error('no'); }, removeItem(){ throw new Error('no'); } };
  assert.equal(tutorialDue(bad), false);
  assert.doesNotThrow(() => markTutorialSeen(bad));
  assert.doesNotThrow(() => restartTutorial(bad));
});
