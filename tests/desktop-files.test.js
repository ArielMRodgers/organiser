import { test } from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createFolderFs, resolveDataDir, prepareFolderSwitch, LIBRARY_FILES, loadSettings, writeSettings } from '../desktop/files.js';

const tempDir = () => fsp.mkdtemp(path.join(os.tmpdir(), 'organiser-test-'));
const exists = p => fsp.access(p).then(() => true, () => false);
const lockErr = code => Object.assign(new Error(code), { code });

test('write then read round-trips UTF-8 text', async () => {
  const fs = createFolderFs(await tempDir());
  await fs.write('library.json', 'Kūng Fu ✓');
  assert.equal(await fs.read('library.json'), 'Kūng Fu ✓');
});

test('list returns only library files', async () => {
  const dir = await tempDir();
  await fsp.writeFile(path.join(dir, 'notes.txt'), 'x');
  await fsp.writeFile(path.join(dir, 'settings.json'), '{}');
  const fs = createFolderFs(dir);
  await fs.write('library.json', '{}');
  await fs.write('library.bak.json', '{}');
  assert.deepEqual((await fs.list()).sort(), ['library.bak.json', 'library.json']);
});

test('rejects names outside the whitelist', async () => {
  const fs = createFolderFs(await tempDir());
  await assert.rejects(fs.read('../settings.json'), /Not a library file/);
  await assert.rejects(fs.write('C:\\x.json', ''), /Not a library file/);
  await assert.rejects(fs.remove('notes.txt'), /Not a library file/);
  await assert.rejects(fs.rename('library.json', '../library.json'), /Not a library file/);
});

test('rename retries while the file is busy', async () => {
  const dir = await tempDir();
  let calls = 0;
  const ops = { ...fsp, rename: async (a, b) => { if (++calls <= 2) throw lockErr('EBUSY'); return fsp.rename(a, b); } };
  const fs = createFolderFs(dir, { ops, delayMs: 1 });
  await fs.write('library.tmp.json', 'T');
  await fs.rename('library.tmp.json', 'library.json');
  assert.equal(calls, 3);
  assert.equal(await fs.read('library.json'), 'T');
});

test('rename gives up after tries and rejects with the last error', async () => {
  let calls = 0;
  const ops = { ...fsp, rename: async () => { calls++; throw lockErr('EBUSY'); } };
  const fs = createFolderFs(await tempDir(), { ops, tries: 3, delayMs: 1 });
  await assert.rejects(fs.rename('library.json', 'library.bak.json'), e => e.code === 'EBUSY');
  assert.equal(calls, 3);
});

test('non-lock errors are not retried', async () => {
  let calls = 0;
  const ops = { ...fsp, rename: async () => { calls++; throw lockErr('ENOENT'); } };
  const fs = createFolderFs(await tempDir(), { ops, delayMs: 1 });
  await assert.rejects(fs.rename('library.json', 'library.bak.json'), e => e.code === 'ENOENT');
  assert.equal(calls, 1);
});

test('remove retries while the file is locked', async () => {
  const dir = await tempDir();
  let calls = 0;
  const ops = { ...fsp, unlink: async p => { if (++calls === 1) throw lockErr('EPERM'); return fsp.unlink(p); } };
  const fs = createFolderFs(dir, { ops, delayMs: 1 });
  await fs.write('library.bak.json', 'B');
  await fs.remove('library.bak.json');
  assert.deepEqual(await fs.list(), []);
});

test('resolveDataDir with no setting uses the default and creates it', async () => {
  assert.deepEqual(await resolveDataDir(undefined, 'D:\\Docs\\Organiser', async () => false), { dir: 'D:\\Docs\\Organiser', create: true });
});

test('resolveDataDir uses a saved folder that exists', async () => {
  assert.deepEqual(await resolveDataDir('G:\\Drive\\Org', 'D:\\Docs\\Organiser', async () => true), { dir: 'G:\\Drive\\Org', create: false });
});

test('resolveDataDir with a missing saved folder reports it and does not fall back', async () => {
  assert.deepEqual(await resolveDataDir('G:\\Drive\\Org', 'D:\\Docs\\Organiser', async () => false), { missing: 'G:\\Drive\\Org' });
});

test('prepareFolderSwitch copies into an empty folder', async () => {
  const from = await tempDir(), to = await tempDir();
  await fsp.writeFile(path.join(from, 'library.json'), 'MAIN');
  await fsp.writeFile(path.join(from, 'library.bak.json'), 'BAK');
  assert.equal(await prepareFolderSwitch(from, to), 'copied');
  assert.equal(await fsp.readFile(path.join(to, 'library.json'), 'utf8'), 'MAIN');
  assert.equal(await fsp.readFile(path.join(to, 'library.bak.json'), 'utf8'), 'BAK');
  assert.equal(await exists(path.join(to, 'library.tmp.json')), false);
});

test('prepareFolderSwitch never overwrites an existing library', async () => {
  const from = await tempDir(), to = await tempDir();
  await fsp.writeFile(path.join(from, 'library.json'), 'MAIN');
  await fsp.writeFile(path.join(to, 'library.bak.json'), 'THEIRS');
  assert.equal(await prepareFolderSwitch(from, to), 'switch');
  assert.equal(await exists(path.join(to, 'library.json')), false);
  assert.equal(await fsp.readFile(path.join(to, 'library.bak.json'), 'utf8'), 'THEIRS');
});

test('LIBRARY_FILES names the three library files', () => {
  assert.deepEqual(LIBRARY_FILES, ['library.json', 'library.tmp.json', 'library.bak.json']);
});


test('loadSettings treats a missing file as first run', async () => {
  assert.deepEqual(await loadSettings(path.join(await tempDir(), 'settings.json')), { settings: {} });
});

test('loadSettings reports a damaged file instead of acting like first run', async () => {
  const file = path.join(await tempDir(), 'settings.json');
  await fsp.writeFile(file, '{"dataDir":"G:/Dri');
  assert.deepEqual(await loadSettings(file), { damaged: true });
});

test('writeSettings replaces the file in full and leaves no tmp behind', async () => {
  const dir = await tempDir(), file = path.join(dir, 'settings.json');
  await writeSettings(file, { dataDir: 'G:/A' });
  await writeSettings(file, { dataDir: 'G:/B' });
  assert.deepEqual((await loadSettings(file)).settings, { dataDir: 'G:/B' });
  assert.deepEqual(await fsp.readdir(dir), ['settings.json']);
});
