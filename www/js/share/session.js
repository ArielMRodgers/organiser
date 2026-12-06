import { PROTOCOL, encode, decode, toB64, fromB64 } from './protocol.js';
import { sessionKey, seal, open, fingerprint, codeFromFingerprint } from './crypto.js';
import { noteHash } from '../review.js';

const PREFERENCE = ['nearby-wifi', 'lan', 'nearby', 'ble'];
const DEFAULT_SPEED = {'nearby-wifi':2e6, lan:4e6, nearby:60e3, ble:15e3};
const linkName = l => l.link === 'nearby' && l.wifi ? 'nearby-wifi' : l.link;

function semverCmp(a, b){
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++){ const d = (pa[i] || 0) - (pb[i] || 0); if (d) return Math.sign(d); }
  return 0;
}

export function createShareSession({transport, identity, name, appVersion, platform, onEvent, liveItems = () => [], isRefused = () => false, protocol = PROTOCOL, now = Date.now, idleMs = 45000}){
  const peers = new Map(), conns = new Map(), transfers = new Map(), speed = {};
  let sharing = false, visible = true, lastBackground, watchdog = null;
  const emit = e => onEvent && onEvent(e);
  const label = p => p.name + ' ' + p.code;
  const me = () => name + ' ' + identity.code;
  const newId = () => now().toString(36) + Math.random().toString(36).slice(2, 8);

  function peer(fp){
    if (!peers.has(fp)) peers.set(fp, {fp, name:'', code:'', app:'', proto:protocol, links:[], nominated:false, chosen:null, conn:null});
    return peers.get(fp);
  }
  const best = p => [...p.links].sort((a, b) => PREFERENCE.indexOf(linkName(a)) - PREFERENCE.indexOf(linkName(b)))[0];
  const linkFor = p => p.links.find(l => l.link === p.chosen) || best(p);

  function people(){
    return [...peers.values()].filter(p => p.links.length || p.conn).map(p => {
      const cmp = p.app ? semverCmp(p.app, appVersion) : 0;
      const b = best(p);
      return {fp:p.fp, name:p.name, code:p.code, links:p.links.map(l => ({link:l.link, wifi:!!l.wifi})), best:b ? linkName(b) : null,
        chosen:p.chosen, nominated:p.nominated, needsUpdate:cmp > 0 ? 'me' : cmp < 0 ? 'them' : null, blocked:p.proto !== protocol};
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  function updateBackground(){
    const running = [...transfers.values()].find(t => !t.finished && t.state === 'sending');
    let text = null;
    if (running){
      const p = peer(running.fp), left = Math.max(1, Math.round(secondsLeft(running) / 60));
      text = 'Organiser: ' + (running.dir === 'out' ? 'sending to ' : 'receiving from ') + label(p) + ', ' + left + ' min left';
    }
    if (text !== lastBackground){ lastBackground = text; transport.background(text).catch(() => {}); }
    watch();
  }

  // A phone walking out of range sends no goodbye, so a transfer that hears nothing for idleMs is ended here.
  function watch(){
    const busy = [...transfers.values()].some(t => !t.finished && t.state === 'sending');
    if (busy && !watchdog) watchdog = setInterval(checkIdle, Math.min(5000, Math.max(20, idleMs / 3)));
    if (!busy && watchdog){ clearInterval(watchdog); watchdog = null; }
  }
  function checkIdle(){
    for (const t of transfers.values()){
      if (t.finished || t.state !== 'sending' || now() - t.seen <= idleMs) continue;
      const id = t.conn.id;
      transport.close(id).catch(() => {});
      onClosed(id);
    }
    watch();
  }

  function secondsLeft(t){
    const p = peer(t.fp), l = linkFor(p), rate = (l && speed[linkName(l)]) || DEFAULT_SPEED[l ? linkName(l) : 'lan'];
    return Math.max(0, (t.totalBytes - t.doneBytes) / rate);
  }

  async function sendMsg(conn, msg, binary){
    await conn.ready;
    await transport.send(conn.id, await seal(conn.key, encode(msg, binary)));
  }

  function setupConn(id, link, expectFp = null){
    const conn = {id, link, key:null, fp:null, expectFp, chain:Promise.resolve()};
    conn.ready = new Promise((res, rej) => { conn.resolve = res; conn.reject = rej; });
    conn.ready.catch(() => {});
    conns.set(id, conn);
    transport.send(id, encode({type:'hello', protocol, app:appVersion, name, platform, publicKey:toB64(identity.publicRaw),
      canSendApk:platform === 'android'})).catch(() => {});
    return conn;
  }

  async function handleHello(conn, msg){
    if (conn.fp || typeof msg.publicKey !== 'string') return;
    const raw = fromB64(msg.publicKey), fp = await fingerprint(raw);
    // A line opened to a nominated person must be answered by that person's key; anyone can copy an advert.
    if (conn.expectFp && fp !== conn.expectFp){
      const p = peers.get(conn.expectFp);
      if (p){
        p.links = p.links.filter(l => l.peerId !== conn.peerId);
        if (p.conn === conn) p.conn = null;
      }
      conn.reject(new Error('Someone else answered'));
      transport.close(conn.id).catch(() => {});
      onClosed(conn.id);
      return;
    }
    conn.key = await sessionKey(identity, raw);
    conn.fp = fp;
    const p = peer(fp);
    Object.assign(p, {name:String(msg.name || '').slice(0, 60), code:codeFromFingerprint(fp), app:String(msg.app || ''), proto:msg.protocol,
      platform:String(msg.platform || ''), canSendApk:!!msg.canSendApk, verified:true});
    if (!p.conn) p.conn = conn;
    if (semverCmp(msg.app, appVersion) > 0) emit({type:'update', fp, version:msg.app, canSendApk:!!msg.canSendApk && platform === 'android'});
    conn.resolve();
    emit({type:'people'});
  }

  async function handle(conn, bytes){
    if (!conn.key){
      const {msg} = decode(bytes);
      if (msg.type === 'hello') await handleHello(conn, msg);
      return;
    }
    const {msg, binary} = decode(await open(conn.key, bytes));
    const t = transfers.get(msg.transferId);
    // Every message must fit the transfer's state and arrive on that transfer's own line; anything else is dropped.
    const mine = t && t.conn === conn && !t.finished;
    const outOffered = mine && t.dir === 'out' && t.state === 'offered';
    const inSending = mine && t.dir === 'in' && t.state === 'sending';
    switch (msg.type){
      // Someone refused is told no straight away and never reaches the prompt.
      case 'offer': return !t && Array.isArray(msg.manifest) && (isRefused(conn.fp) ? sendMsg(conn, {type:'decline', transferId:msg.transferId}) : onOffer(conn, msg));
      // Not awaited: the send loop waits for acks, which arrive on this same message queue.
      case 'accept': if (outOffered) runSend(t, new Set(Array.isArray(msg.skip) ? msg.skip : [])); return;
      case 'decline': return outOffered && finish(t, {declined:true});
      case 'note': return inSending && msg.item && typeof msg.item === 'object' && onNote(t, msg);
      case 'ack': return mine && t.dir === 'out' && t.acks && msg.id === t.inFlight && t.acks(msg);
      case 'done': return inSending && onDone(t);
      case 'update-request': return !isRefused(conn.fp) && sendApk(conn);
      case 'apk': {
        const p = peer(conn.fp);
        if (!p.updateAsked) return;
        p.updateAsked = false;
        return emit({type:'apk', fp:conn.fp, version:msg.version, bytes:binary});
      }
    }
  }

  async function onOffer(conn, msg){
    const live = new Set(await Promise.all(liveItems().map(noteHash)));
    const skip = msg.manifest.filter(m => live.has(m.hash)).map(m => m.id);
    const keep = msg.manifest.filter(m => !skip.includes(m.id));
    const t = {id:msg.transferId, fp:conn.fp, conn, dir:'in', state:'offered', items:[], colors:msg.colors || {}, skip,
      total:keep.length, totalBytes:keep.reduce((n, m) => n + m.size, 0), doneBytes:0};
    transfers.set(t.id, t);
    emit({type:'offer', transferId:t.id, fp:conn.fp, from:label(peer(conn.fp)), count:msg.manifest.length, bytes:msg.totalBytes, identical:skip.length});
  }

  async function respond(transferId, accept){
    const t = transfers.get(transferId);
    if (!t || t.dir !== 'in' || t.state !== 'offered') return;
    if (!accept){ t.state = 'declined'; t.finished = true; await sendMsg(t.conn, {type:'decline', transferId}); return; }
    t.state = 'sending';
    t.seen = now();
    updateBackground();
    await sendMsg(t.conn, {type:'accept', transferId, skip:t.skip});
    if (!t.total) onDone(t);
  }

  function onNote(t, msg){
    t.seen = now();
    t.items.push(msg.item);
    t.doneBytes += Number(msg.size) || 0;
    sendMsg(t.conn, {type:'ack', transferId:t.id, id:msg.item.id, size:msg.size}).catch(() => {});
    emit({type:'progress', transferId:t.id, fp:t.fp, direction:'in', done:t.items.length, total:t.total, secondsLeft:secondsLeft(t)});
    updateBackground();
  }

  function onDone(t){
    if (t.finished) return;
    if (t.items.length) emit({type:'received', transferId:t.id, items:t.items, from:label(peer(t.fp)), colors:t.colors});
    finish(t, {});
  }

  function finish(t, extra){
    if (t.finished) return;
    t.finished = true;
    const received = t.dir === 'in' ? t.items.length : t.acked || 0;
    emit({type:'finished', transferId:t.id, fp:t.fp, direction:t.dir, received, total:t.total, identical:t.skip ? t.skip.length : 0, ...extra});
    updateBackground();
    if (!sharing) closeIdle();
  }

  async function runSend(t, skip){
    t.state = 'sending';
    t.skip = [...skip];
    const todo = t.payload.filter(x => !skip.has(x.item.id));
    t.total = todo.length;
    t.totalBytes = todo.reduce((n, x) => n + x.size, 0);
    t.acked = 0;
    t.seen = now();
    updateBackground();
    const started = now();
    for (const x of todo){
      if (t.finished) return;
      const acked = new Promise(res => { t.acks = res; });
      t.inFlight = x.item.id;
      try { await sendMsg(t.conn, {type:'note', transferId:t.id, item:x.item, size:x.size}); } catch(e){ return finish(t, {stopped:true}); }
      await acked;
      if (t.finished) return;
      t.seen = now();
      t.acked++; t.doneBytes += x.size;
      const secs = Math.max(0.001, (now() - started) / 1000);
      speed[linkName(linkFor(peer(t.fp)) || {link:t.conn.link})] = t.doneBytes / secs;
      emit({type:'progress', transferId:t.id, fp:t.fp, direction:'out', done:t.acked, total:t.total, secondsLeft:secondsLeft(t)});
      updateBackground();
    }
    await sendMsg(t.conn, {type:'done', transferId:t.id}).catch(() => {});
    finish(t, {});
  }

  async function connectTo(p){
    if (p.conn) return p.conn;
    const l = linkFor(p);
    if (!l) throw new Error('No link to ' + label(p));
    const id = await transport.connect(l.peerId, l.link);
    const conn = conns.get(id) || setupConn(id, l.link, p.fp);
    conn.peerId = l.peerId;
    p.conn = conn;
    return conn;
  }

  async function sendApk(conn){
    const bytes = await transport.ownApk();
    if (bytes) await sendMsg(conn, {type:'apk', version:appVersion}, bytes);
  }

  function closeIdle(){
    for (const c of conns.values()){
      const busy = [...transfers.values()].some(t => t.conn === c && !t.finished);
      if (!busy){ transport.close(c.id).catch(() => {}); }
    }
  }

  function onClosed(id){
    const conn = conns.get(id);
    if (!conn) return;
    conns.delete(id);
    if (conn.fp){ const p = peer(conn.fp); if (p.conn === conn) p.conn = null; }
    for (const t of transfers.values()){
      if (t.conn !== conn || t.finished) continue;
      if (t.acks) t.acks();
      if (t.dir === 'in' && t.state === 'sending'){
        if (t.items.length) emit({type:'received', transferId:t.id, items:t.items, from:label(peer(t.fp)), colors:t.colors});
        finish(t, {stopped:true});
      } else finish(t, {stopped:t.state === 'sending' || t.state === 'offered', declined:false});
    }
    emit({type:'people'});
  }

  transport.on('found', ({peerId, link, advert, wifi}) => {
    if (!advert || advert.fp === identity.fp) return;
    const code = codeFromFingerprint(advert.fp);
    if (!code) return;
    const p = peer(advert.fp);
    // What a hello proved isn't overwritten by an advert, which anyone could send.
    if (!p.verified) Object.assign(p, {name:String(advert.name || '').slice(0, 60), app:String(advert.app || ''), proto:advert.proto, platform:String(advert.platform || '')});
    p.code = code;
    p.links = p.links.filter(l => l.link !== link).concat({link, peerId, wifi:!!wifi});
    emit({type:'people'});
  });
  transport.on('lost', ({peerId, link}) => {
    for (const p of peers.values()) p.links = p.links.filter(l => !(l.link === link && l.peerId === peerId));
    emit({type:'people'});
  });
  transport.on('incoming', ({connId, link}) => { if (!conns.has(connId)) setupConn(connId, link); });
  transport.on('data', ({connId, bytes}) => {
    const conn = conns.get(connId);
    if (conn) conn.chain = conn.chain.then(() => handle(conn, bytes)).catch(() => {});
  });
  transport.on('closed', ({connId}) => onClosed(connId));

  return {
    async start(){
      sharing = true;
      await transport.start({fp:identity.fp, name, code:identity.code, proto:protocol, app:appVersion, platform, hidden:!visible});
    },
    visible: () => visible,
    // Hidden: still finding others and able to send, but not announcing ourselves. The links only take this at start,
    // so a running share restarts; open connections carry on.
    async setVisible(on){
      visible = !!on;
      if (!sharing) return;
      await transport.stop();
      // Someone already connected would otherwise keep seeing us; a transfer in progress is left to finish.
      if (!visible) closeIdle();
      await this.start();
    },
    async stopSharing(){
      sharing = false;
      peers.forEach(p => { p.nominated = false; });
      await transport.stop();
      closeIdle();
      emit({type:'people'});
    },
    people,
    me,
    nominate(fp, on){
      const p = peers.get(fp);
      if (!p) return;
      p.nominated = on;
      if (on) connectTo(p).catch(() => {});
      emit({type:'people'});
    },
    chooseLink(fp, link){ const p = peers.get(fp); if (p){ p.chosen = link; emit({type:'people'}); } },
    estimate(fp, bytes){
      const p = peers.get(fp), l = p && linkFor(p), k = l ? linkName(l) : 'lan';
      return bytes / (speed[k] || DEFAULT_SPEED[k]);
    },
    async send(items, colors){
      const enc = new TextEncoder();
      const payload = await Promise.all(items.map(async item => ({item, size:enc.encode(JSON.stringify(item)).length, hash:await noteHash(item)})));
      const totalBytes = payload.reduce((n, x) => n + x.size, 0);
      for (const p of peers.values()){
        if (!p.nominated || p.proto !== protocol) continue;
        const t = {id:newId(), fp:p.fp, dir:'out', state:'offered', payload, total:payload.length, totalBytes, doneBytes:0};
        transfers.set(t.id, t);
        connectTo(p).then(conn => {
          t.conn = conn;
          return sendMsg(conn, {type:'offer', transferId:t.id, manifest:payload.map(x => ({id:x.item.id, hash:x.hash, size:x.size})), totalBytes, colors});
        }).catch(() => finish(t, {stopped:true}));
        emit({type:'waiting', transferId:t.id, fp:p.fp, to:label(p)});
      }
    },
    respond,
    async requestUpdate(fp){
      const p = peers.get(fp);
      if (!p) return;
      p.updateAsked = true;
      await sendMsg(await connectTo(p), {type:'update-request'});
    },
    transfersRunning(){ return [...transfers.values()].some(t => !t.finished && t.state === 'sending'); }
  };
}
