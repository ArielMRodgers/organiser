import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFileStore, createSaver } from '../www/js/storage.js';
import { memoryFs } from './memory-fs.js';

const doc = title => JSON.stringify({ title, items: [{ id: '1', title: 'x', created: 1, updated: 1 }] });
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('save then load returns the data from main', async () => {
  const store = createFileStore(memoryFs());
  await store.save(doc('A'));
  const r = await store.load();
  assert.equal(r.source, 'main');
  assert.equal(r.data.title, 'A');
});

test('second save keeps the previous copy as bak', async () => {
  const fs = memoryFs();
  const store = createFileStore(fs);
  await store.save(doc('A'));
  await store.save(doc('B'));
  assert.equal(JSON.parse(fs.files['library.bak.json']).title, 'A');
  assert.equal(JSON.parse(fs.files['library.json']).title, 'B');
  assert.equal('library.tmp.json' in fs.files, false);
});

test('load falls back to tmp when main is missing', async () => {
  const store = createFileStore(memoryFs({ 'library.tmp.json': doc('T'), 'library.bak.json': doc('OLD') }));
  const r = await store.load();
  assert.equal(r.source, 'tmp');
  assert.equal(r.data.title, 'T');
});

test('load falls back to bak when main is truncated', async () => {
  const store = createFileStore(memoryFs({ 'library.json': '{"items":[{"ti', 'library.bak.json': doc('BAK') }));
  const r = await store.load();
  assert.equal(r.source, 'bak');
  assert.equal(r.data.title, 'BAK');
});

test('load returns null when nothing exists', async () => {
  assert.equal(await createFileStore(memoryFs()).load(), null);
});

test('save failure leaves the old main intact', async () => {
  const fs = memoryFs();
  const store = createFileStore(fs);
  await store.save(doc('A'));
  fs.failNext('write');
  await assert.rejects(store.save(doc('B')));
  assert.equal((await store.load()).data.title, 'A');
});

function countingStore(slowMs = 0){
  const saved = [];
  let inFlight = 0, maxInFlight = 0;
  return {
    saved, get maxInFlight(){ return maxInFlight; },
    async save(text){
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      if (slowMs) await sleep(slowMs);
      saved.push(JSON.parse(text).title);
      inFlight--;
    }
  };
}

test('saver debounces', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = countingStore();
  const saver = createSaver(store, { delay: 400 });
  saver.schedule({ title: 'A' });
  t.mock.timers.tick(100);
  saver.schedule({ title: 'B' });
  t.mock.timers.tick(100);
  saver.schedule({ title: 'C' });
  t.mock.timers.tick(399);
  assert.deepEqual(store.saved, []);
  t.mock.timers.tick(1);
  await saver.flush();
  assert.deepEqual(store.saved, ['C']);
});

test('saver flush writes immediately', async () => {
  const store = countingStore();
  const saver = createSaver(store, { delay: 10000 });
  saver.schedule({ title: 'A' });
  await saver.flush();
  assert.deepEqual(store.saved, ['A']);
});

test('overlapping saves end with the latest data', async () => {
  const store = countingStore(30);
  const saver = createSaver(store, { delay: 5 });
  saver.schedule({ title: 'A' });
  const first = saver.flush();
  await sleep(5);
  saver.schedule({ title: 'B' });
  await saver.flush();
  await first;
  assert.equal(store.saved.at(-1), 'B');
  assert.equal(store.maxInFlight, 1);
});

test('saver serialises the data at save time', async () => {
  const store = countingStore();
  const saver = createSaver(store, { delay: 10000 });
  const data = { title: 'A' };
  saver.schedule(data);
  data.title = 'A2';
  await saver.flush();
  assert.deepEqual(store.saved, ['A2']);
});

test('saver reports error then recovers', async () => {
  let fail = true;
  const store = { async save(){ if (fail){ fail = false; throw new Error('disk full'); } } };
  const saver = createSaver(store, { delay: 10000 });
  const states = [];
  saver.onStatus((s, err) => states.push(err ? s + ':' + err.message : s));
  saver.schedule({ title: 'A' });
  await saver.flush();
  saver.schedule({ title: 'B' });
  await saver.flush();
  assert.deepEqual(states, ['saving', 'error:disk full', 'saving', 'saved']);
});

test('load prefers a complete tmp over main (interrupted save is newer)', async () => {
  const store = createFileStore(memoryFs({ 'library.json': doc('OLD'), 'library.tmp.json': doc('NEW') }));
  const r = await store.load();
  assert.equal(r.source, 'tmp');
  assert.equal(r.data.title, 'NEW');
});

test('load skips a half-written tmp', async () => {
  const store = createFileStore(memoryFs({ 'library.json': doc('MAIN'), 'library.tmp.json': '{"items":[' }));
  assert.equal((await store.load()).data.title, 'MAIN');
});

test('load rejects when an existing file cannot be read, instead of opening an older copy', async () => {
  const fs = memoryFs({ 'library.json': doc('MAIN'), 'library.bak.json': doc('BAK') });
  fs.failNext('read');
  await assert.rejects(createFileStore(fs).load(), /read failed/);
});

test('save never reads the library and only touches files that exist', async () => {
  const fs = memoryFs();
  const store = createFileStore(fs);
  await store.save(doc('A'));
  await store.save(doc('B'));
  await store.save(doc('C'));
  assert.equal(fs.calls.includes('read'), false);
  assert.equal(JSON.parse(fs.files['library.json']).title, 'C');
  assert.equal(JSON.parse(fs.files['library.bak.json']).title, 'B');
});

test('flush resolves ok after a successful save', async () => {
  const saver = createSaver(createFileStore(memoryFs()), { delay: 1000 });
  saver.schedule({ title: 'A', items: [] });
  assert.deepEqual(await saver.flush(), { ok: true });
});

test('flush resolves with the error when the save fails, and data stays dirty', async () => {
  const fs = memoryFs();
  const saver = createSaver(createFileStore(fs), { delay: 1000 });
  fs.failNext('write');
  saver.schedule({ title: 'A', items: [] });
  assert.deepEqual(await saver.flush(), { ok: false, error: 'write failed' });
  assert.deepEqual(await saver.flush(), { ok: true });
  assert.equal(JSON.parse(fs.files['library.json']).title, 'A');
});

test('flush with nothing pending resolves ok', async () => {
  const saver = createSaver(createFileStore(memoryFs()));
  assert.deepEqual(await saver.flush(), { ok: true });
});

test('load rejects when library files exist but none can be parsed, instead of looking empty', async () => {
  const store = createFileStore(memoryFs({ 'library.json': '{"items":[', 'library.bak.json': '' }));
  await assert.rejects(store.load(), /no readable copy/i);
});

test('load treats a lone half-written tmp as nothing saved (the first save was cut off)', async () => {
  const store = createFileStore(memoryFs({ 'library.tmp.json': '{"items":[' }));
  assert.equal(await store.load(), null);
});
