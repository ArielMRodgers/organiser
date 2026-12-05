import fsPromises from 'node:fs/promises';
import path from 'node:path';

export const LIBRARY_FILES = ['library.json', 'library.tmp.json', 'library.bak.json'];

// Cloud-sync clients (OneDrive, Google Drive, Dropbox) hold brief locks while they upload.
const LOCK_CODES = new Set(['EBUSY', 'EPERM', 'EACCES']);

function check(name){
  if (!LIBRARY_FILES.includes(name)) throw new Error('Not a library file: ' + name);
  return name;
}

export function createFolderFs(dir, {ops = fsPromises, tries = 6, delayMs = 150} = {}){
  const at = name => path.join(dir, check(name));
  async function retry(fn){
    for (let i = 1; ; i++){
      try { return await fn(); }
      catch(e){
        if (i >= tries || !LOCK_CODES.has(e && e.code)) throw e;
        await new Promise(r => setTimeout(r, delayMs));
      }
    }
  }
  return {
    async list(){ return (await ops.readdir(dir)).filter(n => LIBRARY_FILES.includes(n)); },
    async read(name){ return ops.readFile(at(name), 'utf8'); },
    async write(name, text){
      const file = at(name);
      await retry(async () => {
        const fh = await ops.open(file, 'w');
        try { await fh.writeFile(text, 'utf8'); await fh.sync(); }
        finally { await fh.close(); }
      });
    },
    async rename(from, to){
      const a = at(from), b = at(to);
      await retry(() => ops.rename(a, b));
    },
    async remove(name){
      const file = at(name);
      await retry(() => ops.unlink(file));
    }
  };
}

export async function resolveDataDir(saved, defaultDir, exists){
  if (!saved) return {dir: defaultDir, create: true};
  return await exists(saved) ? {dir: saved, create: false} : {missing: saved};
}

export async function prepareFolderSwitch(fromDir, toDir){
  const present = async dir => (await fsPromises.readdir(dir)).filter(n => LIBRARY_FILES.includes(n));
  if ((await present(toDir)).length) return 'switch';
  for (const name of await present(fromDir)) await fsPromises.copyFile(path.join(fromDir, name), path.join(toDir, name), fsPromises.constants.COPYFILE_EXCL);
  return 'copied';
}

export async function loadSettings(file){
  let text;
  try { text = await fsPromises.readFile(file, 'utf8'); }
  catch(e){ if (e.code === 'ENOENT') return {settings: {}}; throw e; }
  // A damaged settings file must not look like a first run, or the real (cloud) data folder would be forgotten.
  try { return {settings: JSON.parse(text)}; } catch(e){ return {damaged: true}; }
}

export async function writeSettings(file, settings){
  const tmp = file + '.tmp';
  await fsPromises.mkdir(path.dirname(file), {recursive: true});
  await fsPromises.writeFile(tmp, JSON.stringify(settings, null, 2));
  await fsPromises.rename(tmp, file);
}
