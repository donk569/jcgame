/**
 * 后端数据源：把 Supabase 的行（snake_case）映射成前端契约（camelCase）。
 *
 * 页面层永远只认 '@/api/types' 里的形状，这里的转换是唯一的边界。
 */
import { supabase, HAS_BACKEND } from './supabase';
import type { Game, Creator, Comment, Draft, DraftForm } from './types';

export interface DbGame {
  slug: string;
  title: string;
  title_cn: string;
  tagline: string;
  description: unknown;
  studio: unknown;
  engine: string;
  engine_version: string;
  categories: unknown;
  tags: unknown;
  run_mode: string;
  platforms: unknown;
  version: string;
  updated_at: string | null;
  released_at: string | null;
  plays: number;
  likes: number;
  price: string;
  cover: string;
  keyart: string | null;
  shots: unknown;
  web_build: unknown;
  download: unknown;
  changelog: unknown;
  featured: boolean;
  owner: string | null;
  review_state?: string | null;
}

const arr = <T,>(v: unknown, fallback: T[] = []): T[] => (Array.isArray(v) ? (v as T[]) : fallback);

/**
 * 远端存的图片是相对路径（covers/xx.webp），前端要拼回 /art/。
 * 如果已经是完整 URL（上传后存的对象存储地址）就原样返回。
 */
const asset = (p: string | null | undefined): string => {
  if (!p) return '';
  if (/^(https?:)?\/\//.test(p) || p.startsWith('data:')) return p;
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  return `${base}art/${p.replace(/^\//, '')}`;
};

export function rowToGame(r: DbGame): Game {
  const studio = (r.studio ?? {}) as { name?: string; handle?: string };
  return {
    slug: r.slug,
    title: r.title,
    titleCn: r.title_cn,
    tagline: r.tagline ?? '',
    description: arr<string>(r.description),
    studio: { name: studio.name ?? '', handle: studio.handle ?? '' },
    engine: r.engine ?? '',
    engineVersion: r.engine_version ?? '',
    categories: arr<string>(r.categories),
    tags: arr<string>(r.tags),
    runMode: (r.run_mode === 'download' ? 'download' : 'web') as Game['runMode'],
    platforms: arr<string>(r.platforms),
    version: r.version ?? '0.1.0',
    updatedAt: r.updated_at ?? '',
    releasedAt: r.released_at ?? '',
    plays: r.plays ?? 0,
    likes: r.likes ?? 0,
    price: (r.price === 'paid' ? 'paid' : 'free') as Game['price'],
    cover: asset(r.cover),
    keyart: r.keyart ? asset(r.keyart) : undefined,
    shots: arr<string>(r.shots).map(asset),
    webBuild: (r.web_build as Game['webBuild']) ?? undefined,
    download: (r.download as Game['download']) ?? undefined,
    changelog: arr<Game['changelog'] extends (infer T)[] | undefined ? T : never>(r.changelog),
    featured: r.featured ?? false,
    reviewState: r.review_state === 'pending' || r.review_state === 'approved' || r.review_state === 'rejected' || r.review_state === 'hidden'
      ? r.review_state
      : undefined,
  };
}

export interface DbCreator {
  handle: string;
  name: string;
  bio: string;
  followers: number;
  since: string | null;
  location: string | null;
  accent: string | null;
  links: unknown;
}

export function rowToCreator(r: DbCreator): Creator {
  return {
    handle: r.handle,
    name: r.name,
    bio: r.bio ?? '',
    followers: r.followers ?? 0,
    since: r.since ?? '',
    location: r.location ?? '',
    links: arr<{ label: string; url: string }>(r.links),
    accent: r.accent ?? '#f0603c',
  };
}

/* ------------------------------------------------------------------ */
/* 查询                                                                */
/* ------------------------------------------------------------------ */

export async function fetchGames(): Promise<Game[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('games').select('*').order('released_at', { ascending: false });
  if (error) throw error;
  return (data as DbGame[]).map(rowToGame);
}

export async function fetchGameBySlug(slug: string, signal: AbortSignal): Promise<Game | undefined> {
  if (!supabase) return undefined;
  const { data, error } = await supabase.from('games').select('*').eq('slug', slug).abortSignal(signal).maybeSingle();
  if (error) throw error;
  return data ? rowToGame(data as DbGame) : undefined;
}

export async function searchGames(query: string, limit: number, offset: number, signal: AbortSignal): Promise<Game[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('search_games', {
    search_query: query,
    page_size: limit,
    page_offset: offset,
  }).abortSignal(signal);
  if (error) throw error;
  return (data as DbGame[]).map(rowToGame);
}

export async function fetchCreators(): Promise<Creator[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('creators').select('*');
  if (error) throw error;
  return (data as DbCreator[]).map(rowToCreator);
}

/* ------------------------------------------------------------------ */
/* 草稿                                                                */
/* ------------------------------------------------------------------ */

export interface DbDraft {
  id: string;
  owner: string;
  title: string;
  payload: unknown;
  progress: number;
  updated_at: string;
}

export function rowToDraft(r: DbDraft): Draft {
  const payload = (r.payload ?? {}) as Partial<DraftForm>;
  return {
    id: r.id,
    progress: r.progress ?? 0,
    form: {
      title: payload.title ?? r.title ?? '',
      titleEn: payload.titleEn ?? '',
      tagline: payload.tagline ?? '',
      developer: payload.developer ?? '',
      cats: arr<string>(payload.cats),
      tags: arr<string>(payload.tags),
      coverName: payload.coverName ?? '',
      shotNames: arr<string>(payload.shotNames),
      runMode: (payload.runMode === 'download' ? 'download' : 'web') as 'web' | 'download',
      engine: payload.engine ?? '',
      engineOther: payload.engineOther ?? '',
      version: payload.version ?? '0.1.0',
      changelog: payload.changelog ?? '',
      savedAt: r.updated_at?.slice(0, 16).replace('T', ' ') ?? '',
    },
  };
}

export async function fetchDrafts(): Promise<Draft[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('drafts').select('*').order('updated_at', { ascending: false });
  if (error) throw error;
  return (data as DbDraft[]).map(rowToDraft);
}

export async function insertDraft(form: DraftForm, progress: number): Promise<void> {
  if (!supabase) return;
  // 同名草稿覆盖：本地是按标题去重的，远端如果只 insert，
  // 每点一次「保存草稿」就多一条同名草稿（RLS 保证只删自己的）
  const title = form.title.trim();
  if (title) {
    const { error: clearError } = await supabase.from('drafts').delete().eq('title', title);
    if (clearError) throw clearError;
  }
  const { error } = await supabase.from('drafts').insert({
    title: form.title,
    payload: form,
    progress,
  });
  if (error) throw error;
}

export async function deleteDraft(id: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('drafts').delete().eq('id', id);
  if (error) throw error;
}

/* ------------------------------------------------------------------ */
/* 收藏 / 点赞 / 关注                                                 */
/* ------------------------------------------------------------------ */

export async function fetchUserGames(userId: string): Promise<{ saved: string[]; liked: string[] }> {
  if (!supabase) return { saved: [], liked: [] };
  const { data, error } = await supabase.from('user_games').select('*').eq('user_id', userId);
  if (error) throw error;
  const rows = data ?? [];
  return {
    saved: rows.filter((r) => r.saved).map((r) => r.slug),
    liked: rows.filter((r) => r.liked).map((r) => r.slug),
  };
}

export async function setUserGame(userId: string, slug: string, field: 'saved' | 'liked', on: boolean): Promise<void> {
  if (!supabase) return;
  const { data: existing } = await supabase
    .from('user_games')
    .select('*')
    .eq('user_id', userId)
    .eq('slug', slug)
    .maybeSingle();
  if (existing) {
    const { error } = await supabase
      .from('user_games')
      .update({ [field]: on })
      .eq('user_id', userId)
      .eq('slug', slug);
    if (error) throw error;
  } else {
    const { error } = await supabase
      .from('user_games')
      .insert({ user_id: userId, slug, [field]: on });
    if (error) throw error;
  }
}

export async function fetchFollowing(userId: string): Promise<string[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from('follows').select('handle').eq('user_id', userId);
  if (error) throw error;
  return (data ?? []).map((r) => r.handle as string);
}

export async function setFollowing(userId: string, handle: string, on: boolean): Promise<void> {
  if (!supabase) return;
  if (on) {
    const { error } = await supabase.from('follows').insert({ user_id: userId, handle });
    if (error) throw error;
  } else {
    const { error } = await supabase.from('follows').delete().eq('user_id', userId).eq('handle', handle);
    if (error) throw error;
  }
}

/* ------------------------------------------------------------------ */
/* 资料                                                                */
/* ------------------------------------------------------------------ */

export async function fetchProfile(userId: string): Promise<{ name: string; bio: string; site: string } | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { name: data.name, bio: data.bio ?? '', site: data.site ?? '' };
}

export async function saveProfile(
  userId: string,
  handle: string,
  profile: { name: string; bio: string; site: string },
): Promise<void> {
  if (!supabase) return;
  const { data: existing } = await supabase.from('profiles').select('id').eq('id', userId).maybeSingle();
  if (existing) {
    const { error } = await supabase.from('profiles').update(profile).eq('id', userId);
    if (error) throw error;
  } else {
    const { error } = await supabase.from('profiles').insert({ id: userId, handle, ...profile });
    if (error) throw error;
  }
}

/* ------------------------------------------------------------------ */
/* 发布                                                                */
/* ------------------------------------------------------------------ */

export async function insertGame(game: Game, ownerId: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.from('games').insert({
    slug: game.slug,
    title: game.title,
    title_cn: game.titleCn,
    tagline: game.tagline,
    description: game.description,
    studio: game.studio,
    engine: game.engine,
    engine_version: game.engineVersion,
    categories: game.categories,
    tags: game.tags,
    run_mode: game.runMode,
    platforms: game.platforms,
    version: game.version,
    updated_at: game.updatedAt,
    released_at: game.releasedAt,
    plays: game.plays,
    likes: game.likes,
    price: game.price,
    cover: game.cover,
    keyart: game.keyart ?? null,
    shots: game.shots ?? [],
    web_build: game.webBuild ?? null,
    download: game.download ?? null,
    changelog: game.changelog ?? [],
    featured: false,
    review_state: 'pending',
    owner: ownerId,
  });
  if (error) throw error;
}

/* ------------------------------------------------------------------ */
/* 留言                                                                */
/* ------------------------------------------------------------------ */

export interface DbComment {
  id: string;
  game_slug: string | null;
  author_name: string;
  body: string;
  reply: string | null;
  created_at: string;
}

export function rowToComment(r: DbComment): Comment {
  return {
    id: r.id,
    name: r.author_name,
    text: r.body,
    time: r.created_at?.slice(0, 10) ?? '',
    target: r.game_slug ?? '',
    unread: !r.reply,
    reply: r.reply ?? undefined,
  };
}

const COMMENT_FIELDS = 'id,game_slug,author_name,body,reply,created_at';

export async function fetchComments(gameSlug?: string): Promise<Comment[]> {
  if (!supabase) return [];
  let q = supabase.from('comments').select(COMMENT_FIELDS).order('created_at', { ascending: false });
  if (gameSlug) q = q.eq('game_slug', gameSlug);
  const { data, error } = await q;
  if (error) throw error;
  return (data as DbComment[]).map(rowToComment);
}

export async function fetchCommentPage(gameSlug: string, offset: number, pageSize: number) {
  if (!supabase) return { comments: [], hasMore: false };
  const { data, error } = await supabase
    .from('comments')
    .select(COMMENT_FIELDS)
    .eq('game_slug', gameSlug)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(offset, offset + pageSize);
  if (error) throw error;
  return { comments: data.slice(0, pageSize).map(rowToComment), hasMore: data.length > pageSize };
}

export async function fetchCreatorComments(ownerId: string): Promise<Comment[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('comments')
    .select(`${COMMENT_FIELDS},games!inner(owner)`)
    .eq('games.owner', ownerId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(100);
  if (error) throw error;
  return data.map(rowToComment);
}

export async function insertComment(gameSlug: string, body: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('post_game_comment', { p_game_slug: gameSlug, p_body: body });
  if (error) throw error;
}

export async function replyComment(id: string, reply: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.rpc('reply_to_game_comment', { p_comment_id: id, p_reply: reply });
  if (error) throw error;
}

export { HAS_BACKEND };

/* ------------------------------------------------------------------ */
/* 文件存储（Supabase Storage，桶名 games，公开读）                    */
/* ------------------------------------------------------------------ */

const BUCKET = 'games';

export interface UploadResult {
  /** 可直接访问的公开地址 */
  url: string;
  /** 桶内路径，删除时用 */
  path: string;
  bytes: number;
}

/**
 * 把 storage 的原始错误翻译成用户能看懂的一句话。
 * 之前直接把 error.message 抛出去，用户只看到
 * "new row violates row-level security policy" 这种没法行动的文字。
 */
export function storageErrorMessage(error: unknown, file?: { size: number }): string {
  const raw =
    error instanceof Error
      ? error.message
      : String((error as { message?: string } | null)?.message ?? error ?? '未知错误');
  const size = file ? `（当前 ${(file.size / 1024 / 1024).toFixed(1)} MB）` : '';

  if (/row-level security|not authorized|Unauthorized|403/i.test(raw)) {
    return '没有上传权限：登录会话可能已过期，请退出重新登录后再试';
  }
  if (/too large|maximum allowed size|Payload Too Large|413/i.test(raw)) {
    return `文件超出大小上限${size}，请压缩或分包后重试（免费计划单文件上限 50 MB）`;
  }
  if (/Failed to fetch|NetworkError|network|timeout|aborted/i.test(raw)) {
    return '网络中断，文件没有传完，请检查网络后重试';
  }
  return `上传失败：${raw}`;
}

/**
 * 上传一个文件到 games 桶。
 * 路径规则：<用户id>/<时间戳>-<安全文件名>，避免同名覆盖。
 * onProgress 用于驱动上传进度条（0–100）。
 */
export async function uploadFile(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<UploadResult> {
  if (!supabase) throw new Error('未配置后端');

  const { data: userData } = await supabase.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('登录会话已失效，请重新登录后再上传');
  const safe = file.name.replace(/[^\w.\-]+/g, '_');
  const path = `${uid}/${Date.now()}-${safe}`;

  // Supabase JS 不提供上传进度事件，用一个平滑推进的假进度保证用户体验
  onProgress?.(5);
  let fake = 5;
  const timer = window.setInterval(() => {
    fake = Math.min(fake + Math.random() * 12, 88);
    onProgress?.(Math.round(fake));
  }, 220);

  try {
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
      cacheControl: '31536000',
      upsert: false,
      contentType: file.type || 'application/octet-stream',
    });
    if (error) throw new Error(storageErrorMessage(error, file));
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
    onProgress?.(100);
    return { url: data.publicUrl, path, bytes: file.size };
  } finally {
    window.clearInterval(timer);
  }
}

export async function removeFile(path: string): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.storage.from(BUCKET).remove([path]);
  if (error) throw new Error(storageErrorMessage(error));
}
