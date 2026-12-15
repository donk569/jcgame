/**
 * 数据访问层：全站唯一的数据入口。
 *
 * 三种模式（按 VITE_DATA_SOURCE 决定）：
 *   mock   —— 全部读 src/api/mock.ts（离线可用，零配置）
 *   remote —— 只读 Supabase 公开作品
 *   auto   —— 有配置就用远程，没有就用 mock
 *
 * 关键设计：远程数据通过「快照 + 订阅」注入，
 * 页面拿到的永远是同步数据，useSyncExternalStore 负责在远端到达后刷新。
 * 所以接后端不需要改任何页面代码。
 */
import {
  mockGames,
  mockCreators,
  mockCategories,
  mockEngines,
  mockRunModes,
  mockEngineBuildGuide,
  mockCurrentUser,
} from './mock';
import type {
  Game, Creator, Category, EngineOption, RunModeOption, EngineBuildGuide, CurrentUser,
} from './types';
import { HAS_BACKEND } from './supabase';
import * as backend from './backend';
import { rowToCreator, rowToGame } from './backend';

/** 数据源开关 */
export const DATA_SOURCE: 'mock' | 'remote' | 'auto' = (() => {
  const v = import.meta.env.VITE_DATA_SOURCE;
  return v === 'remote' || v === 'auto' ? v : 'mock';
})();

/** 远程是否启用（有配置且开关打开） */
export const USE_REMOTE = DATA_SOURCE !== 'mock' && HAS_BACKEND;

/* ------------------------------------------------------------------ */
/* 远端快照：订阅式注入                                                */
/* ------------------------------------------------------------------ */

export interface RemoteSnapshot {
  games: Game[];
  creators: Creator[];
  loaded: boolean;
  error: string | null;
  /** true = 连不上远端，正在用构建期生成的静态快照兜底（登录/留言/下载等写操作不可用） */
  fallback?: boolean;
}

let snapshot: RemoteSnapshot = {
  games: USE_REMOTE ? [] : mockGames,
  creators: USE_REMOTE ? [] : mockCreators,
  loaded: false,
  error: null,
  fallback: false,
};

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function subscribeRemote(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getRemoteSnapshot(): RemoteSnapshot {
  return snapshot;
}

/**
 * 拉一次远端数据。失败时清空快照并记录错误。
 * 只在远端模式下有意义。
 */
/** 远端请求超时（毫秒）。 */
const REMOTE_TIMEOUT = 4000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('远端请求超时')), ms)),
  ]);
}

let pendingRefresh: Promise<void> | undefined;

export function refreshRemote(): Promise<void> {
  if (!USE_REMOTE) return Promise.resolve();
  pendingRefresh ??= loadRemote().finally(() => { pendingRefresh = undefined; });
  return pendingRefresh;
}

/**
 * 静态兜底快照：构建前由 `npm run sync:games` 从线上导出的
 * public/data/games-snapshot.json（含已镜像到站内的封面/截图）。
 * 访客网络连不上 *.supabase.co 时，至少还能看到作品目录与详情。
 */
async function loadStaticFallback(): Promise<{ games: Game[]; creators: Creator[] } | null> {
  try {
    const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    const response = await fetch(`${base}data/games-snapshot.json`, { cache: 'no-store' });
    if (!response.ok) return null;
    const json = (await response.json()) as { games?: unknown; creators?: unknown };
    if (!Array.isArray(json.games) || json.games.length === 0) return null;
    return {
      games: (json.games as backend.DbGame[]).map(rowToGame),
      creators: Array.isArray(json.creators) ? (json.creators as backend.DbCreator[]).map(rowToCreator) : [],
    };
  } catch {
    return null;
  }
}

async function loadRemote(): Promise<void> {
  try {
    const [games, creators] = await withTimeout(
      Promise.all([backend.fetchGames(), backend.fetchCreators()]),
      REMOTE_TIMEOUT,
    );
    snapshot = {
      games,
      creators,
      loaded: true,
      error: null,
      fallback: false,
    };
  } catch (e) {
    const fallback = await loadStaticFallback();
    if (fallback) {
      snapshot = {
        games: fallback.games,
        creators: fallback.creators,
        loaded: true,
        error: null,
        fallback: true,
      };
    } else {
      snapshot = {
        games: [],
        creators: [],
        loaded: true,
        error: e instanceof Error ? e.message : String(e),
        fallback: false,
      };
    }
  }
  emit();
}

/* ------------------------------------------------------------------ */
/* 查询函数                                                            */
/* ------------------------------------------------------------------ */

export function getGames(): Game[] {
  return USE_REMOTE ? snapshot.games : mockGames;
}

export function getGame(slug: string): Game | undefined {
  return getGames().find((g) => g.slug === slug);
}

export function getCreator(handle: string): Creator | undefined {
  return getCreators().find((c) => c.handle === handle);
}

export function getCreators(): Creator[] {
  return USE_REMOTE ? snapshot.creators : mockCreators;
}

export function gamesByCreator(handle: string): Game[] {
  return getGames().filter((g) => g.studio.handle === handle);
}

export function categoryCount(name: string): number {
  return getGames().filter((g) => g.categories.includes(name)).length;
}

export function getAllTags(): string[] {
  return Array.from(new Set(getGames().flatMap((g) => g.tags))).sort();
}

export function getCategories(): Category[] {
  return mockCategories;
}

export function getEngines(): EngineOption[] {
  return mockEngines;
}

export function getRunModes(): RunModeOption[] {
  return mockRunModes;
}

export function getEngineBuildGuide(): EngineBuildGuide {
  return mockEngineBuildGuide;
}

export function getCurrentUser(): CurrentUser {
  return mockCurrentUser;
}
