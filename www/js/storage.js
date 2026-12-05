import { parse } from './data.js';

const MAIN = 'library.json', TMP = 'library.tmp.json', BAK = 'library.bak.json';

export function createFileStore(fs){
  return {
    async load(){
      const names = await fs.list();
      // A tmp that parses is a finished write whose final rename was interrupted, so it is newer than main.
      for (const [name, source] of [[TMP, 'tmp'], [MAIN, 'main'], [BAK, 'bak']]){
        if (!names.includes(name)) continue;
        const data = parse(await fs.read(name));
        if (data) return {data, source};
      }
      // Files that exist but won't parse (half-synced, say) must not look like a first run: the next saves would replace them.
      if ([MAIN, BAK].some(n => names.includes(n))) throw new Error('no readable copy of the library');
      return null;
    },
    async save(text){
      // Write the new copy in full before touching the old one, so a crash at any point leaves a readable file.
      await fs.write(TMP, text);
      const names = await fs.list();
      if (names.includes(BAK)) await fs.remove(BAK);
      if (names.includes(MAIN)) await fs.rename(MAIN, BAK);
      await fs.rename(TMP, MAIN);
    }
  };
}

export function createSaver(store, {delay = 400} = {}){
  let timer = null, latest = null, dirty = false, running = null, lastError = '';
  const listeners = [];
  const emit = (state, err) => listeners.forEach(cb => cb(state, err));

  const result = () => dirty ? {ok:false, error:lastError} : {ok:true};

  async function run(){
    while (running) await running;
    if (!dirty) return result();
    dirty = false;
    const text = JSON.stringify(latest);
    emit('saving');
    running = store.save(text).then(
      () => emit('saved'),
      err => { dirty = true; lastError = err && err.message || String(err); emit('error', err); }
    ).finally(() => { running = null; });
    await running;
    return result();
  }

  return {
    schedule(data){
      latest = data; dirty = true;
      clearTimeout(timer);
      timer = setTimeout(() => { timer = null; run(); }, delay);
    },
    flush(){
      clearTimeout(timer); timer = null;
      return run();
    },
    onStatus(cb){ listeners.push(cb); }
  };
}
