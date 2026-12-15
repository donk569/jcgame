/**
 * 线上边界条件冒烟：直接跑真实站点，覆盖「不该崩、不该误导」的那几类情况。
 *
 * 用法：
 *   node scripts/edge-smoke.mjs                 # 默认打线上
 *   BASE=http://127.0.0.1:4173 node scripts/edge-smoke.mjs
 *   PROXY=127.0.0.1:7897 ...                    # 需要代理才能访问时
 *
 * 覆盖：
 *   1. 首页能读到作品、无 console error
 *   2. 探索页非法 sort / 不存在的筛选不崩
 *   3. 不存在的作品返回 404 页面
 *   4. 390px 无横向溢出（首页/探索/详情）
 *   5. 拦掉 *.supabase.co 时静态快照兜底；快照也拦掉时给出「读不到」而不是空列表或 404
 *   6. 断网时 /me 不会永久卡在「正在确认登录状态」
 */
import puppeteer from 'puppeteer-core';

const CHROME = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = (process.env.BASE ?? 'https://donk569.github.io/jcgame').replace(/\/$/, '');
const PROXY = process.env.PROXY ?? '127.0.0.1:7897';
const USE_PROXY = process.env.NO_PROXY !== '1';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const args = ['--no-sandbox', '--disable-gpu'];
if (USE_PROXY) args.push(`--proxy-server=${PROXY}`, '--proxy-bypass-list=<-loopback>');

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args });

async function open(viewport = { width: 1280, height: 900 }) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  return { page, errors };
}

/* 1. 首页 */
{
  const { page, errors } = await open();
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(2500);
  const text = await page.evaluate(() => document.body.innerText);
  const count = (text.match(/已收录\s*(\d+)\s*款作品/) || [])[1];
  check('首页读到线上作品', Number(count) > 0, `已收录 ${count} 款`);
  check('首页无 console error', errors.length === 0, errors.slice(0, 2).join(' | '));
  await page.close();
}

/* 2. 探索页非法参数 */
{
  const { page, errors } = await open();
  await page.goto(`${BASE}/explore?sort=bogus&category=不存在的分类&engine=zzz`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(2500);
  const text = await page.evaluate(() => document.body.innerText);
  const sortValue = await page.$eval('select', (el) => el.value).catch(() => 'n/a');
  check('非法 sort 回落到推荐', sortValue === 'recommended', `select=${sortValue}`);
  check('非法筛选不崩', /暂无匹配的游戏/.test(text));
  check('探索页无 console error', errors.length === 0, errors.slice(0, 2).join(' | '));
  await page.close();
}

/* 3. 不存在的作品 */
{
  const { page } = await open();
  const resp = await page.goto(`${BASE}/game/no-such-game-xyz/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(2500);
  const text = await page.evaluate(() => document.body.innerText);
  check('不存在作品返回 404 页', resp?.status() === 404 && /找不到|没找到|不存在|404/i.test(text), `status=${resp?.status()}`);
  await page.close();
}

/* 4. 390px 无横向溢出 */
for (const [label, path] of [['首页', '/'], ['探索页', '/explore'], ['详情页', '/game/dash-dash/']]) {
  const { page } = await open({ width: 390, height: 844 });
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(2000);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`390px ${label} 无横向溢出`, overflow <= 0, `溢出 ${overflow}px`);
  await page.close();
}

/* 5a. 连不上 Supabase 时：静态快照兜底，目录和详情仍可看 */
{
  const { page } = await open();
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (/supabase\.co/.test(req.url())) void req.abort();
    else void req.continue();
  });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(6500);
  const homeText = await page.evaluate(() => document.body.innerText);
  const count = (homeText.match(/已收录\s*(\d+)\s*款作品/) || [])[1];
  check('连不上 Supabase 时首页用静态快照兜底', Number(count) > 0 && !/暂时无法读取作品/.test(homeText), `已收录 ${count} 款`);
  check('兜底模式有离线说明', /离线快照/.test(homeText));

  await page.goto(`${BASE}/explore`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(6500);
  const exploreText = await page.evaluate(() => document.body.innerText);
  check('连不上 Supabase 时探索页仍有作品', /Dash!Dash/.test(exploreText) && !/暂时读不到作品/.test(exploreText));

  await page.goto(`${BASE}/game/dash-dash/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(6500);
  const detailText = await page.evaluate(() => document.body.innerText);
  check('连不上 Supabase 时详情页仍可看', /Dash!Dash/.test(detailText) && !/暂时读不到这个作品/.test(detailText));

  const broken = await page.evaluate(() => [...document.images].filter((i) => i.complete && i.naturalWidth === 0).length);
  check('兜底模式下图片无破图', broken === 0, `破图 ${broken} 张`);
  await page.close();
}

/* 5b. 连静态快照也读不到时：仍然给出「读不到」而不是空列表或 404 */
{
  const { page } = await open();
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (/supabase\.co|games-snapshot\.json/.test(req.url())) void req.abort();
    else void req.continue();
  });
  await page.goto(`${BASE}/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(6500);
  check('快照也不可用时首页提示读不到作品', /暂时无法读取作品/.test(await page.evaluate(() => document.body.innerText)));

  await page.goto(`${BASE}/explore`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(6500);
  check('快照也不可用时探索页提示读不到作品', /暂时读不到作品/.test(await page.evaluate(() => document.body.innerText)));

  await page.goto(`${BASE}/game/dash-dash/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(8000);
  check('快照也不可用时详情页不误报 404', /暂时读不到这个作品/.test(await page.evaluate(() => document.body.innerText)));
  await page.close();
}

/* 6. 断网时 /me 不卡死 */
{
  const { page } = await open();
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (/supabase\.co/.test(req.url())) void req.abort();
    else void req.continue();
  });
  await page.goto(`${BASE}/me`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(8000);
  const text = await page.evaluate(() => document.body.innerText);
  check('断网时 /me 不卡在确认登录状态', !/正在确认登录状态/.test(text) && /登录|密码/.test(text));
  await page.close();
}

/* 7. 注册页滑块键盘可达 */
{
  const { page } = await open();
  await page.goto(`${BASE}/register`, { waitUntil: 'networkidle2', timeout: 60000 });
  await page.waitForFunction(
    () => {
      const el = document.querySelector('[role="slider"]');
      return Boolean(el) && !el.hasAttribute('disabled');
    },
    { timeout: 15000 },
  ).catch(() => null);
  const read = () => page.evaluate(() => Number(document.querySelector('[role="slider"]')?.getAttribute('aria-valuenow') ?? -1));
  const before = await read();
  await page.focus('[role="slider"]').catch(() => null);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await sleep(200);
  const after = await read();
  check('注册页滑块可用方向键微调', before >= 0 && after > before, `${before} → ${after}`);
  await page.close();
}

/* 8. 灯箱：打开后用 Esc 关闭 */
{
  const { page } = await open();
  await page.goto(`${BASE}/game/dash-dash/`, { waitUntil: 'networkidle2', timeout: 60000 });
  await sleep(2500);
  const clicked = await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === '放大看');
    btn?.click();
    return Boolean(btn);
  });
  await sleep(600);
  const dialogSel = '[role="dialog"][aria-modal="true"]';
  const before = await page.evaluate((sel) => Boolean(document.querySelector(sel)), dialogSel);
  await page.keyboard.press('Escape');
  await sleep(600);
  const after = await page.evaluate((sel) => Boolean(document.querySelector(sel)), dialogSel);
  check('灯箱可打开并用 Esc 关闭', clicked && before && !after, `open=${before} after=${after}`);
  await page.close();
}

await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n=== ${results.length - failed.length}/${results.length} 通过 ===`);
if (failed.length) process.exitCode = 1;
