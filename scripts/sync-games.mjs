/**
 * 从 Supabase 拉已上架游戏与创作者，生成两份产物：
 *
 *   1. public/data/games-snapshot.json —— 前端「静态兜底快照」：
 *      当访客网络连不上 *.supabase.co（国内常见）时，页面改用这份快照展示作品，
 *      不会整站变成「暂时读取不到作品」。
 *   2. scripts/prerender-games.json   —— 预渲染用的精简清单（兼容旧流程）。
 *
 * 同时把托管在 Supabase Storage 上的封面 / 主视觉 / 截图镜像到
 * public/art/mirror/<slug>/，快照里的图片改写成站内相对路径，
 * 这样兜底模式和社交分享卡片（og:image）都不再依赖 supabase.co。
 *
 * 发布新游戏后跑一次 `npm run sync:games`，再 build:gh。
 * 失败时保留旧快照与旧镜像，不覆盖。
 *
 * 需要 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY（从 .env.local 读取）。
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, unlinkSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const SNAPSHOT_JSON = join(ROOT, 'public/data/games-snapshot.json');
const PRERENDER_JSON = join(ROOT, 'scripts/prerender-games.json');
const MIRROR_ROOT = join(ROOT, 'public/art/mirror');

function readEnv(name) {
  for (const file of ['.env.local', '.env']) {
    const path = join(ROOT, file);
    if (!existsSync(path)) continue;
    const line = readFileSync(path, 'utf8').split(/\r?\n/).find((l) => l.startsWith(`${name}=`));
    if (line) return line.slice(name.length + 1).trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

const url = readEnv('VITE_SUPABASE_URL');
const key = readEnv('VITE_SUPABASE_ANON_KEY');
if (!url || !key) {
  console.error('缺少 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY，无法同步游戏快照');
  process.exit(1);
}

/** REST 查询：国内直连 Supabase 会被干扰，优先 curl，失败退回 Node fetch */
async function restGet(path) {
  const api = `${url}/rest/v1/${path}`;
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  try {
    const output = execFileSync('curl', [
      '-sS', '--max-time', '30', api,
      '-H', `apikey: ${key}`, '-H', `Authorization: Bearer ${key}`,
    ], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    const rows = JSON.parse(output);
    if (!Array.isArray(rows)) throw new Error('响应格式异常');
    return rows;
  } catch {
    const response = await fetch(api, { headers });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error('响应格式异常');
    return rows;
  }
}

const EXT_BY_TYPE = [
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
];

function extFromUrl(raw) {
  try {
    const pathname = new URL(raw).pathname;
    const ext = extname(pathname).toLowerCase().replace('.', '');
    if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif'].includes(ext)) return ext === 'jpeg' ? 'jpg' : ext;
  } catch {
    /* ignore */
  }
  return '';
}

/** 下载远程图片到 dest，成功返回实际扩展名，失败返回 null（不写半截文件） */
async function downloadImage(raw, destWithoutExt) {
  let ext = extFromUrl(raw) || 'img';
  let tmp = `${destWithoutExt}.${ext}.part`;
  try {
    let code = '';
    try {
      code = execFileSync('curl', [
        '-sSL', '--max-time', '60', '-o', tmp, '-w', '%{http_code}', raw,
      ], { encoding: 'utf8' }).trim();
    } catch {
      code = '';
    }
    if (code !== '200') {
      // 退回 Node fetch
      const response = await fetch(raw, { signal: AbortSignal.timeout(60000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const byType = EXT_BY_TYPE.find(([mime]) => mime === type)?.[1];
      if (byType) ext = byType;
      tmp = `${destWithoutExt}.${ext}.part`;
      const bytes = Buffer.from(await response.arrayBuffer());
      writeFileSync(tmp, bytes);
    }
    if (!existsSync(tmp) || statSync(tmp).size < 200) throw new Error('文件过小或下载失败');
    const finalPath = `${destWithoutExt}.${ext}`;
    // 用 copy + 删除代替 rename，避免 Windows 下目标已存在时 rename 失败
    writeFileSync(finalPath, readFileSync(tmp));
    unlinkSync(tmp);
    return { file: `${destWithoutExt.split(/[\\/]/).pop()}.${ext}`, ext };
  } catch (error) {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* ignore */ }
    console.warn(`  图片镜像失败（保留远程地址）：${raw.slice(0, 90)} — ${error instanceof Error ? error.message : error}`);
    return null;
  }
}

const isRemote = (p) => typeof p === 'string' && /^https?:\/\//i.test(p);

try {
  const [games, creators] = await Promise.all([
    restGet('games?select=*&review_state=eq.approved&order=released_at.desc'),
    restGet('creators?select=*&order=handle'),
  ]);
  if (games.length === 0) throw new Error('线上没有已上架游戏，保留旧快照');

  mkdirSync(join(ROOT, 'public/data'), { recursive: true });
  mkdirSync(MIRROR_ROOT, { recursive: true });

  let mirrored = 0;
  let failed = 0;
  for (const game of games) {
    const slug = game.slug;
    if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(slug)) {
      console.warn(`跳过非法 slug 的镜像：${slug}`);
      continue;
    }
    const dir = join(MIRROR_ROOT, slug);
    const expected = new Set();
    const mirror = async (raw, baseName) => {
      if (!isRemote(raw)) return raw;
      mkdirSync(dir, { recursive: true });
      const result = await downloadImage(raw, join(dir, baseName));
      if (!result) { failed += 1; return raw; }
      mirrored += 1;
      expected.add(`${baseName}.${result.ext}`);
      return `mirror/${slug}/${baseName}.${result.ext}`;
    };

    game.cover = await mirror(game.cover, 'cover');
    if (game.keyart) game.keyart = await mirror(game.keyart, 'keyart');
    if (Array.isArray(game.shots)) {
      const next = [];
      for (let i = 0; i < game.shots.length; i += 1) next.push(await mirror(game.shots[i], `shot-${i + 1}`));
      game.shots = next;
    }
    if (existsSync(dir)) {
      for (const file of readdirSync(dir)) {
        if (!expected.has(file)) {
          try { unlinkSync(join(dir, file)); } catch { /* ignore */ }
        }
      }
    }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    games,
    creators,
  };
  writeFileSync(SNAPSHOT_JSON, `${JSON.stringify(payload, null, 2)}\n`);

  const prerender = games.map((g) => ({
    slug: g.slug,
    title: g.title ?? g.title_cn,
    titleCn: g.title_cn ?? g.title,
    tagline: g.tagline ?? '',
    cover: g.cover ?? '',
    keyart: g.keyart ?? null,
    studioHandle: g.studio?.handle ?? '',
    studioName: g.studio?.name ?? '',
  }));
  writeFileSync(PRERENDER_JSON, `${JSON.stringify(prerender, null, 2)}\n`);

  console.log(`已同步 ${games.length} 款线上游戏 + ${creators.length} 位创作者到 public/data/games-snapshot.json`);
  console.log(`图片镜像：成功 ${mirrored} 张，失败 ${failed} 张（失败项保留远程地址，不影响快照生成）`);
} catch (error) {
  console.error(`同步失败：${error instanceof Error ? error.message : String(error)}（旧快照保留）`);
  process.exit(1);
}
