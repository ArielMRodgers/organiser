// Wi-Fi sharing for the PC: DNS-SD discovery over multicast DNS, then length-framed TCP.
// The mDNS side is a few hundred lines rather than a dependency because it only ever needs one service type.
import dgram from 'node:dgram';
import net from 'node:net';
import os from 'node:os';
import {randomBytes} from 'node:crypto';

const GROUP = '224.0.0.251', MDNS_PORT = 5353, SERVICE = '_organiser._tcp.local';
const TYPE = {A:1, PTR:12, TXT:16, SRV:33, ANY:255};
const TYPE_NAME = Object.fromEntries(Object.entries(TYPE).map(([k, v]) => [v, k]));
const TTL = 120, REFRESH_MS = 10000, EXPIRE_MS = 35000, MAX_FRAME = 64 * 1024 * 1024;

function encodeName(name){
  const parts = name.split('.').filter(Boolean).map(l => {
    const b = Buffer.from(l, 'utf8');
    return Buffer.concat([Buffer.from([Math.min(63, b.length)]), b.subarray(0, 63)]);
  });
  return Buffer.concat([...parts, Buffer.from([0])]);
}

function encodeData(r){
  if (r.type === 'PTR') return encodeName(r.data);
  if (r.type === 'A') return Buffer.from(r.data.split('.').map(Number));
  if (r.type === 'SRV'){
    const h = Buffer.alloc(6);
    h.writeUInt16BE(r.data.priority || 0, 0); h.writeUInt16BE(r.data.weight || 0, 2); h.writeUInt16BE(r.data.port, 4);
    return Buffer.concat([h, encodeName(r.data.target)]);
  }
  if (r.type === 'TXT'){
    const items = Object.entries(r.data).map(([k, v]) => {
      const b = Buffer.from(k + '=' + v, 'utf8').subarray(0, 255);
      return Buffer.concat([Buffer.from([b.length]), b]);
    });
    return items.length ? Buffer.concat(items) : Buffer.from([0]);
  }
  return Buffer.from(r.data || []);
}

export function encodePacket({response = false, questions = [], answers = []}){
  const head = Buffer.alloc(12);
  head.writeUInt16BE(response ? 0x8400 : 0, 2);
  head.writeUInt16BE(questions.length, 4);
  head.writeUInt16BE(answers.length, 6);
  const qs = questions.map(q => {
    const t = Buffer.alloc(4); t.writeUInt16BE(TYPE[q.type], 0); t.writeUInt16BE(1, 2);
    return Buffer.concat([encodeName(q.name), t]);
  });
  const rs = answers.map(r => {
    const data = encodeData(r), t = Buffer.alloc(10);
    t.writeUInt16BE(TYPE[r.type], 0); t.writeUInt16BE(1, 2); t.writeUInt32BE(r.ttl, 4); t.writeUInt16BE(data.length, 8);
    return Buffer.concat([encodeName(r.name), t, data]);
  });
  return Buffer.concat([head, ...qs, ...rs]);
}

function decodeName(buf, off){
  const labels = [];
  let pos = off, end = -1, jumps = 0;
  for (;;){
    if (pos >= buf.length) throw new Error('bad name');
    const len = buf[pos];
    if (len === 0){ pos++; break; }
    if ((len & 0xc0) === 0xc0){
      if (++jumps > 20) throw new Error('name loop');
      if (end < 0) end = pos + 2;
      pos = ((len & 0x3f) << 8) | buf[pos + 1];
      continue;
    }
    labels.push(buf.toString('utf8', pos + 1, pos + 1 + len));
    pos += 1 + len;
  }
  return {name:labels.join('.'), next:end < 0 ? pos : end};
}

export function decodePacket(buf){
  const flags = buf.readUInt16BE(2), qd = buf.readUInt16BE(4);
  const rr = buf.readUInt16BE(6) + buf.readUInt16BE(8) + buf.readUInt16BE(10);
  let off = 12;
  const questions = [], answers = [];
  for (let i = 0; i < qd; i++){
    const n = decodeName(buf, off);
    questions.push({name:n.name, type:TYPE_NAME[buf.readUInt16BE(n.next)] || buf.readUInt16BE(n.next)});
    off = n.next + 4;
  }
  for (let i = 0; i < rr; i++){
    const n = decodeName(buf, off);
    const type = buf.readUInt16BE(n.next), ttl = buf.readUInt32BE(n.next + 4), len = buf.readUInt16BE(n.next + 8);
    const start = n.next + 10, raw = buf.subarray(start, start + len);
    let data = raw;
    if (type === TYPE.PTR) data = decodeName(buf, start).name;
    else if (type === TYPE.A && len === 4) data = [...raw].join('.');
    else if (type === TYPE.SRV) data = {priority:raw.readUInt16BE(0), weight:raw.readUInt16BE(2), port:raw.readUInt16BE(4), target:decodeName(buf, start + 6).name};
    else if (type === TYPE.TXT){
      data = {};
      for (let p = 0; p < raw.length;){
        const s = raw.toString('utf8', p + 1, p + 1 + raw[p]), eq = s.indexOf('=');
        if (s) data[eq < 0 ? s : s.slice(0, eq)] = eq < 0 ? '' : s.slice(eq + 1);
        p += 1 + raw[p];
      }
    }
    answers.push({name:n.name, type:TYPE_NAME[type] || type, ttl, data});
    off = start + len;
  }
  return {response:!!(flags & 0x8000), questions, answers};
}

const ipv4s = () => Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
const lower = s => String(s).toLowerCase();

export function createLan({advert, port = 0}){
  const handlers = {};
  const emit = (ev, p) => (handlers[ev] || []).forEach(cb => cb(p));
  const short = advert.fp.slice(0, 12);
  const instance = `${advert.code}-${short}.${SERVICE}`, host = `organiser-${short}.local`;
  const peers = new Map(), conns = new Map();
  let udp = null, server = null, timer = null, sendChain = Promise.resolve(), hidden = !!advert.hidden;

  function records(ttl){
    return [
      {name:SERVICE, type:'PTR', ttl, data:instance},
      {name:instance, type:'SRV', ttl, data:{port:server.address().port, target:host}},
      {name:instance, type:'TXT', ttl, data:{fp:advert.fp, name:advert.name, code:advert.code, proto:advert.proto, app:advert.app, platform:advert.platform}},
      ...ipv4s().map(a => ({name:host, type:'A', ttl, data:a}))
    ];
  }

  // Sent once per network adapter: Windows otherwise picks one (often a virtual one) and the phone never hears it.
  function multicast(pkt){
    const sock = udp, ifaces = ipv4s();
    sendChain = sendChain.then(async () => {
      for (const iface of ifaces.length ? ifaces : [null]){
        if (!sock || sock !== udp) return;
        try {
          if (iface) sock.setMulticastInterface(iface);
          await new Promise(res => sock.send(pkt, MDNS_PORT, GROUP, () => res()));
        } catch {}
      }
    });
    return sendChain;
  }
  // Hidden: no announcements and no answers, so nobody can find us, but our own queries still find others.
  const announce = (ttl = TTL) => hidden ? Promise.resolve() : multicast(encodePacket({response:true, answers:records(ttl)}));
  const query = () => multicast(encodePacket({questions:[{name:SERVICE, type:'PTR'}]}));

  function onPacket(buf, rinfo){
    let pkt;
    try { pkt = decodePacket(buf); } catch { return; }
    if (!pkt.response){
      // Android resolves by asking for the instance's SRV and TXT (and the host's address) directly, not just the PTR.
      const ours = new Set([SERVICE, lower(instance), lower(host)]);
      if (pkt.questions.some(q => ours.has(lower(q.name)))) announce();
      return;
    }
    for (const ptr of pkt.answers.filter(r => r.type === 'PTR' && lower(r.name) === SERVICE)){
      const inst = lower(ptr.data);
      const txt = pkt.answers.find(r => r.type === 'TXT' && lower(r.name) === inst);
      const srv = pkt.answers.find(r => r.type === 'SRV' && lower(r.name) === inst);
      if (!txt || !txt.data.fp || txt.data.fp === advert.fp) continue;
      const peerId = 'lan:' + txt.data.fp;
      if (ptr.ttl === 0){ if (peers.delete(peerId)) emit('lost', {peerId, link:'lan'}); continue; }
      if (!srv) continue;
      const a = {fp:txt.data.fp, name:txt.data.name || '', code:txt.data.code || '', proto:Number(txt.data.proto), app:txt.data.app || '', platform:txt.data.platform || ''};
      const prev = peers.get(peerId), key = JSON.stringify(a);
      peers.set(peerId, {host:rinfo.address, port:srv.data.port, seen:Date.now(), key});
      if (!prev || prev.key !== key) emit('found', {peerId, link:'lan', advert:a});
    }
  }

  function wire(sock, link = 'lan'){
    const connId = 'tcp-' + randomBytes(6).toString('hex');
    let chunks = [], have = 0, need = -1, closed = false;
    conns.set(connId, sock);
    sock.setNoDelay(true);
    const take = n => {
      const all = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, have);
      const out = all.subarray(0, n), rest = all.subarray(n);
      chunks = rest.length ? [rest] : []; have = rest.length;
      return out;
    };
    sock.on('data', d => {
      chunks.push(d); have += d.length;
      for (;;){
        if (need < 0){
          if (have < 4) return;
          need = take(4).readUInt32BE(0);
          if (need > MAX_FRAME){ sock.destroy(); return; }
        }
        if (have < need) return;
        const frame = take(need);
        need = -1;
        emit('data', {connId, bytes:new Uint8Array(frame.buffer, frame.byteOffset, frame.length)});
      }
    });
    sock.on('error', () => {});
    sock.on('close', () => {
      if (closed) return;
      closed = true; conns.delete(connId);
      emit('closed', {connId});
    });
    return connId;
  }

  return {
    on(ev, cb){ (handlers[ev] = handlers[ev] || []).push(cb); },
    async start(a){
      if (udp) return;
      hidden = !!(a ? a.hidden : advert.hidden);
      server = net.createServer(sock => emit('incoming', {connId:wire(sock), link:'lan'}));
      await new Promise((res, rej) => { server.once('error', rej); server.listen(port, () => res()); });
      udp = dgram.createSocket({type:'udp4', reuseAddr:true});
      udp.on('message', onPacket);
      udp.on('error', () => {});
      await new Promise((res, rej) => { udp.once('error', rej); udp.bind(MDNS_PORT, () => res()); });
      for (const iface of ipv4s()){ try { udp.addMembership(GROUP, iface); } catch {} }
      if (!ipv4s().length){ try { udp.addMembership(GROUP); } catch {} }
      udp.setMulticastLoopback(true);
      udp.setMulticastTTL(255);
      await announce(); await query();
      timer = setInterval(() => {
        query(); announce();
        for (const [peerId, p] of peers) if (Date.now() - p.seen > EXPIRE_MS){ peers.delete(peerId); emit('lost', {peerId, link:'lan'}); }
      }, REFRESH_MS);
    },
    // Stops being findable and accepting new connections; connections already open carry on.
    async stop(){
      if (!udp) return;
      clearInterval(timer);
      await announce(0).catch(() => {});
      const u = udp, s = server;
      udp = null; server = null;
      try { u.close(); } catch {}
      // close() stops new connections at once; its callback would wait for every open one to finish, so don't await it.
      s.close();
      for (const peerId of peers.keys()) emit('lost', {peerId, link:'lan'});
      peers.clear();
    },
    async connect(peerId){
      const p = peers.get(peerId);
      if (!p) throw new Error('That person is no longer on Wi-Fi');
      const sock = net.connect({host:p.host, port:p.port});
      await new Promise((res, rej) => {
        const t = setTimeout(() => { sock.destroy(); rej(new Error('Could not reach them over Wi-Fi')); }, 8000);
        sock.once('connect', () => { clearTimeout(t); res(); });
        sock.once('error', e => { clearTimeout(t); rej(e); });
      });
      return wire(sock);
    },
    send(connId, bytes){
      const sock = conns.get(connId);
      if (!sock) return Promise.reject(new Error('closed'));
      const head = Buffer.alloc(4); head.writeUInt32BE(bytes.length, 0);
      sock.write(head);
      return new Promise((res, rej) => sock.write(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length), e => e ? rej(e) : res()));
    },
    async close(connId){
      const sock = conns.get(connId);
      if (!sock) return;
      await new Promise(res => { sock.once('close', res); sock.end(); setTimeout(() => sock.destroy(), 2000); });
    }
  };
}
