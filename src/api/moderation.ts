import { useEffect, useState } from 'react';
import { supabase } from './supabase';

export interface Submission {
  slug: string;
  title: string;
  status: 'pending' | 'approved' | 'rejected' | 'hidden';
  note: string | null;
}

export interface ReviewItem extends Omit<Submission, 'note'> {
  launch_url: string | null;
  package_path: string | null;
  package_name: string | null;
  description: string[];
  cover: string;
  shots: string[];
  reasons: string[];
}

/**
 * 审核员标记可能以两种形态出现在 JWT 里：
 * - 布尔 true（app_metadata 里存 JSON true）
 * - 字符串 "true"（SQL 侧 is_jcgame_moderator() 用 ->> 比较，写字符串也能通过）
 * 之前只认 === true，导致后台写成 "true" 时前端永远看不到入口。
 */
function readModeratorFlag(meta: Record<string, unknown> | undefined | null): boolean {
  const value = meta?.jcgame_moderator;
  return value === true || value === 'true';
}

export function useCanModerate() {
  const [allowed, setAllowed] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    const apply = (session: { user?: { app_metadata?: Record<string, unknown> } } | null) => {
      setAllowed(readModeratorFlag(session?.user?.app_metadata));
    };
    // onAuthStateChange 订阅时会立刻回调一次 INITIAL_SESSION，已有登录态也能读到
    const { data } = supabase.auth.onAuthStateChange((_event, session) => apply(session));
    void supabase.auth.getSession().then(({ data: current }) => apply(current.session));
    return () => data.subscription.unsubscribe();
  }, []);
  return allowed;
}

export async function fetchMySubmissions(): Promise<Submission[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('my_submissions');
  if (error) throw error;
  return data;
}

/** 审核队列单次加载上限；网络被墙住时不会无限停在「正在读取审核队列…」 */
const REVIEW_QUEUE_TIMEOUT_MS = 8000;

export async function fetchReviewQueue(): Promise<ReviewItem[]> {
  if (!supabase) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REVIEW_QUEUE_TIMEOUT_MS);
  try {
    const { data, error } = await supabase.rpc('review_queue').abortSignal(controller.signal);
    if (error) throw error;
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 审核队列加载失败的分类提示：之前所有失败都吞成「请重试」，
 * 分不清是网络连不上、session 过期还是数据库函数出问题。
 */
export function reviewQueueErrorMessage(error: unknown): string {
  const raw = error instanceof Error
    ? error.message
    : String((error as { message?: string } | null)?.message ?? error ?? '');
  const code = String((error as { code?: string } | null)?.code ?? '');
  if (code === '42501' || /moderator required|permission denied/i.test(raw)) {
    return '当前账号没有审核权限：请确认审核员标记已生效，退出后重新登录再试。';
  }
  if (code === 'PGRST202' || code === '42883' || /could not find the function|schema cache/i.test(raw)) {
    return '审核接口还没就绪：请管理员确认已执行 supabase/moderation.sql。';
  }
  if (/Failed to fetch|fetch failed|NetworkError|network|timeout|aborted|Load failed/i.test(raw)) {
    return '连不上服务器，审核队列没加载出来：请检查网络（国内需代理访问 Supabase）后点「刷新队列」重试。';
  }
  return `无法加载审核队列，请重试。${raw ? `（${raw}）` : ''}`;
}

export async function setGameReview(slug: string, status: Submission['status'], note: string) {
  if (!supabase) throw new Error('当前环境无法审核作品');
  const { error } = await supabase.rpc('set_game_review', { p_slug: slug, p_status: status, p_note: note });
  if (error) throw error;
}

export async function reportGame(slug: string, reason: string) {
  if (!supabase) throw new Error('当前环境无法提交举报');
  const { error } = await supabase.rpc('report_game', { p_slug: slug, p_reason: reason });
  if (error) throw error;
}
