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

export async function fetchReviewQueue(): Promise<ReviewItem[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('review_queue');
  if (error) throw error;
  return data;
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
