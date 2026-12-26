// Pack the built extension/ into a store-ready zip.
// One MV3 package serves Chrome / Edge / Opera / Brave (Chromium) and Firefox
// (the manifest carries browser_specific_settings.gecko).
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

const root = import.meta.dirname;
const repo = path.resolve(root, '..');
const extDir = path.join(repo, 'extension');
const outDir = path.join(repo, 'dist');

const manifest = JSON.parse(readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
const name = `sidebar-ai-${manifest.version}`;

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const zipPath = path.join(outDir, `${name}.zip`);
execFileSync('zip', ['-r', '-q', '-X', zipPath, '.', '-x', '*.map', 'logo.png'], { cwd: extDir });

// Firefox installs the same MV3 package as an .xpi; AMO accepts either name.
const xpiPath = path.join(outDir, `${name}.xpi`);
cpSync(zipPath, xpiPath);

console.log(`packed ${zipPath} + ${xpiPath} (${(readFileSync(zipPath).length / 1024).toFixed(0)} KB)`);
