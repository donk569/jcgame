-- =====================================================================
-- 草稿上限：每个用户最多 12 条（与前端 store 的 slice(0, 12) 一致）
-- 前端本地只保留 12 条草稿，但 anon key 公开，登录用户可以直接调 REST
-- 往 drafts 表无限塞数据；这里在库层兜底。
-- 幂等：可重复执行。
-- =====================================================================

create or replace function public.guard_draft_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.drafts d where d.owner = new.owner) >= 12 then
    raise exception 'drafts per user are limited to 12' using errcode = '23514';
  end if;
  return new;
end $$;

revoke all on function public.guard_draft_limit() from public, anon, authenticated;

drop trigger if exists guard_draft_limit on public.drafts;
create trigger guard_draft_limit
  before insert on public.drafts
  for each row
  execute function public.guard_draft_limit();
