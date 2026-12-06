import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeNetwork } from './fake-transport.js';
import { deviceIdentity, sessionKey, seal, codeFromFingerprint } from '../www/js/share/crypto.js';
import { encode } from '../www/js/share/protocol.js';
import { createShareSession } from '../www/js/share/session.js';

const store = () => { const m = {}; return { getItem: k => m[k] ?? null, setItem: (k, v) => { m[k] = String(v); } }; };
const note = (id, title, notes = '') => ({ id, title, notes, tags: [], images: [], created: 1, updated: 1 });
const until = async (cond, ms = 3000) => { const t = Date.now(); while (!cond()){ if (Date.now() - t > ms) throw new Error('timeout'); await new Promise(r => setTimeout(r, 5)); } };

async function device(net, id, name, opts = {}){
  const transport = net.device(id, { links: opts.links });
  if (opts.advert) { const start = transport.start; transport.start = a => start({ ...a, ...opts.advert }); }
  const events = [], identity = await deviceIdentity(store());
  const s = createShareSession({ transport, identity, name, appVersion: opts.app || '2.0.0', platform: 'test', idleMs: opts.idleMs,
    protocol: opts.protocol, isRefused: opts.isRefused, liveItems: () => opts.live || [], onEvent: e => { events.push(e); if (opts.onEvent) opts.onEvent(e, s); } });
  await s.start();
  return { s, events, transport, identity, of: type => events.filter(e => e.type === type) };
}

// Sends an encrypted message the way a hostile peer would, bypassing the session's own rules.
async function inject(net, from, to, msg, binary){
  const key = await sessionKey(from.identity, to.identity.publicRaw);
  const [connId] = net.connIds(from.transport);
  await from.transport.send(connId, await seal(key, encode(msg, binary)));
}

test('people merge one peer seen on two links, best link by preference order', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel');
  await device(net, 'B', 'Sam', { links: ['ble', 'lan'] });
  await until(() => a.s.people().length === 1 && a.s.people()[0].links.length === 2);
  const p = a.s.people()[0];
  assert.equal(p.name, 'Sam');
  assert.equal(p.code.length, 3);
  assert.equal(p.best, 'lan');
});

test('send, offer with identical count, accept, received only new notes, finished on both sides', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel');
  const b = await device(net, 'B', 'Sam', { live: [note('x', 'Crane', 'Balance.')], onEvent: (e, s) => { if (e.type === 'offer') s.respond(e.transferId, true); } });
  await until(() => a.s.people().length === 1);
  a.s.nominate(a.s.people()[0].fp, true);
  a.s.send([note('1', 'crane', 'Balance.'), note('2', 'Tiger', 'Rake.')], { kicks: { name: 'Red', hex: '#d64040' } });
  await until(() => b.of('finished').length && a.of('finished').length);
  const offer = b.of('offer')[0];
  assert.equal(offer.count, 2);
  assert.equal(offer.identical, 1);
  assert.match(offer.from, /^Ariel [2-9A-Z]{3}$/);
  const rec = b.of('received')[0];
  assert.deepEqual(rec.items.map(i => i.title), ['Tiger']);
  assert.deepEqual(rec.colors, { kicks: { name: 'Red', hex: '#d64040' } });
  assert.equal(rec.from, offer.from);
  assert.deepEqual([a.of('finished')[0].received, a.of('finished')[0].total, a.of('finished')[0].identical], [1, 1, 1]);
  assert.ok(a.of('progress').length > 0);
});

test('decline gives finished declined on sender', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel');
  const b = await device(net, 'B', 'Sam', { onEvent: (e, s) => { if (e.type === 'offer') s.respond(e.transferId, false); } });
  await until(() => a.s.people().length === 1);
  a.s.nominate(a.s.people()[0].fp, true);
  a.s.send([note('1', 'A')], {});
  await until(() => a.of('finished').length);
  assert.equal(a.of('finished')[0].declined, true);
  assert.equal(b.of('received').length, 0);
});

test('send to two nominated people gives two transfers', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel');
  const accept = (e, s) => { if (e.type === 'offer') s.respond(e.transferId, true); };
  const b = await device(net, 'B', 'Sam', { onEvent: accept });
  const c = await device(net, 'C', 'Kim', { onEvent: accept });
  await until(() => a.s.people().length === 2);
  a.s.people().forEach(p => a.s.nominate(p.fp, true));
  a.s.send([note('1', 'A')], {});
  await until(() => b.of('received').length && c.of('received').length && a.of('finished').length === 2);
  assert.notEqual(a.of('finished')[0].transferId, a.of('finished')[1].transferId);
});

test('drop mid-transfer keeps complete notes', async () => {
  const net = createFakeNetwork();
  let got = 0;
  const a = await device(net, 'A', 'Ariel');
  const b = await device(net, 'B', 'Sam', { onEvent: (e, s) => {
    if (e.type === 'offer') s.respond(e.transferId, true);
    if (e.type === 'progress' && e.direction === 'in' && ++got === 2) net.connIds().forEach(id => net.drop(id));
  } });
  await until(() => a.s.people().length === 1);
  a.s.nominate(a.s.people()[0].fp, true);
  a.s.send([1, 2, 3, 4, 5].map(i => note(String(i), 'N' + i)), {});
  await until(() => b.of('finished').length && a.of('finished').length);
  assert.equal(b.of('received')[0].items.length, 2);
  assert.equal(b.of('finished')[0].stopped, true);
  assert.equal(a.of('finished')[0].stopped, true);
  assert.equal(b.of('finished')[0].received, 2);
});

test('session.stopSharing keeps running transfers', async () => {
  const net = createFakeNetwork();
  let stopped = false;
  const a = await device(net, 'A', 'Ariel', { onEvent: (e, s) => { if (e.type === 'progress' && !stopped){ stopped = true; s.stopSharing(); } } });
  const b = await device(net, 'B', 'Sam', { onEvent: (e, s) => { if (e.type === 'offer') s.respond(e.transferId, true); } });
  await until(() => a.s.people().length === 1);
  a.s.nominate(a.s.people()[0].fp, true);
  a.s.send([1, 2, 3, 4].map(i => note(String(i), 'N' + i)), {});
  await until(() => b.of('finished').length);
  assert.equal(stopped, true);
  assert.equal(b.of('received')[0].items.length, 4);
  assert.equal(a.transport.started, false);
});

test('older app version gets update event; different protocol blocks send', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel', { app: '2.1.0' });
  const b = await device(net, 'B', 'Sam', { app: '2.0.0' });
  await until(() => a.s.people().length === 1 && b.s.people().length === 1);
  assert.equal(a.s.people()[0].needsUpdate, 'them');
  assert.equal(b.s.people()[0].needsUpdate, 'me');
  a.s.nominate(a.s.people()[0].fp, true);
  await until(() => b.of('update').length);
  assert.equal(b.of('update')[0].version, '2.1.0');
  assert.equal(a.of('update').length, 0);

  const net2 = createFakeNetwork();
  const c = await device(net2, 'C', 'Ariel', { protocol: 2 });
  const d = await device(net2, 'D', 'Sam', { onEvent: (e, s) => { if (e.type === 'offer') s.respond(e.transferId, true); } });
  await until(() => c.s.people().length === 1);
  c.s.nominate(c.s.people()[0].fp, true);
  c.s.send([note('1', 'A')], {});
  await new Promise(r => setTimeout(r, 100));
  assert.equal(d.of('offer').length, 0);
  assert.equal(c.s.people()[0].blocked, true);
});

test('background text set while transferring and cleared after', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel');
  const b = await device(net, 'B', 'Sam', { onEvent: (e, s) => { if (e.type === 'offer') s.respond(e.transferId, true); } });
  await until(() => a.s.people().length === 1);
  a.s.nominate(a.s.people()[0].fp, true);
  a.s.send([note('1', 'A'), note('2', 'B')], {});
  await until(() => a.of('finished').length && a.transport.backgroundCalls.at(-1) === null);
  assert.match(a.transport.backgroundCalls.find(t => t), /^Organiser: sending to Sam [2-9A-Z]{3}/);
  assert.match(b.transport.backgroundCalls.find(t => t), /^Organiser: receiving from Ariel/);
});

test('a stranger copying an advert never gets the notes', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel');
  const b = await device(net, 'B', 'Sam');
  await until(() => a.s.people().length === 1);
  const victim = a.s.people()[0];
  const m = await device(net, 'M', 'Mallory', { advert: { fp: victim.fp, name: 'Sam', code: 'ZZZ' } });
  await until(() => a.s.people()[0].links.length === 1 && m.transport.started);
  assert.equal(a.s.people().length, 1);
  assert.equal(a.s.people()[0].code, codeFromFingerprint(victim.fp));
  a.s.nominate(victim.fp, true);
  a.s.send([note('1', 'Secret')], {});
  await until(() => a.of('finished').length);
  assert.equal(a.of('finished')[0].stopped, true);
  assert.equal(m.of('offer').length, 0);
  assert.equal(b.of('offer').length, 0);
});

test('notes pushed before the offer is accepted are ignored', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel');
  const b = await device(net, 'B', 'Sam');
  await until(() => a.s.people().length === 1);
  a.s.nominate(a.s.people()[0].fp, true);
  a.s.send([note('1', 'One')], {});
  await until(() => b.of('offer').length);
  const transferId = b.of('offer')[0].transferId;
  await inject(net, a, b, { type: 'note', transferId, item: note('1', 'One'), size: 10 });
  await inject(net, a, b, { type: 'done', transferId });
  await new Promise(r => setTimeout(r, 100));
  assert.equal(b.of('received').length, 0);
  assert.equal(b.of('finished').length, 0);
});

test('an app file is only taken after asking for it, and only once', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel', { app: '2.0.0' });
  const b = await device(net, 'B', 'Sam', { app: '2.1.0' });
  await until(() => a.s.people().length === 1);
  a.s.nominate(a.s.people()[0].fp, true);
  await until(() => a.of('update').length);
  await inject(net, b, a, { type: 'apk', version: '9.9.9' }, new Uint8Array([9]));
  await new Promise(r => setTimeout(r, 100));
  assert.equal(a.of('apk').length, 0);
  await a.s.requestUpdate(a.s.people()[0].fp);
  await until(() => a.of('apk').length);
  await inject(net, b, a, { type: 'apk', version: '9.9.9' }, new Uint8Array([9]));
  await new Promise(r => setTimeout(r, 100));
  assert.equal(a.of('apk').length, 1);
});

test('a line that goes silent mid-transfer ends as stopped on both sides', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel', { idleMs: 150 });
  const b = await device(net, 'B', 'Sam', { idleMs: 150, onEvent: (e, s) => {
    if (e.type === 'offer') s.respond(e.transferId, true);
    if (e.type === 'progress' && e.direction === 'in') net.stall();
  } });
  await until(() => a.s.people().length === 1);
  a.s.nominate(a.s.people()[0].fp, true);
  a.s.send([1, 2, 3].map(i => note(String(i), 'N' + i)), {});
  await until(() => a.of('finished').length && b.of('finished').length, 3000);
  assert.equal(a.of('finished')[0].stopped, true);
  assert.equal(b.of('finished')[0].stopped, true);
  assert.equal(b.of('received')[0].items.length, 1);
});

test('a refused person is declined without asking; others still are asked', async () => {
  const net = createFakeNetwork();
  const refused = new Set();
  const b = await device(net, 'B', 'Sam', { isRefused: fp => refused.has(fp) });
  const bad = await device(net, 'A', 'Pest');
  const good = await device(net, 'C', 'Lee');
  refused.add(bad.identity.fp);
  for (const d of [bad, good]){
    await until(() => d.s.people().some(p => p.name === 'Sam'));
    d.s.nominate(d.s.people().find(p => p.name === 'Sam').fp, true);
    d.s.send([note('1', 'Tiger')]);
  }
  await until(() => bad.of('finished').length && b.of('offer').length);
  assert.equal(bad.of('finished')[0].declined, true);
  assert.deepEqual(b.of('offer').map(e => e.fp), [good.identity.fp]);
});

test('invisible: others stop seeing you, you still see and send to them', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel');
  const b = await device(net, 'B', 'Sam', { onEvent: (e, s) => { if (e.type === 'offer') s.respond(e.transferId, true); } });
  await until(() => b.s.people().length === 1);
  await a.s.setVisible(false);
  assert.equal(a.s.visible(), false);
  await until(() => b.s.people().length === 0);
  const c = await device(net, 'C', 'Lee');
  await until(() => c.s.people().length === 1);
  assert.equal(c.s.people()[0].name, 'Sam');
  await until(() => a.s.people().length === 2);
  a.s.nominate(a.s.people().find(p => p.name === 'Sam').fp, true);
  a.s.send([note('1', 'Tiger')]);
  await until(() => b.of('received').length);
  await a.s.setVisible(true);
  await until(() => c.s.people().length === 2);
});

test('going invisible drops idle connections, so someone already talking to you loses sight of you', async () => {
  const net = createFakeNetwork();
  const a = await device(net, 'A', 'Ariel', { onEvent: (e, s) => { if (e.type === 'offer') s.respond(e.transferId, false); } });
  const b = await device(net, 'B', 'Sam');
  await until(() => b.s.people().length === 1);
  b.s.nominate(b.s.people()[0].fp, true);
  b.s.send([note('1', 'Tiger')]);
  await until(() => b.of('finished').length);
  await a.s.setVisible(false);
  await until(() => b.s.people().length === 0);
});
