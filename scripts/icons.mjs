// static/logo.svg -> static/icons/icon{16,32,48,128,256,512}.png + static/logo.png (1024)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const root = import.meta.dirname;
const svg = readFileSync(path.join(root, '../static/logo.svg'), 'utf8');
const sizes = [16, 32, 48, 128, 256, 512];

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
const page = await browser.newPage();
for (const size of [...sizes, 1024]) {
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await page.setContent(
    `<body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}`,
  );
  const file = size === 1024 ? 'logo.png' : `icons/icon${size}.png`;
  await page.screenshot({ path: path.join(root, '../static', file), omitBackground: true });
}
await browser.close();
for (const size of [...sizes, 1024]) {
  const file = size === 1024 ? 'logo.png' : `icons/icon${size}.png`;
  console.log(file, execFileSync('sips', ['-g', 'pixelWidth', path.join(root, '../static', file)]).toString().trim());
}
