# 数据库备份与恢复

Supabase 免费计划**没有自动备份**，所以做了两套：

| 方案 | 位置 | 保留 | 依赖 |
|---|---|---|---|
| ① 库里快照（**主用**） | `public.backup_snapshots`（jsonb） | 30 天 | `pg_cron`，在数据库内部 |
| ② GitHub Actions 导出 | artifact `supabase-backup-<run_id>` | 90 天 | GitHub cron（**当前不触发**，见下） |

> ⚠️ 2026-12-10 实测：本仓库的 GitHub Actions cron 完全不触发（`event=schedule` 的 run 数为 0），
> 所以 ② 目前只能手动 `Run workflow`。① 是为了绕开这个问题加的，已验证 pg_cron 准点执行。

## 方案①：库内快照（当前主用）

`supabase/pg-cron-fallback.sql` 已在远端执行，装好 `pg_cron` + `pg_net`，并登记两个任务：

| 任务 | 时间 | 作用 |
|---|---|---|
| `jcgame-backup` | 每天 18:43 UTC（北京 02:43） | 调 `public.snapshot_tables()` 快照 8 张表 |
| `jcgame-keepalive` | 每天 02:17 UTC（北京 10:17） | `pg_net` 打一次自己的 REST 接口，防止项目被暂停 |

快照表 `public.backup_snapshots`：`taken_at / table_name / row_count / payload(jsonb)`，开启 RLS 且不给 `anon`、`authenticated` 任何权限。

```sql
-- 看有哪些快照
select taken_at, table_name, row_count
from public.backup_snapshots order by taken_at desc, table_name limit 40;

-- 把某天某表的快照取出来看
select jsonb_pretty(payload) from public.backup_snapshots
where table_name = 'games' order by taken_at desc limit 1;

-- 从快照恢复单条作品（按 slug upsert 回去）
insert into public.games
select * from jsonb_populate_record(null::public.games,
  (select jsonb_array_elements(payload) from public.backup_snapshots
   where table_name = 'games' and payload @> '[{"slug":"dash-dash"}]'::jsonb
   order by taken_at desc limit 1));
```

改动或重跑：`npx supabase db query --remote=<ref> --yes -f supabase/pg-cron-fallback.sql`（可重复执行，会先 `unschedule` 再建）。

## 方案②：GitHub Actions 导出 JSON

`.github/workflows/backup.yml`，每天 UTC 18:43（北京 02:43）跑一次，也可在 Actions 页面手动触发（`Run workflow`）。

用仓库 Secret `SUPABASE_SECRET_KEY`（`sb_secret_...`）走 REST 导出以下表：

| 表 | 内容 |
|---|---|
| `games` | 作品元数据（标题、简介、封面地址、下载信息、审核状态…） |
| `creators` | 创作者档案 |
| `comments` | 留言与回复 |
| `profiles` | 用户资料 |
| `user_games` / `follows` | 收藏、点赞、关注 |
| `drafts` | 草稿 |
| `game_reports` | 举报记录 |

产物是 `supabase-backup-<run_id>` artifact，保留 **90 天**。下载位置：仓库 **Actions → 对应运行 → 页面底部 Artifacts**。

> 注意：备份只含**数据库**。Storage 里的安装包、封面、截图不在备份范围内——它们本来也不会因为删作品而消失，属于另一套数据。

## 恢复一条作品

假设你误删了某款游戏，从最近一次 artifact 里找到 `games.json`，把对应那一条发回 Supabase：

```bash
KEY=$(grep VITE_SERVICE_ROLE_KEY .env.local | cut -d= -f2 | tr -d '\r')

# 先确认要恢复的 slug
jq -r '.[] | "\(.slug)\t\(.title_cn)\t\(.review_state)"' games.json

# 只把匹配的那一条组装成数组
jq '[.[] | select(.slug == "dash-dash-xxxx")]' games.json > one.json

curl -sS -X POST "https://hvnfewrdzvhpazfwducc.supabase.co/rest/v1/games" \
  -H "apikey: $KEY" -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -H "Prefer: resolution=merge-duplicates" \
  --data-binary @one.json
```

`Prefer: resolution=merge-duplicates` 让同样的 slug 走 upsert，重复执行不会报主键冲突。

恢复其它表同理，把表名和 `slug` 换成对应主键即可（`creators` 用 `handle`，`comments` 用 `id`）。

## 恢复时要注意的两件事

1. **外键顺序**：`comments` / `user_games` / `game_reports` 都引用 `games.slug`，先恢复 `games`，再恢复这些。
2. **审核状态**：直接用 secret key 写库不会经过 `guard_game_review` 触发器（该触发器只对 anon/authenticated 生效），所以恢复出来是原来的 `review_state`，不会被强制打回 `pending`。

## 定期检查

Artifacts 90 天后自动清理。如果要更长期保留，可以把 `backup/` 提交到一个独立分支，或者在 artifact 快过期前手动下载一份存本地。
