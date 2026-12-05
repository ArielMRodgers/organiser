// The browser drops a wake lock whenever the page is hidden, so it is re-requested on return while still wanted.
export function createWakeLock(wakeLock, doc){
  let want = false, sentinel = null, pending = null;

  function grab(){
    if (!want || sentinel || pending || !wakeLock || doc.hidden) return pending;
    pending = (async () => {
      try {
        const s = await wakeLock.request('screen');
        // Read may have closed while the request was in flight.
        if (!want){ await s.release(); return; }
        sentinel = s;
        s.addEventListener('release', () => { if (sentinel === s) sentinel = null; });
      } catch(e){}
      finally { pending = null; }
    })();
    return pending;
  }
  doc.addEventListener('visibilitychange', grab);

  return async on => {
    want = on;
    if (on) return grab();
    if (sentinel){ const s = sentinel; sentinel = null; try { await s.release(); } catch(e){} }
  };
}
