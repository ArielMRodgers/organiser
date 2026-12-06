import { createFileStore } from './storage.js';
import { normalize, parse } from './data.js';
import { createWakeLock } from './wakelock.js';
import { createBroadcastTransport } from './share/browser-transport.js';
import { createDesktopTransport } from './share/desktop-transport.js';
import { createNativeTransport } from './share/native-transport.js';

const LEGACY_LS_KEY = 'organiser-data-v1';

export function backupName(d = new Date()){
  const p = n => String(n).padStart(2, '0');
  return 'organiser-backup-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '.json';
}

let dbp;
function idb(){
  return dbp || (dbp = new Promise((res, rej) => {
    const r = indexedDB.open('organiser', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  }));
}
async function kv(mode, fn){
  const db = await idb();
  return new Promise((res, rej) => {
    const q = fn(db.transaction('kv', mode).objectStore('kv'));
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
}

function idbFs(){
  const read = async name => {
    const v = await kv('readonly', s => s.get(name));
    if (typeof v !== 'string') throw new Error('missing ' + name);
    return v;
  };
  return {
    list: () => kv('readonly', s => s.getAllKeys()),
    read,
    write: (name, text) => kv('readwrite', s => s.put(text, name)),
    async rename(from, to){
      const text = await read(from);
      await kv('readwrite', s => s.put(text, to));
      await kv('readwrite', s => s.delete(from));
    },
    remove: name => kv('readwrite', s => s.delete(name))
  };
}

// Earlier versions of the page kept the whole data object under 'data' (or in localStorage); carry it over once.
async function migrateLegacy(fs){
  const names = await fs.list();
  if (['library.json', 'library.tmp.json', 'library.bak.json'].some(n => names.includes(n))) return;
  let legacy = null;
  try { legacy = normalize(await kv('readonly', s => s.get('data'))); } catch(e){}
  if (!legacy){ try { legacy = parse(localStorage.getItem(LEGACY_LS_KEY)); } catch(e){} }
  if (legacy) await fs.write('library.json', JSON.stringify(legacy));
}


function browserPlatform(){
  const fs = idbFs();
  return {
    native: false,
    kind: 'browser',
    // Each preview tab must be its own device, so its key lives in per-tab storage.
    identityStore: sessionStorage,
    share: typeof BroadcastChannel === 'function' ? createBroadcastTransport() : null,
    store: createFileStore(fs),
    ready: migrateLegacy(fs).catch(() => {}),
    async exportBackup(data){
      const blob = new Blob([JSON.stringify(data, null, 2)], {type:'application/json'});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = backupName();
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
    // Says what happened, so the app can tell the user the link was copied rather than shared.
    async shareLink(text, url){
      if (navigator.share){
        try { await navigator.share({title:'Organiser', text, url}); return 'shared'; }
        catch(e){ if (e && e.name === 'AbortError') return 'cancelled'; }
      }
      await navigator.clipboard.writeText(text + ' ' + url);
      return 'copied';
    },
    onPause(cb){ document.addEventListener('visibilitychange', () => { if (document.hidden) cb(); }); },
    onBack(){},
    exit(){},
    keepAwake: createWakeLock(navigator.wakeLock, document)
  };
}

function nativePlatform(cap){
  const {Filesystem, Share, App, KeepAwake, LocalShare} = cap.Plugins;
  const opts = path => ({path, directory:'DATA'});
  const fs = {
    list: async () => (await Filesystem.readdir({path:'', directory:'DATA'})).files.map(f => typeof f === 'string' ? f : f.name),
    read: async name => (await Filesystem.readFile({...opts(name), encoding:'utf8'})).data,
    write: (name, text) => Filesystem.writeFile({...opts(name), data:text, encoding:'utf8'}),
    rename: (from, to) => Filesystem.rename({from, to, directory:'DATA', toDirectory:'DATA'}),
    remove: name => Filesystem.deleteFile(opts(name))
  };
  return {
    native: true,
    kind: 'android',
    identityStore: localStorage,
    share: LocalShare ? createNativeTransport(LocalShare) : null,
    store: createFileStore(fs),
    ready: Promise.resolve(),
    async exportBackup(data){
      const {uri} = await Filesystem.writeFile({path:backupName(), directory:'CACHE', data:JSON.stringify(data, null, 2), encoding:'utf8'});
      try { await Share.share({title:'Organiser backup', files:[uri]}); }
      catch(e){ if (!/cancel/i.test(e && e.message || '')) throw e; }
    },
    async shareLink(text, url){
      // The link goes inside the text: some apps keep only one of text and url.
      try { await Share.share({title:'Organiser', text:text + ' ' + url, dialogTitle:'Share the app'}); return 'shared'; }
      catch(e){ if (/cancel/i.test(e && e.message || '')) return 'cancelled'; throw e; }
    },
    onPause(cb){
      App.addListener('pause', cb);
      document.addEventListener('visibilitychange', () => { if (document.hidden) cb(); });
    },
    onBack(cb){ App.addListener('backButton', cb); },
    exit(){ App.exitApp(); },
    async keepAwake(on){
      try { await (on ? KeepAwake.keepAwake() : KeepAwake.allowSleep()); } catch(e){}
    }
  };
}

function desktopPlatform(bridge){
  const fs = {
    list: () => bridge.list(),
    read: name => bridge.read(name),
    write: (name, text) => bridge.write(name, text),
    rename: (from, to) => bridge.rename(from, to),
    remove: name => bridge.remove(name)
  };
  return {
    native: true,
    desktop: true,
    kind: 'desktop',
    identityStore: localStorage,
    share: createDesktopTransport(bridge),
    store: createFileStore(fs),
    ready: Promise.resolve(),
    async exportBackup(data){
      await bridge.exportBackup(JSON.stringify(data, null, 2), backupName());
    },
    // Electron has no share sheet on Windows, so the message goes on the clipboard to paste into an email or chat.
    async shareLink(text, url){ await bridge.copyText(text + ' ' + url); return 'copied'; },
    onPause(cb){
      document.addEventListener('visibilitychange', () => { if (document.hidden) cb(); });
      bridge.onFlushRequest(async () => (await cb()) || {ok:true});
    },
    onBack(){},
    exit(){ bridge.exit(); },
    keepAwake: createWakeLock(navigator.wakeLock, document)
  };
}

export async function initPlatform(){
  const cap = window.Capacitor;
  const p = window.organiserDesktop ? desktopPlatform(window.organiserDesktop)
    : cap && cap.isNativePlatform && cap.isNativePlatform() ? nativePlatform(cap)
    : browserPlatform();
  await p.ready;
  return p;
}
