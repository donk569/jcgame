# JCGame 项目进度汇总

> 更新时间：2026-12-09
> 依据：逐文件核对 `src/` 与 `supabase/` 实际代码
> 线上地址：https://donk569.github.io/jcgame/

---

## 一、总览

| 指标 | 状态 |
|---|---|
| 核心骨架与前后端链路 | 已打通（支持 Supabase 远端模式与本地回落模式） |
| 认证与账号系统 | 完整（邮箱注册/登录 + 滑块验证码 + 找回密码 + 换绑邮箱 + GitHub OAuth） |
| 创作者发布与管理 | 完整（上传发布、编辑、追加版本、下架/重审、草稿、资料持久化） |
| 玩家互动与分发 | 完整（iframe 网页试玩、私有桶签名下载、评论与回复、举报、收藏/点赞/关注） |
| 审核、通知与统计 | 完整（审核队列/状态流转、站内通知收件箱、7 日流量与累计统计） |

---

## 二、已完成模块

1. **认证与安全**
   - `/login` 与 `/register` 分离，邮箱密码 + GitHub OAuth（PKCE）+ 密码重置（`/reset-password`，兼容 PKCE 与 hash token）+ 工作台换绑邮箱。
   - 服务端滑块拼图人机验证（`supabase/captcha.sql`）与 `auth.users` BEFORE INSERT Trigger 原子消费校验。
2. **发布与作品管理（`Upload.tsx`、`manage.ts`、`MySubmissions.tsx`）**
   - 封面、多截图上传至公开桶 `games`，客户端安装包上传至私有桶 `game-builds`。
   - 支持编辑已发布/被驳回/下架作品、追加版本更新日志、下架与重新提交审核。
3. **试玩、下载与评论（`PlayModal.tsx`、`GameDownload.tsx`、`GameComments.tsx`）**
   - 网页游戏通过沙箱 `iframe`（`sandbox="allow-scripts allow-pointer-lock"`）加载独立 HTTPS 入口，支持重载、全屏与键盘焦点迁移。
   - 客户端构建通过限时签名 URL 分发，记录试玩/下载活跃统计。
   - 详情页支持分页浏览留言与发布留言；工作台支持内联回复与编辑回复。
4. **搜索、审核与通知（`SearchDialog.tsx`、`Moderation.tsx`、`NotificationInbox.tsx`、`ReportGame.tsx`）**
   - 接入 Postgres 全文检索 RPC（`search_games`），失败时自动回落本地搜索。
   - 审核工作台（`/moderation`）与举报入口；站内通知支持未读标记与分页。
5. **SEO 与静态预渲染（`scripts/prerender.mjs`、`scripts/sync-games.mjs`、`src/lib/pageMeta.ts`）**
   - 构建时为每款已上架游戏生成专属 `og:title` / `og:description` / `og:image` 静态入口。

6. **数据真实性（2026-11-25/26 打磨轮）**
   - 首页与探索页的款数、开发者数、引擎数、分类/引擎计数全部改为按真实数据计算；热门榜按 `plays` 排序（不再用硬编码下标）。
   - 工作台资料保存走真实异步落库（昵称校验、保存中态、失败提示），`hydrate` 时同步远端显示名；评论回复改为内联表单。
   - 「注销账号」占位改为真实的「下架全部并停用」（批量置 `hidden` + 退出登录）。
   - 发布页校验失败自动定位到出错步骤并给出具体原因；全站「演示环境」文案清理，移除未使用的 `lucide-react`。

---

## 三、已明确的平台边界（按设计保留）

- **网页试玩容器**：采用独立 HTTPS 地址 + 沙箱 `iframe` 嵌入运行，ZIP 自动解压托管属于后续独立基础设施阶段。
- **彻底删号**：前端支持一键下架名下全部公开作品并退出登录；物理删除 `auth.users` 需服务端 `service_role` 权限（不下放给客户端）。
- **国内直连**：`*.supabase.co` 在无代理环境下可能连接受阻，应用层保留超时检测与本地回落，保证页面不白屏。

---

## 四、部署流程（必须按顺序，别直接 commit site）

```bash
npm run build:gh                  # 子路径构建 + 14 个 game/<slug>/ 预渲染 + 404.html/.nojekyll
node scripts/copy-dist.mjs        # dist → site（build:gh 不含这一步）
cd site && git add -A && git commit -m "deploy: xxx" && git push -f origin gh-pages
```

**坑**：`npm run build` 是**根路径**构建（资源引用 `/assets/...`），跑完再 `copy-dist` 会把 `site/` 冲成根路径版，并在 `site` 工作副本里把 14 个 `game/*/index.html` 显示为删除。一旦在这种状态下提交，线上子路径资源 404 + 社交分享卡片全丢。发布前务必确认：`site/index.html` 引用 `/jcgame/assets/...`、`site/game/` 下有 14 个目录。

推送 GitHub 需走代理：`git -c http.proxy=http://127.0.0.1:7897 push ...`。

