import test from 'node:test';
import assert from 'node:assert/strict';
import {createFramer, frameChunks} from '../www/js/share/desktop-transport.js';

test('Bluetooth chunks are at most 180 bytes and reassemble into the same messages', () => {
  const a = new Uint8Array(1000).map((_, i) => i & 255), b = new TextEncoder().encode('second');
  const chunks = [...frameChunks(a), ...frameChunks(b)];
  assert.ok(chunks.every(c => c.length <= 180));
  const got = [];
  const feed = createFramer(m => got.push(m));
  // Deliver in odd-sized pieces, as notifications arrive.
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0; chunks.forEach(c => { all.set(c, o); o += c.length; });
  for (let i = 0; i < all.length; i += 7) feed(all.subarray(i, i + 7));
  assert.equal(got.length, 2);
  assert.deepEqual([...got[0]], [...a]);
  assert.equal(new TextDecoder().decode(got[1]), 'second');
});

test('the Bluetooth reassembler refuses a frame bigger than the cap', () => {
  let over = 0;
  const feed = createFramer(() => {}, () => over++);
  feed(new Uint8Array([0xff, 0xff, 0xff, 0xff, 1, 2]));
  assert.equal(over, 1);
});
