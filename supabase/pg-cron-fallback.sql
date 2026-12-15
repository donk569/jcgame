-- ============================================================
-- 数据库侧兜底定时任务（pg_cron + pg_net）
--
-- 为什么需要这份文件：
--   2026-12-10 实测发现，本仓库的 GitHub Actions cron 完全不触发
--   （3 个 workflow 状态 active、YAML 正确、Actions 已启用，但
--   `actions/runs?event=schedule` 的 total_count 一直是 0；
--   临时探针 `*/10 * * * *` 在 07:00 边界过后 8 分钟仍无 run）。
--   也就是说「每日备份 / 保活 / 探活」三条其实一直没跑过。
--
-- 这份 SQL 把「备份」和「保活」搬到数据库内部，不再依赖 GitHub：
--   * 备份：每天把关键表快照成 jsonb 存进 backup_snapshots，保留 30 天
--   * 保活：每天用 pg_net 打一次自己的 REST 接口，制造真实 API 活动
--
-- 用法（二选一，可重复执行）：
--   a) npx supabase db query --remote=hvnfewrdzvhpazfwducc --yes -f supabase/pg-cron-fallback.sql
--   b) Supabase Dashboard → SQL Editor → 整份粘贴执行
-- 状态：2026-12-10 已在远端执行；pg_cron 自测任务实测 07:19 / 07:20 UTC 两次准点执行。
--
-- 探活（首页/详情页 200 检查）无法在库里做，仍留在 GitHub Actions，
-- 需要时手动 workflow_dispatch 或等 GitHub 侧 cron 恢复。
-- ============================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- ------------------------------------------------------------
-- 1. 快照表：只给 postgres / service_role 用，不给前端任何权限
-- ------------------------------------------------------------
create table if not exists public.backup_snapshots (
  id          bigserial primary key,
  taken_at    timestamptz not null default now(),
  table_name  text        not null,
  row_count   bigint      not null,
  payload     jsonb       not null
);

create index if not exists backup_snapshots_taken_idx
  on public.backup_snapshots (taken_at desc);
create index if not exists backup_snapshots_table_idx
  on public.backup_snapshots (table_name, taken_at desc);

alter table public.backup_snapshots enable row level security;
revoke all on public.backup_snapshots from anon, authenticated;

-- ------------------------------------------------------------
-- 2. 快照函数：逐表 jsonb_agg，缺表跳过，最后清理 30 天前
-- ------------------------------------------------------------
create or replace function public.snapshot_tables()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  targets text[] := array[
    'games', 'creators', 'comments', 'profiles',
    'user_games', 'follows', 'drafts', 'game_reports'
  ];
  t       text;
  payload jsonb;
  cnt     bigint;
begin
  foreach t in array targets loop
    begin
      execute format(
        'select coalesce(jsonb_agg(x), ''[]''::jsonb), count(*) from public.%I x', t
      ) into payload, cnt;

      insert into public.backup_snapshots (table_name, row_count, payload)
      values (t, cnt, payload);
    exception
      when undefined_table then
        raise notice '跳过不存在的表：%', t;
    end;
  end loop;

  delete from public.backup_snapshots
  where taken_at < now() - interval '30 days';
end;
$$;

revoke all on function public.snapshot_tables() from public, anon, authenticated;

-- ------------------------------------------------------------
-- 3. 排期（pg_cron 一律按 UTC）
--    备份 18:43 UTC = 北京 02:43；保活 02:17 UTC = 北京 10:17
-- ------------------------------------------------------------
do $$
begin
  perform cron.unschedule('jcgame-backup');
exception when others then null;
end $$;

do $$
begin
  perform cron.unschedule('jcgame-keepalive');
exception when others then null;
end $$;

select cron.schedule('jcgame-backup', '43 18 * * *', $job$select public.snapshot_tables()$job$);

-- publishable key 是公开的（前端 bundle 里本来就有），放这里不构成泄密
select cron.schedule(
  'jcgame-keepalive',
  '17 2 * * *',
  $job$select net.http_get(
    url     := 'https://hvnfewrdzvhpazfwducc.supabase.co/rest/v1/games?select=slug&limit=1',
    headers := jsonb_build_object('apikey', 'sb_publishable_OBtd5voovLX4hd3zVnAOkQ_dUNld3Ne')
  )$job$
);

-- ------------------------------------------------------------
-- 4. 立刻跑一次，验证函数本身没问题（不等明天）
-- ------------------------------------------------------------
select public.snapshot_tables();

-- ------------------------------------------------------------
-- 5. 自检
-- ------------------------------------------------------------
-- 排期是否登记成功（应看到 jcgame-backup / jcgame-keepalive 两行）
select jobid, jobname, schedule, active from cron.job order by jobid;

-- 本次快照结果
select table_name, row_count, taken_at
from public.backup_snapshots
order by taken_at desc, table_name
limit 20;

-- 出问题时看最近一次执行日志
-- select * from cron.job_run_details order by start_time desc limit 10;
