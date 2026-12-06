import {app, BrowserWindow, Menu, clipboard, dialog, ipcMain, net, protocol, shell} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createFolderFs, resolveDataDir, prepareFolderSwitch, loadSettings, writeSettings} from './files.js';
import {createLan} from './lan.js';

const here = import.meta.dirname;
const wwwDir = path.join(here, 'www');
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const exists = p => fs.stat(p).then(s => s.isDirectory(), () => false);

let win = null, dataDir = null, folder = null, settings = {};
let allowClose = false, closing = false, switching = false;

// Lets a test run use a throwaway profile and data folder instead of the real ones.
if (process.env.ORGANISER_USER_DATA) app.setPath('userData', process.env.ORGANISER_USER_DATA);

protocol.registerSchemesAsPrivileged([{scheme: 'app', privileges: {standard: true, secure: true, supportFetchAPI: true}}]);

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

async function useFolder(dir){
  dataDir = dir;
  folder = createFolderFs(dir);
  if (settings.dataDir === dir) return;
  settings = {...settings, dataDir: dir};
  await writeSettings(settingsFile(), settings);
}

function pickFolder(title){
  const r = dialog.showOpenDialogSync(win || undefined, {title, properties: ['openDirectory', 'createDirectory']});
  return r && r[0];
}

// Never start an empty library over one that has gone missing (an unmounted cloud drive, say): ask instead.
async function chooseStartFolder(){
  const defaultDir = path.join(app.getPath('documents'), 'Organiser');
  const loaded = await loadSettings(settingsFile());
  if (loaded.damaged){
    await fs.copyFile(settingsFile(), settingsFile() + '.damaged').catch(() => {});
    const {response} = await dialog.showMessageBox({
      type: 'warning',
      title: 'Organiser',
      message: "Organiser's settings file is damaged, so it doesn't know which folder holds your library.",
      detail: 'Choose the folder your library is in. If you never changed it, that is:\n' + defaultDir,
      buttons: ['Choose folder…', 'Use ' + defaultDir, 'Quit'],
      defaultId: 0, cancelId: 2, noLink: true
    });
    if (response === 2) return false;
    const dir = response === 0 ? pickFolder('Choose your Organiser data folder') : defaultDir;
    if (!dir) return false;
    await fs.mkdir(dir, {recursive: true});
    await useFolder(dir);
    return true;
  }
  settings = loaded.settings;
  for (;;){
    const r = await resolveDataDir(settings.dataDir, defaultDir, exists);
    if (r.dir){
      if (r.create) await fs.mkdir(r.dir, {recursive: true});
      await useFolder(r.dir);
      return true;
    }
    const {response} = await dialog.showMessageBox({
      type: 'warning',
      title: 'Organiser',
      message: "Your Organiser data folder can't be found:\n" + r.missing,
      detail: 'If it is on a cloud or removable drive, make sure that drive is available, then try again.',
      buttons: ['Try again', 'Choose folder…', 'Quit'],
      defaultId: 0, cancelId: 2, noLink: true
    });
    if (response === 2) return false;
    if (response === 1){
      const dir = pickFolder('Choose your Organiser data folder');
      if (dir){ await useFolder(dir); return true; }
    }
  }
}

let flushSeq = 0;
const flushWaiters = new Map();
ipcMain.on('flush-done', (_e, id, result) => {
  const done = flushWaiters.get(id);
  if (done){ flushWaiters.delete(id); done(result || {ok: false, error: 'no answer'}); }
});
function requestFlush(timeoutMs = 5000){
  if (!win || win.isDestroyed()) return Promise.resolve({ok: true});
  const id = ++flushSeq;
  return new Promise(resolve => {
    const timer = setTimeout(() => { flushWaiters.delete(id); resolve({ok: false, error: 'timed out'}); }, timeoutMs);
    flushWaiters.set(id, r => { clearTimeout(timer); resolve(r); });
    win.webContents.send('flush-request', id);
  });
}

async function tryClose(){
  if (closing) return;
  closing = true;
  try {
    for (;;){
      const r = await requestFlush();
      if (r.ok) break;
      const {response} = await dialog.showMessageBox(win, {
        type: 'warning',
        title: 'Organiser',
        message: "Couldn't save your last change: " + (r.error || 'unknown error'),
        buttons: ['Try again', 'Close anyway'],
        defaultId: 0, cancelId: 0, noLink: true
      });
      if (response === 1) break;
    }
    allowClose = true;
    win.close();
  } finally {
    closing = false;
  }
}

async function changeDataFolder(){
  if (switching || closing) return;
  const dir = pickFolder('Choose a folder for your Organiser library');
  if (!dir || path.resolve(dir) === path.resolve(dataDir)) return;
  switching = true;
  // Freeze the window so no edit can land in the old folder after the flush, or be thrown away by the reload.
  win.setEnabled(false);
  let message = null, failed = true;
  try {
    const r = await requestFlush();
    if (!r.ok){ message = "Couldn't save the current library first: " + r.error + '\nThe data folder was not changed.'; return; }
    let how;
    try { how = await prepareFolderSwitch(dataDir, dir); }
    catch(e){ message = "Couldn't copy the library to that folder: " + e.message + '\nThe data folder was not changed.'; return; }
    await useFolder(dir);
    const loaded = new Promise(res => win.webContents.once('did-finish-load', res));
    win.webContents.reload();
    await loaded;
    failed = false;
    message = how === 'copied'
      ? 'Your library was copied to:\n' + dir + '\n\nThe old folder still has a spare copy.'
      : 'Opened the library already in:\n' + dir;
  } finally {
    switching = false;
    if (win && !win.isDestroyed()){
      win.setEnabled(true);
      if (message) dialog.showMessageBox(win, {type: failed ? 'error' : 'info', title: 'Organiser', message});
    }
  }
}

function buildMenu(){
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {label: 'File', submenu: [
      {label: 'Change data folder…', click: () => changeDataFolder()},
      {label: 'Show data folder', click: () => shell.openPath(dataDir)},
      {type: 'separator'},
      {role: 'quit'}
    ]},
    {role: 'editMenu'},
    // Not the standard View menu: its Reload would drop an edit still waiting to be saved.
    {label: 'View', submenu: [
      {role: 'resetZoom'}, {role: 'zoomIn'}, {role: 'zoomOut'},
      {type: 'separator'},
      {role: 'togglefullscreen'}
    ]}
  ]));
}

function fromApp(e){
  return (e.senderFrame && e.senderFrame.url || '').startsWith('app://');
}
function handle(channel, fn){
  ipcMain.handle(channel, (e, ...args) => {
    if (!fromApp(e)) throw new Error('Not allowed');
    return fn(...args);
  });
}
handle('fs:list', () => folder.list());
handle('fs:read', name => folder.read(name));
handle('fs:write', (name, text) => folder.write(name, String(text)));
handle('fs:rename', (from, to) => folder.rename(from, to));
handle('fs:remove', name => folder.remove(name));
// A sandboxed page can't reach the clipboard module, so copying goes through here.
handle('clipboard', text => { clipboard.writeText(String(text)); });
handle('export', async (text, defaultName) => {
  const {canceled, filePath} = await dialog.showSaveDialog(win, {
    title: 'Export backup',
    defaultPath: path.join(app.getPath('documents'), path.basename(String(defaultName || 'organiser-backup.json'))),
    filters: [{name: 'JSON', extensions: ['json']}]
  });
  if (canceled || !filePath) return false;
  await fs.writeFile(filePath, String(text), 'utf8');
  return true;
});
handle('exit', () => { if (win) win.close(); });

let lan = null, bleScan = null;
// Web Bluetooth gives the page its own id for a device, not the one select-bluetooth-device uses, so the
// main process remembers which of its ids each page id came from.
const bleIds = new Map();
const toWin = (ev, p) => { if (win) win.webContents.send('lan:event', ev, p.bytes ? {...p, bytes:new Uint8Array(p.bytes)} : p); };
handle('lan:start', async advert => {
  if (!lan){
    lan = createLan({advert});
    ['found', 'lost', 'incoming', 'data', 'closed'].forEach(ev => lan.on(ev, p => toWin(ev, p)));
  }
  await lan.start(advert);
});
handle('lan:stop', () => lan && lan.stop());
handle('lan:connect', peerId => lan.connect(peerId));
handle('lan:send', (connId, bytes) => lan.send(connId, bytes));
handle('lan:close', connId => lan && lan.close(connId));
// Web Bluetooth only scans inside a user gesture, so the main process starts each scan with one; the
// select-bluetooth-device handler below then hands back the first share device not already known.
handle('ble:scan', async exclude => {
  if (!win || bleScan) return;
  bleScan = {exclude:new Set(exclude.map(id => bleIds.get(id)).filter(Boolean)), cb:null, picked:null};
  const s = bleScan;
  s.timer = setTimeout(() => { if (bleScan === s){ bleScan = null; if (s.cb) s.cb(''); } }, 8000);
  try {
    const pageId = await win.webContents.executeJavaScript('window.__organiserBleScan ? window.__organiserBleScan() : null', true);
    if (pageId && s.picked) bleIds.set(pageId, s.picked);
  }
  finally { clearTimeout(s.timer); if (bleScan === s) bleScan = null; }
});

function createWindow(){
  win = new BrowserWindow({
    width: 1200, height: 850, minWidth: 360, minHeight: 400,
    title: 'Organiser',
    icon: path.join(here, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true, nodeIntegration: false, sandbox: true
    }
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  win.webContents.on('select-bluetooth-device', (e, devices, cb) => {
    e.preventDefault();
    const s = bleScan;
    if (!s){ cb(''); return; }
    s.cb = cb;
    const fresh = devices.find(d => !s.exclude.has(d.deviceId));
    if (fresh){ bleScan = null; clearTimeout(s.timer); s.picked = fresh.deviceId; cb(fresh.deviceId); }
  });
  win.on('close', e => {
    if (allowClose) return;
    e.preventDefault();
    tryClose();
  });
  // Windows shutdown can't wait for a dialog: save what we can and let it close.
  win.on('query-session-end', () => { requestFlush(3000); });
  win.on('session-end', () => { allowClose = true; });
  win.on('closed', () => { win = null; });
  win.loadURL('app://organiser/index.html');
}

app.on('window-all-closed', () => app.quit());

app.whenReady().then(async () => {
  protocol.handle('app', req => {
    const {pathname} = new URL(req.url);
    const file = path.resolve(wwwDir, '.' + decodeURIComponent(pathname));
    const rel = path.relative(wwwDir, file);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return new Response('Not found', {status: 404});
    return net.fetch(pathToFileURL(file).toString());
  });
  if (!await chooseStartFolder()){ app.quit(); return; }
  buildMenu();
  createWindow();
});
