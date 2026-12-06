// An in-memory network: each device gets a transport with the same shape as platform.share.
export function createFakeNetwork(){
  const devices = new Map(), conns = new Map(), stalled = new Set();
  let next = 0;
  const later = fn => setTimeout(fn, 0);
  const net = {
    device(id, {links = ['lan']} = {}){
      const handlers = {}, t = {
        id, started:false, advert:null, backgroundCalls:[], linkTypes:links,
        emit(ev, payload){ (handlers[ev] || []).forEach(cb => cb(payload)); },
        on(ev, cb){ (handlers[ev] = handlers[ev] || []).push(cb); },
        async links(){ return {nearby:{ok:false, reason:'fake'}, lan:{ok:true}, ble:{ok:false, reason:'fake'}}; },
        async prepare(){},
        async start(advert){
          t.started = true; t.advert = advert;
          // A hidden device still finds others but doesn't announce itself.
          for (const o of devices.values()) if (o !== t && o.started){
            if (!o.advert.hidden) o.linkTypes.forEach(link => t.emit('found', {peerId:o.id, link, advert:o.advert}));
            if (!advert.hidden) t.linkTypes.forEach(link => o.emit('found', {peerId:id, link, advert}));
          }
        },
        async stop(){
          t.started = false;
          for (const o of devices.values()) if (o !== t) t.linkTypes.forEach(link => o.emit('lost', {peerId:id, link}));
        },
        async connect(peerId, link){
          const other = devices.get(peerId);
          const a = 'c' + (next++), b = 'c' + (next++);
          conns.set(a, {owner:t, peer:b}); conns.set(b, {owner:other, peer:a});
          later(() => other.emit('incoming', {connId:b, link}));
          return a;
        },
        async send(connId, bytes){
          const c = conns.get(connId);
          if (!c) throw new Error('closed');
          if (stalled.has(connId)) return;
          const p = conns.get(c.peer);
          later(() => { if (conns.has(c.peer)) p.owner.emit('data', {connId:c.peer, bytes:bytes.slice()}); });
        },
        async close(connId){ net.drop(connId); },
        async background(text){ t.backgroundCalls.push(text); },
        async ownApk(){ return new Uint8Array([1, 2, 3]); },
        async installApk(){}
      };
      devices.set(id, t);
      return t;
    },
    drop(connId){
      const c = conns.get(connId);
      if (!c) return;
      const p = conns.get(c.peer);
      conns.delete(connId); conns.delete(c.peer);
      later(() => { c.owner.emit('closed', {connId}); if (p) p.owner.emit('closed', {connId:c.peer}); });
    },
    connIds(owner){ return [...conns.keys()].filter(id => !owner || conns.get(id).owner === owner); },
    // Like walking out of range: nothing arrives any more, and nobody is told the line is gone.
    stall(){ conns.forEach((_, id) => stalled.add(id)); }
  };
  return net;
}
