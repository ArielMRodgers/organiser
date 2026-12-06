import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encode, decode, PROTOCOL, toB64, fromB64 } from '../www/js/share/protocol.js';

test('encode/decode round-trip with and without binary', () => {
  assert.equal(PROTOCOL, 1);
  assert.deepEqual(decode(encode({ type: 'hello', name: 'Ariel' })), { msg: { type: 'hello', name: 'Ariel' }, binary: new Uint8Array(0) });
  const r = decode(encode({ type: 'apk' }, new Uint8Array([9, 8, 7])));
  assert.deepEqual(r.msg, { type: 'apk' });
  assert.deepEqual(r.binary, new Uint8Array([9, 8, 7]));
});

test('base64 helpers round-trip', () => {
  const b = new Uint8Array([0, 255, 128, 7]);
  assert.deepEqual(fromB64(toB64(b)), b);
});
