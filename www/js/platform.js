import { createFileStore } from './storage.js';
import { normalize, parse } from './data.js';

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
  const read = async name => { const v = await kv('readonly', s => s.get(name)); return typeof v === 'string' ? v : null; };
  return {
    read,
    write: (name, text) => kv('readwrite', s => s.put(text, name)),
    async rename(from, to){
      const text = await read(from);
      if (text == null) throw new Error('missing ' + from);
      await kv('readwrite', s => s.put(text, to));
      await kv('readwrite', s => s.delete(from));
    },
    remove: name => kv('readwrite', s => s.delete(name))
  };
}

// Earlier versions of the page kept the whole data object under 'data' (or in localStorage); carry it over once.
async function migrateLegacy(fs){
  for (const name of ['library.json', 'library.tmp.json', 'library.bak.json']) if (await fs.read(name) != null) return;
  let legacy = null;
  try { legacy = normalize(await kv('readonly', s => s.get('data'))); } catch(e){}
  if (!legacy){ try { legacy = parse(localStorage.getItem(LEGACY_LS_KEY)); } catch(e){} }
  if (legacy) await fs.write('library.json', JSON.stringify(legacy));
}

function browserPlatform(){
  const fs = idbFs();
  return {
    native: false,
    store: createFileStore(fs),
    ready: migrateLegacy(fs).catch(() => {}),
    async exportBackup(data){
      const blob = new Blob([JSON.stringify(data, null, 2)], {type:'application/json'});
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = backupName();
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
    onPause(cb){ document.addEventListener('visibilitychange', () => { if (document.hidden) cb(); }); },
    onBack(){},
    exit(){}
  };
}

const missing = e => /does not exist/i.test(e && e.message || '');

function nativePlatform(cap){
  const {Filesystem, Share, App} = cap.Plugins;
  const opts = path => ({path, directory:'DATA'});
  const fs = {
    async read(name){
      try { return (await Filesystem.readFile({...opts(name), encoding:'utf8'})).data; }
      catch(e){ if (missing(e)) return null; throw e; }
    },
    write: (name, text) => Filesystem.writeFile({...opts(name), data:text, encoding:'utf8'}),
    rename: (from, to) => Filesystem.rename({from, to, directory:'DATA', toDirectory:'DATA'}),
    async remove(name){
      try { await Filesystem.deleteFile(opts(name)); }
      catch(e){ if (!missing(e)) throw e; }
    }
  };
  return {
    native: true,
    store: createFileStore(fs),
    ready: Promise.resolve(),
    async exportBackup(data){
      const {uri} = await Filesystem.writeFile({path:backupName(), directory:'CACHE', data:JSON.stringify(data, null, 2), encoding:'utf8'});
      try { await Share.share({title:'Organiser backup', files:[uri]}); }
      catch(e){ if (!/cancel/i.test(e && e.message || '')) throw e; }
    },
    onPause(cb){
      App.addListener('pause', cb);
      document.addEventListener('visibilitychange', () => { if (document.hidden) cb(); });
    },
    onBack(cb){ App.addListener('backButton', cb); },
    exit(){ App.exitApp(); }
  };
}

export async function initPlatform(){
  const cap = window.Capacitor;
  const p = cap && cap.isNativePlatform && cap.isNativePlatform() ? nativePlatform(cap) : browserPlatform();
  await p.ready;
  return p;
}
