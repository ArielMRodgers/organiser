const {contextBridge, ipcRenderer} = require('electron');

// Electron wraps main-process errors as "Error invoking remote method 'x': Error: ..."; the status line should show only the cause.
async function call(channel, ...args){
  try { return await ipcRenderer.invoke(channel, ...args); }
  catch(e){ throw new Error(String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')); }
}

let flushHandler = async () => ({ok: true});
ipcRenderer.on('flush-request', async (_e, id) => {
  let result;
  try { result = await flushHandler(); }
  catch(e){ result = {ok: false, error: String(e && e.message || e)}; }
  ipcRenderer.send('flush-done', id, result);
});

contextBridge.exposeInMainWorld('organiserDesktop', {
  list: () => call('fs:list'),
  read: name => call('fs:read', name),
  write: (name, text) => call('fs:write', name, text),
  rename: (from, to) => call('fs:rename', from, to),
  remove: name => call('fs:remove', name),
  exportBackup: (text, defaultName) => call('export', text, defaultName),
  copyText: text => call('clipboard', text),
  onFlushRequest(handler){ flushHandler = handler; },
  exit: () => call('exit'),
  lan: {
    start: advert => call('lan:start', advert),
    stop: () => call('lan:stop'),
    connect: peerId => call('lan:connect', peerId),
    send: (connId, bytes) => call('lan:send', connId, bytes),
    close: connId => call('lan:close', connId),
    onEvent(cb){ ipcRenderer.on('lan:event', (_e, ev, p) => cb(ev, p)); }
  },
  ble: {scan: exclude => call('ble:scan', exclude)}
});
