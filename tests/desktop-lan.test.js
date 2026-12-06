import test from 'node:test';
import assert from 'node:assert/strict';
import {createLan, encodePacket, decodePacket} from '../desktop/lan.js';

const advert = (fp, name) => ({fp, name, code:'QX4', proto:1, app:'2.0.0', platform:'desktop'});
const waitFor = (lan, ev, pred = () => true, ms = 3000) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('timed out waiting for ' + ev)), ms);
  lan.on(ev, p => { if (pred(p)){ clearTimeout(t); res(p); } });
});

test('mDNS packets round-trip, including compressed names', () => {
  const pkt = encodePacket({response:true, answers:[
    {name:'_organiser._tcp.local', type:'PTR', ttl:120, data:'abc._organiser._tcp.local'},
    {name:'abc._organiser._tcp.local', type:'TXT', ttl:120, data:{fp:'f1', name:'Sam Lee'}},
    {name:'abc._organiser._tcp.local', type:'SRV', ttl:120, data:{port:4321, target:'host.local'}}
  ]});
  const d = decodePacket(pkt);
  assert.equal(d.response, true);
  assert.equal(d.answers[0].data, 'abc._organiser._tcp.local');
  assert.deepEqual(d.answers[1].data, {fp:'f1', name:'Sam Lee'});
  assert.equal(d.answers[2].data.port, 4321);
  // A pointer back to offset 12 (the first name) as another responder would write it.
  const head = Buffer.from([0,0,0x84,0,0,0,0,2,0,0,0,0]);
  const first = Buffer.concat([Buffer.from([3]), Buffer.from('foo'), Buffer.from([5]), Buffer.from('local'), Buffer.from([0]), Buffer.from([0,1,0,1,0,0,0,10,0,4,10,0,0,1])]);
  const second = Buffer.concat([Buffer.from([0xc0, 12]), Buffer.from([0,1,0,1,0,0,0,10,0,4,10,0,0,2])]);
  const c = decodePacket(Buffer.concat([head, first, second]));
  assert.equal(c.answers[1].name, 'foo.local');
  assert.equal(c.answers[1].data, '10.0.0.2');
});

test('two LAN instances find each other, connect and move 5 MB intact', async () => {
  const a = createLan({advert:advert('aaaa1111', 'Ariel')});
  const b = createLan({advert:advert('bbbb2222', 'Sam')});
  try {
    const foundByA = waitFor(a, 'found', p => p.advert.fp === 'bbbb2222');
    await a.start(); await b.start();
    const found = await foundByA;
    assert.equal(found.advert.name, 'Sam');
    assert.equal(found.link, 'lan');

    const incoming = waitFor(b, 'incoming');
    const connId = await a.connect(found.peerId);
    const {connId:bConn} = await incoming;

    const big = new Uint8Array(5 * 1024 * 1024);
    for (let i = 0; i < big.length; i++) big[i] = (i * 31) & 255;
    const got = waitFor(b, 'data', p => p.connId === bConn, 10000);
    await a.send(connId, big);
    const {bytes} = await got;
    assert.equal(bytes.length, big.length);
    assert.ok(Buffer.from(bytes).equals(Buffer.from(big)));

    const back = waitFor(a, 'data', p => p.connId === connId);
    await b.send(bConn, new TextEncoder().encode('hi'));
    assert.equal(new TextDecoder().decode((await back).bytes), 'hi');

    const closed = waitFor(b, 'closed', p => p.connId === bConn);
    await a.close(connId);
    await closed;
  } finally {
    await a.stop(); await b.stop();
  }
});

test('a frame announcing more than the cap closes the connection', async () => {
  const a = createLan({advert:advert('cccc3333', 'Ariel')});
  const b = createLan({advert:advert('dddd4444', 'Sam')});
  try {
    const foundByA = waitFor(a, 'found', p => p.advert.fp === 'dddd4444');
    await a.start(); await b.start();
    const found = await foundByA;
    const incoming = waitFor(b, 'incoming');
    const connId = await a.connect(found.peerId);
    const {connId:bConn} = await incoming;
    const closed = waitFor(b, 'closed', p => p.connId === bConn);
    a.send(connId, new Uint8Array(70 * 1024 * 1024)).catch(() => {});
    await closed;
  } finally { await a.stop(); await b.stop(); }
});

test('a hidden instance finds others and connects to them, but is never found', async () => {
  const a = createLan({advert:{...advert('eeee5555', 'Ariel'), hidden:true}});
  const b = createLan({advert:advert('ffff6666', 'Sam')});
  const seenByB = [];
  b.on('found', p => seenByB.push(p.advert.fp));
  try {
    const foundByA = waitFor(a, 'found', p => p.advert.fp === 'ffff6666');
    await a.start({...advert('eeee5555', 'Ariel'), hidden:true}); await b.start();
    const found = await foundByA;
    const incoming = waitFor(b, 'incoming');
    const connId = await a.connect(found.peerId);
    await incoming;
    await new Promise(r => setTimeout(r, 1500));
    assert.ok(!seenByB.includes('eeee5555'));
    await a.close(connId);
  } finally { await a.stop(); await b.stop(); }
});
