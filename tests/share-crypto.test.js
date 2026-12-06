import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceIdentity, codeFromPublic, sessionKey, seal, open, CODE_ALPHABET } from '../www/js/share/crypto.js';

const store = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); } }; };

test('code is 3 chars from the alphabet and stable for a key', async () => {
  const s = store();
  const a = await deviceIdentity(s), b = await deviceIdentity(s);
  assert.equal(a.code.length, 3);
  for (const ch of a.code) assert.ok(CODE_ALPHABET.includes(ch));
  assert.equal(a.code, b.code);
  assert.equal(a.fp, b.fp);
  assert.equal(await codeFromPublic(a.publicRaw), a.code);
  assert.equal(CODE_ALPHABET, '23456789ABCDEFGHJKMNPQRSTUVWXYZ');
});

test('both sides derive the same session key', async () => {
  const a = await deviceIdentity(store()), b = await deviceIdentity(store());
  const ka = await sessionKey(a, b.publicRaw), kb = await sessionKey(b, a.publicRaw);
  const msg = new TextEncoder().encode('hello');
  assert.deepEqual(await open(kb, await seal(ka, msg)), msg);
});

test('seal/open round-trips and fails with another session key', async () => {
  const a = await deviceIdentity(store()), b = await deviceIdentity(store()), c = await deviceIdentity(store());
  const k = await sessionKey(a, b.publicRaw), other = await sessionKey(a, c.publicRaw);
  const sealed = await seal(k, new Uint8Array([1, 2, 3]));
  assert.deepEqual(await open(k, sealed), new Uint8Array([1, 2, 3]));
  await assert.rejects(open(other, sealed));
});

test('codeFromFingerprint matches the code from the public key', async () => {
  const { codeFromFingerprint, deviceIdentity } = await import('../www/js/share/crypto.js');
  const m = {}; const id = await deviceIdentity({ getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = v; } });
  assert.equal(codeFromFingerprint(id.fp), id.code);
  assert.equal(codeFromFingerprint('nothex'), null);
});
