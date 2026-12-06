// Preview-only transport: every browser tab on this origin acts as a separate device on a pretend local network.
export function createBroadcastTransport(){
  const me = Math.random().toString(36).slice(2, 10);
  const ch = new BroadcastChannel('organiser-share');
  const handlers = {}, peerOf = new Map();
  let advert = null;
  const emit = (ev, p) => (handlers[ev] || []).forEach(cb => cb(p));
  const post = m => ch.postMessage({...m, from:me});
  ch.onmessage = ({data:m}) => {
    if (m.from === me || (m.to && m.to !== me)) return;
    // A hidden tab answers nobody, but still hears the others.
    if (m.t === 'query' && advert && !advert.hidden) post({t:'advert', advert, to:m.from, reply:false});
    else if (m.t === 'advert' && advert){ emit('found', {peerId:m.from, link:'lan', advert:m.advert}); if (m.reply !== false && !advert.hidden) post({t:'advert', advert, to:m.from, reply:false}); }
    else if (m.t === 'bye') emit('lost', {peerId:m.from, link:'lan'});
    else if (m.t === 'connect'){ peerOf.set(m.connId, m.from); emit('incoming', {connId:m.connId, link:'lan'}); }
    else if (m.t === 'data' && peerOf.has(m.connId)) emit('data', {connId:m.connId, bytes:new Uint8Array(m.bytes)});
    else if (m.t === 'close' && peerOf.delete(m.connId)) emit('closed', {connId:m.connId});
  };
  const off = {ok:false, reason:'Not available in the browser'};
  return {
    on(ev, cb){ (handlers[ev] = handlers[ev] || []).push(cb); },
    async links(){ return {nearby:off, lan:{ok:true}, ble:off}; },
    async prepare(){},
    async start(a){ advert = a; post(a.hidden ? {t:'query'} : {t:'advert', advert}); },
    async stop(){ advert = null; post({t:'bye'}); },
    async connect(peerId){
      const connId = me + '-' + Math.random().toString(36).slice(2, 8);
      peerOf.set(connId, peerId);
      post({t:'connect', to:peerId, connId});
      return connId;
    },
    async send(connId, bytes){
      if (!peerOf.has(connId)) throw new Error('closed');
      post({t:'data', to:peerOf.get(connId), connId, bytes});
    },
    async close(connId){
      const to = peerOf.get(connId);
      if (!peerOf.delete(connId)) return;
      post({t:'close', to, connId});
      emit('closed', {connId});
    },
    async background(){},
    async ownApk(){ return null; },
    async installApk(){}
  };
}
