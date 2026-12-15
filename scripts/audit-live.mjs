/**
 * 公测前巡查：逐页打开线上站点，收集报错 / 破图 / 溢出 / 关键文案。
 * 用法： node scripts/audit-live.mjs [BASE]
 */
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = (process.argv[2] ?? 'https://donk569.github.io/jcgame').replace(/\/$/, '');
const OUT = 'audit-shots';
mkdirSync(OUT, { recursive: true });

const args = ['--no-sandbox', '--disable-gpu'];
if (process.env.PROXY) args.push(`--proxy-server=${process.env.PROXY}`);

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args });
const pages = [
  ['home', '/', true],
  ['explore', '/explore', true],
  ['game-dash', '/game/dash-dash/', true],
  ['game-dimension', '/game/dimension-leap/', true],
  ['game-rooftop', '/game/rooftop-dash/', true],
  ['creator-donk', '/creator/2732376339', false],
  ['creator-jc', '/creator/jc', false],
  ['login', '/login', false],
  ['register', '/register', false],
  ['upload', '/upload', false],
  ['me', '/me', false],
  ['moderation', '/moderation', false],
  ['notfound', '/definitely-not-found-xyz', false],
];

for (const [name, path, wide] of pages) {
  const page = await browser.newPage();
  await page.setViewport(wide ? { width: 1440, height: 1000 } : { width: 1280, height: 900 });
  const errors = [];
  const bad = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 200)));
  page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url().slice(0, 140)}`); });
  const resp = await page.goto(BASE + path, { waitUntil: 'networkidle2', timeout: 60000 }).catch((e) => null);
  await new Promise((r) => setTimeout(r, 2500));
  const info = await page.evaluate(() => {
    const imgs = [...document.images];
    const broken = imgs.filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.currentSrc || i.src).slice(0, 5);
    const h1 = document.querySelector('h1')?.innerText?.replace(/\s+/g, ' ').slice(0, 80) ?? '';
    const overflow = document.documentElement.scrollWidth - window.innerWidth;
    return { broken, h1, overflow, title: document.title, textLen: document.body.innerText.length };
  });
  // 手机视口溢出
  await page.setViewport({ width: 390, height: 844 });
  await new Promise((r) => setTimeout(r, 500));
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.setViewport(wide ? { width: 1440, height: 1000 } : { width: 1280, height: 900 });
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
  console.log(`\n### ${name} ${path} -> HTTP ${resp?.status()}`);
  console.log(`  title: ${info.title}`);
  console.log(`  h1: ${info.h1}`);
  console.log(`  broken imgs: ${info.broken.length ? info.broken.join(', ') : 'none'}`);
  console.log(`  overflow desktop/mobile: ${info.overflow} / ${mobileOverflow}`);
  console.log(`  console errors: ${errors.length ? errors.slice(0, 4).join(' || ') : 'none'}`);
  console.log(`  http>=400: ${bad.length ? bad.slice(0, 4).join(' || ') : 'none'}`);
  await page.close();
}
await browser.close();
