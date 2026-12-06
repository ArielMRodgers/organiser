import fs from 'node:fs/promises';
import path from 'node:path';

const here = import.meta.dirname;
const root = path.join(here, '..');

await fs.rm(path.join(here, 'www'), {recursive: true, force: true});
await fs.cp(path.join(root, 'www'), path.join(here, 'www'), {recursive: true});
await fs.mkdir(path.join(here, 'build'), {recursive: true});
await fs.copyFile(path.join(root, 'assets', 'icon-only.png'), path.join(here, 'build', 'icon.png'));

if (!process.argv.includes('--copy-only')){
  const {build, Platform} = await import('electron-builder');
  const {version} = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  await build({
    targets: Platform.WINDOWS.createTarget(),
    config: {
      appId: 'nz.ariel.organiser',
      productName: 'Organiser',
      // The root package.json is the one version for both the APK and the installer.
      extraMetadata: {version},
      files: ['main.js', 'preload.cjs', 'files.js', 'lan.js', 'www/**/*'],
      directories: {output: 'dist', buildResources: 'build'},
      win: {target: 'nsis', icon: 'build/icon.png'},
      nsis: {oneClick: false, perMachine: false, createDesktopShortcut: true, createStartMenuShortcut: true},
      artifactName: 'Organiser-Windows-installer-${version}.${ext}',
      publish: null
    }
  });
}
