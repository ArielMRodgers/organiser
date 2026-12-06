import { toB64, fromB64 } from './protocol.js';

// The phone's links (Nearby, Wi-Fi, Bluetooth) live in the LocalShare Android plugin; bytes cross the bridge as base64.
export function createNativeTransport(plugin){
  const handlers = {};
  const emit = (ev, p) => (handlers[ev] || []).forEach(cb => cb(p));
  ['found', 'lost', 'incoming', 'closed', 'links'].forEach(ev => plugin.addListener(ev, p => emit(ev, p)));
  plugin.addListener('data', p => emit('data', {connId:p.connId, bytes:fromB64(p.data)}));
  return {
    on(ev, cb){ (handlers[ev] = handlers[ev] || []).push(cb); },
    links: () => plugin.links(),
    prepare: () => plugin.prepare(),
    start: advert => plugin.start({advert}),
    stop: () => plugin.stop(),
    connect: async (peerId, link) => (await plugin.connect({peerId, link})).connId,
    send: (connId, bytes) => plugin.send({connId, data:toB64(bytes)}),
    close: connId => plugin.close({connId}),
    background: text => plugin.background({text}),
    async ownApk(){
      const r = await plugin.ownApk();
      return r && r.data ? fromB64(r.data) : null;
    },
    installApk: bytes => plugin.installApk({data:toB64(bytes)})
  };
}
