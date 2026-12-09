# 数据库备份与恢复

Supabase 免费计划**没有自动备份**，所以用 GitHub Actions 每天导出一份 JSON。

## 备份怎么产生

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
