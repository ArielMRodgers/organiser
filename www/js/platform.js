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
    onBack(){}
  };
}

export async function initPlatform(){
  const p = browserPlatform();
  await p.ready;
  return p;
}
