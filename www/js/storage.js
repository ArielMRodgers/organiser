import { parse } from './data.js';

const MAIN = 'library.json', TMP = 'library.tmp.json', BAK = 'library.bak.json';

export function createFileStore(fs){
  return {
    async load(){
      for (const [name, source] of [[MAIN, 'main'], [TMP, 'tmp'], [BAK, 'bak']]){
        const text = await fs.read(name).catch(() => null);
        const data = text != null ? parse(text) : null;
        if (data) return {data, source};
      }
      return null;
    },
    async save(text){
      // Write the new copy in full before touching the old one, so a crash at any point leaves a readable file.
      await fs.write(TMP, text);
      await fs.remove(BAK);
      if (await fs.read(MAIN) != null) await fs.rename(MAIN, BAK);
      await fs.rename(TMP, MAIN);
    }
  };
}

export function createSaver(store, {delay = 400} = {}){
  let timer = null, latest = null, dirty = false, running = null;
  const listeners = [];
  const emit = (state, err) => listeners.forEach(cb => cb(state, err));

  async function run(){
    while (running) await running;
    if (!dirty) return;
    dirty = false;
    const text = JSON.stringify(latest);
    emit('saving');
    running = store.save(text).then(
      () => emit('saved'),
      err => { dirty = true; emit('error', err); }
    ).finally(() => { running = null; });
    await running;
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
