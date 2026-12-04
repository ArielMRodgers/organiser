export function memoryFs(initial = {}){
  const files = {...initial};
  const failing = new Set();
  const calls = [];
  const guard = op => { calls.push(op); if (failing.has(op)){ failing.delete(op); throw new Error(op + ' failed'); } };
  const need = name => { if (!(name in files)) throw new Error('missing ' + name); };
  return {
    files, calls,
    failNext(op){ failing.add(op); },
    async list(){ guard('list'); return Object.keys(files); },
    async read(name){ guard('read'); need(name); return files[name]; },
    async write(name, text){ guard('write'); files[name] = text; },
    async rename(from, to){ guard('rename'); need(from); files[to] = files[from]; delete files[from]; },
    async remove(name){ guard('remove'); need(name); delete files[name]; }
  };
}
