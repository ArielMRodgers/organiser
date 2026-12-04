export function memoryFs(initial = {}){
  const files = {...initial};
  const failing = new Set();
  const guard = op => { if (failing.has(op)){ failing.delete(op); throw new Error(op + ' failed'); } };
  return {
    files,
    failNext(op){ failing.add(op); },
    async read(name){ guard('read'); return name in files ? files[name] : null; },
    async write(name, text){ guard('write'); files[name] = text; },
    async rename(from, to){
      guard('rename');
      if (!(from in files)) throw new Error('missing ' + from);
      files[to] = files[from]; delete files[from];
    },
    async remove(name){ guard('remove'); delete files[name]; }
  };
}
