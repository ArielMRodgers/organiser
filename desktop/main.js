import {app, BrowserWindow, Menu, dialog, ipcMain, net, protocol, shell} from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createFolderFs, resolveDataDir, prepareFolderSwitch} from './files.js';

const here = import.meta.dirname;
const wwwDir = path.join(here, 'www');
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const exists = p => fs.stat(p).then(s => s.isDirectory(), () => false);

let win = null, dataDir = null, folder = null;
let allowClose = false, closing = false;

// Lets a test run use a throwaway profile and data folder instead of the real ones.
if (process.env.ORGANISER_USER_DATA) app.setPath('userData', process.env.ORGANISER_USER_DATA);

protocol.registerSchemesAsPrivileged([{scheme: 'app', privileges: {standard: true, secure: true, supportFetchAPI: true}}]);

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.focus();
});

async function readSettings(){
  try { return JSON.parse(await fs.readFile(settingsFile(), 'utf8')); } catch(e){ return {}; }
}
async function saveSettings(s){
  await fs.mkdir(path.dirname(settingsFile()), {recursive: true});
  await fs.writeFile(settingsFile(), JSON.stringify(s, null, 2));
}
async function useFolder(dir){
  dataDir = dir;
  folder = createFolderFs(dir);
  await saveSettings({...await readSettings(), dataDir: dir});
}

function pickFolder(title){
  const r = dialog.showOpenDialogSync(win || undefined, {title, properties: ['openDirectory', 'createDirectory']});
  return r && r[0];
}

// Never start an empty library over one that has gone missing (an unmounted cloud drive, say): ask instead.
async function chooseStartFolder(){
  const settings = await readSettings();
  const defaultDir = path.join(app.getPath('documents'), 'Organiser');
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
  const dir = pickFolder('Choose a folder for your Organiser library');
  if (!dir || path.resolve(dir) === path.resolve(dataDir)) return;
  const r = await requestFlush();
  if (!r.ok){
    dialog.showMessageBox(win, {type: 'error', title: 'Organiser', message: "Couldn't save the current library first: " + r.error + '\nThe data folder was not changed.'});
    return;
  }
  let how;
  try { how = await prepareFolderSwitch(dataDir, dir); }
  catch(e){
    dialog.showMessageBox(win, {type: 'error', title: 'Organiser', message: "Couldn't copy the library to that folder: " + e.message + '\nThe data folder was not changed.'});
    return;
  }
  await useFolder(dir);
  win.webContents.reload();
  dialog.showMessageBox(win, {
    type: 'info', title: 'Organiser',
    message: how === 'copied'
      ? 'Your library was copied to:\n' + dir + '\n\nThe old folder still has a spare copy.'
      : 'Opened the library already in:\n' + dir
  });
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
    {role: 'viewMenu'}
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
  win.on('close', e => {
    if (allowClose) return;
    e.preventDefault();
    tryClose();
  });
  // Windows shutdown can't wait for a dialog: save what we can and let it close.
  win.on('query-session-end', () => { allowClose = true; requestFlush(3000); });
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
