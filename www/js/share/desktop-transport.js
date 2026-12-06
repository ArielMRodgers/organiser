// The PC's links: Wi-Fi through the main process (desktop/lan.js), and Bluetooth with the PC as the central
// talking to a phone that serves the share GATT service.
export const SHARE_SERVICE_UUID = 'a7e3c1f0-5b2d-4e8a-9c61-0f2b7d4e9a10';
export const RX_UUID = 'a7e3c1f0-5b2d-4e8a-9c61-0f2b7d4e9a11';
export const TX_UUID = 'a7e3c1f0-5b2d-4e8a-9c61-0f2b7d4e9a12';
export const INFO_UUID = 'a7e3c1f0-5b2d-4e8a-9c61-0f2b7d4e9a13';
const CHUNK = 180, SCAN_MS = 10000;

// Reassembles 4-byte length-prefixed messages from chunks of any size. Each message's buffer is allocated once,
// because a big note arrives as tens of thousands of 180-byte notifications.
export const MAX_FRAME = 64 * 1024 * 1024;
export function createFramer(onMessage, onOverflow = () => {}){
  const head = new Uint8Array(4);
  let headLen = 0, msg = null, filled = 0;
  return bytes => {
    let i = 0;
    while (i < bytes.length){
      if (!msg){
        const n = Math.min(4 - headLen, bytes.length - i);
        head.set(bytes.subarray(i, i + n), headLen); headLen += n; i += n;
        if (headLen < 4) return;
        const len = new DataView(head.buffer).getUint32(0);
        headLen = 0;
        // The largest real message is the app itself; a bigger claim is a broken or hostile peer.
        if (len > MAX_FRAME){ onOverflow(); return; }
        msg = new Uint8Array(len); filled = 0;
      }
      const n = Math.min(msg.length - filled, bytes.length - i);
      msg.set(bytes.subarray(i, i + n), filled); filled += n; i += n;
      if (filled === msg.length){ const done = msg; msg = null; onMessage(done); }
    }
  };
}

export function frameChunks(bytes, size = CHUNK){
  const all = new Uint8Array(4 + bytes.length);
  new DataView(all.buffer).setUint32(0, bytes.length);
  all.set(bytes, 4);
  const out = [];
  for (let i = 0; i < all.length; i += size) out.push(all.subarray(i, i + size));
  return out;
}

export function createDesktopTransport(desk){
  const handlers = {};
  const emit = (ev, p) => (handlers[ev] || []).forEach(cb => cb(p));
  desk.lan.onEvent((ev, p) => emit(ev, p));

  const bt = navigator.bluetooth;
  const devices = new Map(), bleConns = new Map();
  let scanTimer = null, scanning = false, sharing = false;

  async function bleAvailable(){
    if (!bt) return false;
    try { return await bt.getAvailability(); } catch { return true; }
  }

  async function openBle(entry){
    const service = await entry.device.gatt.getPrimaryService(SHARE_SERVICE_UUID);
    const rx = await service.getCharacteristic(RX_UUID), tx = await service.getCharacteristic(TX_UUID);
    const connId = 'ble-' + entry.device.id;
    let dead = false;
    const feed = createFramer(bytes => { if (!dead) emit('data', {connId, bytes}); }, () => { dead = true; closeBle(connId); });
    const onValue = e => { const v = e.target.value; feed(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)); };
    tx.addEventListener('characteristicvaluechanged', onValue);
    await tx.startNotifications();
    bleConns.set(connId, {entry, rx, tx, onValue, chain:Promise.resolve()});
    entry.connId = connId;
    return connId;
  }

  async function closeBle(connId){
    const c = bleConns.get(connId);
    if (!c) return;
    bleConns.delete(connId);
    c.entry.connId = null;
    c.tx.removeEventListener('characteristicvaluechanged', c.onValue);
    try { c.entry.device.gatt.disconnect(); } catch {}
    emit('closed', {connId});
  }

  function dropBle(id){
    const entry = devices.get(id);
    if (!entry) return;
    devices.delete(id);
    if (entry.connId && bleConns.delete(entry.connId)) emit('closed', {connId:entry.connId});
    emit('lost', {peerId:'ble:' + id, link:'ble'});
  }

  // Called by the main process with a user gesture, which Web Bluetooth requires before it will scan.
  window.__organiserBleScan = async () => {
    let device;
    try { device = await bt.requestDevice({filters:[{services:[SHARE_SERVICE_UUID]}]}); } catch { return; }
    if (devices.has(device.id)) return device.id;
    const entry = {device, connId:null};
    devices.set(device.id, entry);
    device.addEventListener('gattserverdisconnected', () => dropBle(device.id));
    try {
      await device.gatt.connect();
      const service = await device.gatt.getPrimaryService(SHARE_SERVICE_UUID);
      const info = await (await service.getCharacteristic(INFO_UUID)).readValue();
      const advert = JSON.parse(new TextDecoder().decode(info));
      emit('found', {peerId:'ble:' + device.id, link:'ble', advert});
      // The phone can't reach out to the PC over Bluetooth, so the PC opens the line straight away; that is
      // how the phone learns the PC is there.
      emit('incoming', {connId:await openBle(entry), link:'ble'});
      return device.id;
    } catch {
      devices.delete(device.id);
      try { device.gatt.disconnect(); } catch {}
    }
  };

  async function scan(){
    if (scanning || !sharing) return;
    scanning = true;
    try { await desk.ble.scan([...devices.keys()]); } catch {} finally { scanning = false; }
  }

  return {
    on(ev, cb){ (handlers[ev] = handlers[ev] || []).push(cb); },
    async links(){
      const ble = await bleAvailable();
      return {
        lan:{ok:true},
        nearby:{ok:false, reason:'Phone to phone only'},
        ble:ble ? {ok:true} : {ok:false, reason:'Bluetooth is off or this PC has none'}
      };
    },
    async prepare(){},
    async start(advert){
      sharing = true;
      await desk.lan.start(advert);
      if (await bleAvailable()){ scan(); scanTimer = setInterval(scan, SCAN_MS); }
    },
    async stop(){
      sharing = false;
      clearInterval(scanTimer);
      await desk.lan.stop();
    },
    async connect(peerId, link){
      if (link !== 'ble') return desk.lan.connect(peerId);
      const entry = devices.get(peerId.slice(4));
      if (!entry) throw new Error('That person is no longer in Bluetooth range');
      if (entry.connId && bleConns.has(entry.connId)) return entry.connId;
      if (!entry.device.gatt.connected) await entry.device.gatt.connect();
      return openBle(entry);
    },
    send(connId, bytes){
      const c = bleConns.get(connId);
      if (!c) return desk.lan.send(connId, bytes);
      c.chain = c.chain.catch(() => {}).then(async () => {
        for (const chunk of frameChunks(bytes)) await c.rx.writeValueWithResponse(chunk);
      });
      return c.chain;
    },
    close(connId){
      return bleConns.has(connId) ? closeBle(connId) : desk.lan.close(connId);
    },
    // Minimising the PC app doesn't stop sharing, and Windows has no notification for it.
    async background(){},
    async ownApk(){ return null; },
    async installApk(){ throw new Error('Updates on the PC come from the download page'); }
  };
}
