import { build } from 'esbuild';
import {
  existsSync, mkdirSync, readFileSync, writeFileSync, rmSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 游戏详情页预渲染：给每款已上架游戏生成 dist/game/<slug>/index.html，
 * 里面带这款游戏专属的 title / og 标签。
 *
 * 为什么需要：微信/QQ 等社交爬虫不执行 JS，抓 SPA 时只能看到 index.html 里
 * 写死的默认 meta。生成静态 HTML 后，它们直接就能读到正确的封面和标题。
 * 浏览器访问这些路径时，React 应用照常接管，行为不变。
 *
 * 游戏数据取自 src/api/mock.ts（构建时离线可用，不依赖网络）。
 * 线上新发布的游戏在下次构建时会自动包含进来。
 */

const ROOT = process.cwd();
const DIST = join(ROOT, 'dist');
const TEMPLATE = join(DIST, 'index.html');
// SITE_URL 只到域名（不含子路径），子路径由 BASE 单独提供，避免重复拼接。
const SITE_URL = (process.env.SITE_URL ?? 'https://donk569.github.io').replace(/\/$/, '');
const BASE = (process.env.BASE_PATH ?? (process.argv.includes('--gh') ? '/jcgame' : '')).replace(/\/$/, '');

if (!existsSync(TEMPLATE)) {
  console.error('缺少 dist/index.html，先跑 vite build');
  process.exit(1);
}

// 数据源优先级：
//   1. public/data/games-snapshot.json（npm run sync:games 生成，含镜像到站内的图片路径与创作者）
//   2. scripts/prerender-games.json（旧版精简快照，兼容）
//   3. src/api/mock.ts（完全离线）
const SNAPSHOT = join(ROOT, 'scripts/prerender-games.json');
const FULL_SNAPSHOT = join(ROOT, 'public/data/games-snapshot.json');
let games;
let creators = [];
if (existsSync(FULL_SNAPSHOT)) {
  const snap = JSON.parse(readFileSync(FULL_SNAPSHOT, 'utf8'));
  games = (snap.games ?? []).map((g) => ({
    slug: g.slug,
    title: g.title ?? g.title_cn,
    titleCn: g.title_cn ?? g.title,
    tagline: g.tagline ?? '',
    cover: g.cover ?? '',
    keyart: g.keyart ?? null,
    studioHandle: g.studio?.handle ?? '',
    studioName: g.studio?.name ?? '',
    updatedAt: g.updated_at ?? '',
  }));
  creators = Array.isArray(snap.creators) ? snap.creators : [];
  console.log(`使用线上快照 games-snapshot.json：${games.length} 款作品 / ${creators.length} 位创作者`);
} else if (existsSync(SNAPSHOT)) {
  games = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
  console.log(`使用线上游戏快照：${games.length} 款`);
} else {
  // 用 esbuild 把 mock.ts 转成可在 node 里执行的模块
  const bundleResult = await build({
    entryPoints: [join(ROOT, 'src/api/mock.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    // 固定用 '/'：让 mock 的 A() 产出 /art/...，BASE 只在 absoluteAsset 里加一次
    define: { 'import.meta.env.BASE_URL': JSON.stringify('/') },
  });
  const bundlePath = join(ROOT, '.prerender-mock.mjs');
  writeFileSync(bundlePath, bundleResult.outputFiles[0].text);
  try {
    const module = await import(pathToFileURL(bundlePath).href);
    games = module.mockGames;
    creators = module.mockCreators ?? [];
  } finally {
    rmSync(bundlePath, { force: true });
  }
  console.log(`使用 mock 数据：${games.length} 款（运行 npm run sync:games 可生成线上快照）`);
}

let template = readFileSync(TEMPLATE, 'utf8');
const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

/**
 * 把图片路径变成社交爬虫能用的绝对 URL。
 * 兼容三种输入：完整 URL、/art/covers/x.webp（mock）、covers/x.webp（线上快照）。
 */
function absoluteAsset(path) {
  const fallback = `${SITE_URL}${BASE}/art/keyart/neon-drift-keyart.webp`;
  if (!path) return fallback;
  if (/^https?:\/\//i.test(path)) return path;
  let clean = path.replace(/^\//, '');
  // 线上快照存的是 covers/xx.webp，mock 存的是 art/covers/xx.webp，统一到 art/ 前缀
  if (!clean.startsWith('art/')) clean = `art/${clean}`;
  return `${SITE_URL}${BASE ? `/${BASE.replace(/^\//, '')}` : ''}/${clean}`;
}

/** 替换 <meta ... content="...">，找不到就追加到 head 末尾 */
function setMeta(html, attribute, key, content) {
  const pattern = new RegExp(`<meta\\s+${attribute}="${key}"\\s+content="[^"]*"\\s*/?>`);
  const replacement = `<meta ${attribute}="${key}" content="${escapeHtml(content)}" />`;
  if (pattern.test(html)) return html.replace(pattern, replacement);
  return html.replace('</head>', `  ${replacement}\n  </head>`);
}

function setTitle(html, title) {
  return html.replace(/<title>[\s\S]*?<\/title>/, `<title>${escapeHtml(title)}</title>`);
}

// 首页（以及所有静态路由共用的模板）默认 og:image / og:url 是相对路径，
// 社交爬虫不认相对地址，这里统一改成绝对 URL 并写回 dist/index.html。
const defaultImage = games.length
  ? absoluteAsset(games[0].keyart ?? games[0].cover)
  : absoluteAsset('');
const homeUrl = `${SITE_URL}${BASE}/`;
template = setMeta(template, 'property', 'og:image', defaultImage);
template = setMeta(template, 'name', 'twitter:card', 'summary_large_image');
template = setMeta(template, 'name', 'twitter:image', defaultImage);
template = setMeta(template, 'property', 'og:type', 'website');
template = setMeta(template, 'property', 'og:url', homeUrl);
writeFileSync(TEMPLATE, template);

let count = 0;
for (const game of games) {
  if (!game?.slug) continue;
  // slug 会直接当目录名用，形状不对就跳过（库里有 CHECK，这里再挡一道，避免 ../ 写出 dist）
  if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(game.slug)) {
    console.warn(`跳过非法 slug：${game.slug}`);
    continue;
  }
  const title = `${game.titleCn} — JCGame`;
  const description = game.tagline || `在 JCGame 试玩或下载《${game.titleCn}》`;
  const image = absoluteAsset(game.keyart ?? game.cover);
  const canonical = `${SITE_URL}${BASE}/game/${game.slug}/`;

  let html = template;
  html = setTitle(html, title);
  html = setMeta(html, 'name', 'description', description);
  html = setMeta(html, 'property', 'og:title', title);
  html = setMeta(html, 'property', 'og:description', description);
  html = setMeta(html, 'property', 'og:image', image);
  html = setMeta(html, 'property', 'og:url', canonical);
  html = setMeta(html, 'property', 'og:type', 'website');
  html = setMeta(html, 'name', 'twitter:card', 'summary_large_image');
  html = setMeta(html, 'name', 'twitter:title', title);
  html = setMeta(html, 'name', 'twitter:description', description);
  html = setMeta(html, 'name', 'twitter:image', image);
  html = html.replace(
    /<link\s+rel="preload"\s+as="image"\s+href="[^"]*"\s*\/?>/,
    `<link rel="preload" as="image" href="${escapeHtml(image)}" />`,
  );
  html = html.replace('</head>', `  <link rel="canonical" href="${escapeHtml(canonical)}" />\n  </head>`);

  const dir = join(DIST, 'game', game.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), html);
  count += 1;
}

/* ------------------------------------------------------------------ */
/* 静态路由：给每个固定路径生成一份 index.html                        */
/*                                                                     */
/* GitHub Pages 对「没有实体文件的路径」返回 404（虽然仍会渲染 SPA）。  */
/* 直接分享 /explore、/me 这类链接时，爬虫和预览卡片拿到的是 404。      */
/* 生成 explore/index.html 之后，/explore 会被 301 到 /explore/ 并返回 */
/* 200，同时每个页面有自己的 title / description。                     */
/* 注意：/creator/<handle> 是动态路径，没法逐个预渲染。                */
/* ------------------------------------------------------------------ */
const staticRoutes = [
  { path: 'explore', title: '探索游戏 — JCGame', description: '按分类、引擎、标签筛选，找到下一个想玩的独立游戏。' },
  { path: 'login', title: '登录 — JCGame', description: '登录后可以收藏作品、留言、发布游戏。', private: true },
  { path: 'register', title: '注册 — JCGame', description: '注册一个 JCGame 账号，发布你的独立游戏。', private: true },
  { path: 'upload', title: '发布游戏 — JCGame', description: '上传封面、截图与安装包，提交审核后公开展示。', private: true },
  { path: 'me', title: '工作台 — JCGame', description: '管理你的作品、草稿、留言与账号设置。', private: true },
  { path: 'moderation', title: '作品审核 — JCGame', description: '审核队列与举报处理。', private: true },
  { path: 'reset-password', title: '重置密码 — JCGame', description: '通过邮件链接重置 JCGame 账号密码。', private: true },
];

let staticCount = 0;
for (const route of staticRoutes) {
  const url = `${SITE_URL}${BASE}/${route.path}/`;
  let html = template;
  html = setTitle(html, route.title);
  html = setMeta(html, 'name', 'description', route.description);
  html = setMeta(html, 'property', 'og:title', route.title);
  html = setMeta(html, 'property', 'og:description', route.description);
  html = setMeta(html, 'property', 'og:url', url);
  if (route.private) html = setMeta(html, 'name', 'robots', 'noindex');
  html = html.replace('</head>', `  <link rel="canonical" href="${escapeHtml(url)}" />\n  </head>`);
  const dir = join(DIST, route.path);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), html);
  staticCount += 1;
}

/* ------------------------------------------------------------------ */
/* 创作者主页：/creator/<handle> 之前直链返回 404（Pages 没有实体文件）。 */
/* 每个在创作者表或作品 studio 里出现过的 handle 都生成一份静态入口。      */
/* ------------------------------------------------------------------ */
const creatorMap = new Map();
for (const c of creators) {
  if (c?.handle) creatorMap.set(c.handle, { handle: c.handle, name: c.name || c.handle, bio: c.bio || '' });
}
for (const g of games) {
  if (g.studioHandle && !creatorMap.has(g.studioHandle)) {
    creatorMap.set(g.studioHandle, { handle: g.studioHandle, name: g.studioName || g.studioHandle, bio: '' });
  }
}

let creatorCount = 0;
for (const creator of creatorMap.values()) {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(creator.handle)) continue;
  const works = games.filter((g) => g.studioHandle === creator.handle);
  if (works.length === 0) continue;
  const image = absoluteAsset(works[0].keyart ?? works[0].cover);
  const title = `${creator.name} — JCGame`;
  const description = creator.bio || `${creator.name} 在 JCGame 发布的 ${works.length} 款作品`;
  const canonical = `${SITE_URL}${BASE}/creator/${creator.handle}/`;

  let html = template;
  html = setTitle(html, title);
  html = setMeta(html, 'name', 'description', description);
  html = setMeta(html, 'property', 'og:title', title);
  html = setMeta(html, 'property', 'og:description', description);
  html = setMeta(html, 'property', 'og:image', image);
  html = setMeta(html, 'property', 'og:url', canonical);
  html = setMeta(html, 'property', 'og:type', 'profile');
  html = setMeta(html, 'name', 'twitter:title', title);
  html = setMeta(html, 'name', 'twitter:description', description);
  html = setMeta(html, 'name', 'twitter:image', image);
  html = html.replace(
    /<link\s+rel="preload"\s+as="image"\s+href="[^"]*"\s*\/?>/,
    `<link rel="preload" as="image" href="${escapeHtml(image)}" />`,
  );
  html = html.replace('</head>', `  <link rel="canonical" href="${escapeHtml(canonical)}" />\n  </head>`);

  const dir = join(DIST, 'creator', creator.handle);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), html);
  creatorCount += 1;
}

/* ------------------------------------------------------------------ */
/* sitemap.xml + robots.txt：只收录公开页面；登录/工作台/审核等私有页    */
/* 已在上面加了 noindex。                                                */
/* ------------------------------------------------------------------ */
const ORIGIN = `${SITE_URL}${BASE}`;
const today = new Date().toISOString().slice(0, 10);
const sitemapEntries = [
  { loc: `${ORIGIN}/`, lastmod: today },
  { loc: `${ORIGIN}/explore/`, lastmod: today },
  ...games.map((g) => ({
    loc: `${ORIGIN}/game/${g.slug}/`,
    lastmod: (g.updatedAt ?? g.updated_at ?? today).slice(0, 10),
  })),
  ...Array.from(creatorMap.values())
    .filter((c) => /^[A-Za-z0-9_-]{1,40}$/.test(c.handle) && games.some((g) => g.studioHandle === c.handle))
    .map((c) => ({ loc: `${ORIGIN}/creator/${c.handle}/`, lastmod: today })),
];
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapEntries
  .map((e) => `  <url><loc>${escapeHtml(e.loc)}</loc><lastmod>${escapeHtml(e.lastmod)}</lastmod></url>`)
  .join('\n')}\n</urlset>\n`;
writeFileSync(join(DIST, 'sitemap.xml'), sitemap);
writeFileSync(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);

console.log(`预渲染完成：${count} 个游戏详情页 + ${staticCount} 个固定路由 + ${creatorCount} 个创作者主页 + sitemap(${sitemapEntries.length}) + robots.txt（base=${BASE || '/'}，站点=${SITE_URL}）`);
