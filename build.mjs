// esbuild bundler: src/** -> extension/**, static/** copied as-is.
import * as esbuild from 'esbuild';
import { cp } from 'node:fs/promises';
import path from 'node:path';

const root = import.meta.dirname;
const watch = process.argv.includes('--watch');

const options = {
  absWorkingDir: root,
  entryPoints: ['src/background.ts', 'src/sidepanel/index.ts', 'src/content/index.ts'],
  bundle: true,
  outdir: 'extension',
  outbase: 'src',
  format: 'iife',
  target: 'chrome120',
  loader: { '.woff2': 'dataurl' },
  platform: 'browser',
  sourcemap: true,
  minify: !watch,
  logLevel: 'info',
};

async function copyStatic() {
  await cp(path.join(root, 'static'), path.join(root, 'extension'), { recursive: true });
}

await copyStatic();

if (watch) {
  const ctx = await esbuild.context(options);
  await ctx.watch();
  let timer;
  const { watch: watchFs } = await import('node:fs');
  watchFs(path.join(root, 'static'), { recursive: true }).on('change', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void copyStatic(), 100);
  });
  console.log('watching src/ and static/ ...');
} else {
  await esbuild.build(options);
}
