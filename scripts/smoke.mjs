import puppeteer from 'puppeteer-core';
import path from 'node:path';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const EXT = path.resolve('extension');
const PROFILE = '/tmp/sai-chrome-profile';
rmSync(PROFILE, { recursive: true, force: true });
mkdirSync(path.join(PROFILE, 'Default'), { recursive: true });
const userPrefs = JSON.parse(
  readFileSync('/Users/ankio/Library/Application Support/Google/Chrome/Default/Secure Preferences', 'utf8'),
);
const extEntry = userPrefs.extensions.settings['pdncakdbihlohlajfhjcilhbpiaicacn'];
writeFileSync(
  path.join(PROFILE, 'Default', 'Secure Preferences'),
  JSON.stringify({
    extensions: {
      ui: { developer_mode: true },
      settings: { pdncakdbihlohlajfhjcilhbpiaicacn: extEntry },
    },
  }),
);

const browser = await puppeteer.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: false,
  userDataDir: PROFILE,
  ignoreDefaultArgs: ['--disable-extensions'],
  args: [
    `--disable-extensions-except=${EXT}`,
    `--load-extension=${EXT}`,
    '--no-sandbox',
    '--no-first-run',
    '--window-size=1200,900',
  ],
  defaultViewport: { width: 1200, height: 900 },
});

let swTarget;
for (let i = 0; i < 40 && !swTarget; i++) {
  swTarget = browser.targets().find((t) => t.type() === 'service_worker' && t.url().includes('background.js'));
  if (!swTarget) await new Promise((r) => setTimeout(r, 300));
}
if (!swTarget) {
  const page = await browser.newPage();
  await page.goto('chrome://extensions', { waitUntil: 'load' });
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: '/tmp/sai-extpage3.png' });
  console.log('NO SERVICE WORKER');
  await browser.close();
  process.exit(1);
}
const extId = new URL(swTarget.url()).host;
console.log('extension id:', extId);

const page = await browser.newPage();
await page.setViewport({ width: 420, height: 900 });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

await page.goto(`chrome-extension://${extId}/pages/sidepanel.html`, { waitUntil: 'networkidle0', timeout: 20000 });
await new Promise((r) => setTimeout(r, 1500));

const info = await page.evaluate(() => ({
  title: document.title,
  hasTabs: !!document.querySelector('mdui-tabs'),
  tabCount: document.querySelectorAll('mdui-tab').length,
  ctxTitle: document.querySelector('#ctxTitle')?.textContent,
  ctxUrl: document.querySelector('#ctxUrl')?.textContent,
}));
console.log('panel info:', JSON.stringify(info, null, 1));
await page.screenshot({ path: '/tmp/sai-panel.png' });

await page.evaluate(() => { document.documentElement.className = 'mdui-theme-dark'; });
await new Promise((r) => setTimeout(r, 500));
await page.screenshot({ path: '/tmp/sai-panel-dark.png' });
console.log('panel errors:', errors.length ? errors : 'none');

// content script on a real page
const page2 = await browser.newPage();
const errors2 = [];
page2.on('pageerror', (e) => errors2.push('pageerror: ' + e.message));
await page2.setViewport({ width: 900, height: 700 });
await page2.goto('https://example.com/', { waitUntil: 'networkidle2', timeout: 20000 });
await new Promise((r) => setTimeout(r, 800));
const bubbleInfo = await page2.evaluate(() => {
  const h1 = document.querySelector('h1');
  const range = document.createRange();
  range.selectNodeContents(h1);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  return new Promise((resolve) => setTimeout(() => {
    const bubble = document.querySelector('.sai-bubble');
    resolve({
      hasRoot: !!document.querySelector('.sai-root'),
      bubbleVisible: bubble ? !bubble.hidden : false,
      icons: [...document.querySelectorAll('.sai-bubble .sai-ico')].map((el) => el.textContent),
    });
  }, 400));
});
console.log('content info:', JSON.stringify(bubbleInfo));
await page2.screenshot({ path: '/tmp/sai-bubble.png' });
console.log('content errors:', errors2.length ? errors2 : 'none');

await browser.close();
