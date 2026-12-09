-- =============================================================
-- 作者彻底删除自己的作品
--
-- 之前只有 set_my_game_state('hidden')，作品会一直堆在库里。
-- 这里给作者一个真正的删除入口：校验 owner 后直接删行。
--
-- 关联数据依赖外键 ON DELETE CASCADE 一并清理：
--   comments.game_slug      → cascade
--   user_games.slug         → cascade
--   game_reports.slug       → cascade
-- 私有桶里的安装包文件不会随行删除（storage 对象独立），
-- 需要时再单独清理；公开桶的封面/截图同理。
--
-- 可重复执行。
-- =============================================================

create or replace function public.delete_my_game(p_slug text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'login required' using errcode = '42501';
  end if;

  delete from public.games g
  where g.slug = p_slug and g.owner = auth.uid();

  if not found then
    raise exception 'not found or not owner' using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.delete_my_game(text) from public, anon;
grant execute on function public.delete_my_game(text) to authenticated;
