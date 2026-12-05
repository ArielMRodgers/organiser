import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWakeLock } from '../www/js/wakelock.js';

function fakes(){
  const held = new Set();
  let resolveNext = null, slow = false;
  const doc = { hidden: false, listeners: [], addEventListener(t, cb){ this.listeners.push(cb); } };
  const wakeLock = {
    request(){
      const s = { released: false, async release(){ this.released = true; held.delete(this); }, addEventListener(){} };
      const done = () => { held.add(s); return s; };
      if (!slow) return Promise.resolve(done());
      return new Promise(r => { resolveNext = () => r(done()); });
    }
  };
  return { held, doc, wakeLock, setSlow(v){ slow = v; }, finish(){ resolveNext(); } };
}
const tick = () => new Promise(r => setTimeout(r, 0));

test('on then off holds nothing', async () => {
  const f = fakes();
  const keep = createWakeLock(f.wakeLock, f.doc);
  await keep(true);
  assert.equal(f.held.size, 1);
  await keep(false);
  assert.equal(f.held.size, 0);
});

test('turning off while the request is still pending releases the late lock', async () => {
  const f = fakes(); f.setSlow(true);
  const keep = createWakeLock(f.wakeLock, f.doc);
  const pending = keep(true);
  await keep(false);
  f.finish(); await pending; await tick();
  assert.equal(f.held.size, 0);
});

test('overlapping requests never hold two locks', async () => {
  const f = fakes(); f.setSlow(true);
  const keep = createWakeLock(f.wakeLock, f.doc);
  const a = keep(true);
  f.doc.listeners.forEach(cb => cb());
  f.finish(); await a; await tick();
  assert.ok(f.held.size <= 1);
  await keep(false);
  assert.equal(f.held.size, 0);
});
