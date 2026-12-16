# JCGame 项目进度汇总

> 更新时间：2026-12-15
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

**2026-12-10 补充**：`git push -f` 走这个代理会 `RPC failed; curl 52/56`（直连也被拦），但**普通快进推送正常**。gh-pages 只要远端是本地祖先就别加 `-f`。

---

## 五、运维定时任务（2026-12-10 实测结论）

**结论：本仓库的 GitHub Actions cron 完全不触发。** 三个 workflow（保活/备份/探活）`state=active`、YAML 与 GitHub 上的文件内容一致、Actions 已启用、仓库 public、默认分支 main，但 `actions/runs?event=schedule` 的 `total_count` 恒为 0：

- 12-09 18:43 UTC（备份）、12-09 22:07 UTC（探活）、12-10 02:17 UTC（保活）三个窗口全错过；
- 12-10 另推一个 `*/10 * * * *` 探针，07:00 UTC 边界过后 8 分钟仍无 run，探针已删。

所以这三条目前**只有手动 `workflow_dispatch` 跑过**，等于备份从未真正落过 artifact。

**已落地（2026-12-10 执行并验证）**：`supabase/pg-cron-fallback.sql` —— 把备份与保活搬进数据库（`pg_cron` 1.6.4 + `pg_net` 0.20.4），不再依赖 GitHub。

- `jcgame-backup`（18:43 UTC）：把 games/creators/comments/profiles/user_games/follows/drafts/game_reports 快照成 jsonb 存进 `public.backup_snapshots`，保留 30 天（RLS 开启，anon/authenticated 全无权限）。首次快照已生成 8 行（games 3 条）。
- `jcgame-keepalive`（02:17 UTC）：`pg_net` 打自己的 REST 接口，实测返回 `200 [{"slug":"dash-dash"}]`。
- **调度器本身已验证**：临时登记 `* * * * *` 自测任务，`cron.job_run_details` 在 07:19、07:20 UTC 两次准点 `succeeded`，验证后已清理。

执行命令：`npx supabase db query --remote=hvnfewrdzvhpazfwducc --yes -f supabase/pg-cron-fallback.sql`（可重复执行）。
探活依赖真实浏览器请求，库里做不了，仍留在 GitHub Actions。

---

## 六、边界条件审计（2026-12-10）

原则：前端挡住的规则，数据库也要挡（anon key 公开，任何人都能绕过界面直接写库）；「读不到」和「没有」要区分开，别把网络故障显示成 404 或空列表。

### 库层（`supabase/boundary-constraints.sql`，已执行）

| 对象 | 约束 |
|---|---|
| `games` | title/title_cn 1–60、tagline ≤90、version 1–24、engine ≤30、slug `^[a-z0-9][a-z0-9-]{1,63}$`、categories ≤3 / tags ≤8 / shots ≤8 且必须是数组、`web_build.launchUrl` 只允许 https、`download.file` 只允许 http(s) |
| `profiles` | name 1–40、bio ≤500、site ≤200 |
| `comments` | body / reply 1–1000（与 RPC 校验一致，防将来开写权限时绕过函数） |
| `drafts` | title ≤100 |

回归脚本 `supabase/boundary-tests.sql`：以 `authenticated` 身份跑 13 条越界写入并全部回滚，结果 13/13 符合预期（12 条拦截 + 1 条正常发布放行）。

### 前端

| 问题 | 处理 |
|---|---|
| `?from=` 可传 `//evil.com` | 新增 `src/lib/redirect.ts`，只接受站内相对路径；登录/注册/OAuth 回调三处统一 |
| 断网时 `getSession()` 不 settle，`/me` 永久停在「正在确认登录状态」 | 会话确认加 4s 上限 |
| 网络故障时详情页显示「找不到这个页面」 | `useGame` 区分 failed，故障时提示「暂时读不到」+ 重新加载 |
| 断网时探索页显示「暂无匹配的游戏」 | 改为「暂时读不到作品」，并区分首次加载中 |
| URL 里 `?sort=bogus` 让下拉框空白 | 收敛到已知值 |
| 菜单只能点菜单项关闭 | 点外 / Esc 关闭 |
| 连点两下筛选或试玩会 `showModal` 抛 InvalidStateError | 两处都加 `if (!open)` |
| 发布页校验规则复制了两份 | 收敛成 `collectErrors()`，补长度上限、分类上限、友好错误映射（23505/23514/断网） |
| `download.archiveFallback` 缺字段时详情页白屏 | 当不可信数据处理；`formatBytes`/`formatCount` 对非数字容错 |
| 「下架全部」用 `Promise.all`，一条失败其余白做还直接退出登录 | 改 `allSettled`，有失败就保留登录态并提示 |
| 直接打开 `/explore`、`/me` 等返回 HTTP 404（Pages 无实体文件） | 预渲染 7 个固定路由，`/explore` → 301 → `/explore/` 200 |

### 验证

`npm run smoke:edge`（新增，`scripts/edge-smoke.mjs`）打真实站点跑 15 项：首页数据、非法筛选、404 页、390px 溢出、断网三页错误态、断网 `/me` 不卡死、注册页滑块键盘可调、灯箱 Esc 关闭。2026-12-11 实测 **15/15 通过**，线上 bundle `index-BSmT16j-.js`。

**完整清单见 [`docs/EDGE-CASES.md`](docs/EDGE-CASES.md)**：11 个模块 100+ 条，区分 ✅已处理 / 🟡部分 / ⚠️按设计不做 / ❌未做。

### 交互闭环（2026-12-11）

按钮静态扫描（`button` / `a` / `Link` 缺 onClick / href / type=submit）后，真正的两个洞是**流程没闭环**而不是按钮没事件：

- 「关注」写入 `store.following` 和 `follows` 表，但工作台没有任何地方展示 → 新增「关注」tab（列表 + 作品数 + 取消关注）
- 收藏/点赞列表按「当前已上架」过滤，作品下架后凭空少一条且无法清理 → 列出「已下架或被删除」并允许移除
- 未登录点收藏/点赞/关注只写 localStorage，刷新即丢且提示「已收藏」→ 改为提示登录
- 滑块验证只能拖：键盘用户过不了注册 → 方向键 + Enter + `role="slider"`
- 灯箱只能点 X：→ Esc / ←→ / 点背景，锁背景滚动

---

## 七、公测前最后一轮（2026-12-15）

### 1. 静态兜底快照 + 图片本地镜像（应对国内连不上 supabase.co）

- `scripts/sync-games.mjs` 重写：`npm run sync:games` 拉取已上架作品与创作者，产出
  - `public/data/games-snapshot.json`（前端兜底数据源）
  - `scripts/prerender-games.json`（预渲染清单，带 `studioHandle` / `studioName`）
  - 把托管在 Supabase Storage 的封面 / 主视觉 / 截图镜像到 `public/art/mirror/<slug>/`，快照里的地址改写为 `mirror/...` 相对路径（失败项保留远程地址，不阻断快照）。
- `src/api/index.ts`：远端请求失败时自动加载静态快照（`snapshot.fallback = true`）；`OfflineNotice` 在页面底部提示「离线快照，登录/留言/下载暂不可用」；快照也读不到时才显示原来的「读不到」错误态。
- 新增 `public/art/mirror/dash-dash/*`（4 张，728 KB）与 `public/art/placeholder.svg`。

### 2. 预渲染与分享卡

- `scripts/prerender.mjs` 改读 `public/data/games-snapshot.json`；新增创作者主页预渲染（`/creator/jc/`、`/creator/2732376339/` 由 404 变 200，带专属 title / OG）；根 `index.html` 与静态路由的 `og:image` / `og:url` / `twitter:image` 改为绝对 URL，默认图改用 Dash!Dash 镜像主视觉。
- 首页无用预加载 `neon-drift-keyart.webp` 移除。
- `index.html` 的 Google Fonts 样式表改为非阻塞（`media="print" onload="this.media='all'"` + `<noscript>`），国内连不上 fonts.googleapis.com 不再拖住首屏（拦截字体的本地测试 FCP 1.5s → 0.19s）。

### 3. 展示与数据准确性

- 发布页不再把「游戏版本」写进 `engine_version`；详情页规格卡隐藏空值行；库里 `dash-dash.engine_version` 由 `0.1.0` 改为空串（原值实为游戏版本）。
- `creators` 表 `jc.followers` 1980 → 0（`follows` 表实际 0 条，去掉假数字）。
- 清理 5 个历史测试账号（@example.com）与本次巡检临时账号；保留 2 个真实账号。
- 破图兜底：`src/lib/img.ts` 的 `imgFallback` 挂到卡片/详情/首页/创作者页/搜索/页头/工作台/审核页的游戏图片，加载失败换 `art/placeholder.svg`。

### 4. 验证与部署

- 本地 Pages 模拟服务器（`/jcgame/` 子路径）跑 `edge-smoke`：**20/20 通过**（新增 5a 静态快照兜底 5 项 + 5b 快照也不可用时错误态 3 项；原 15 项拆成 12 项保留）。
- 部署：`gh-pages 0ec080f`、`main 0e4baf6`，线上 bundle `index-JPiWW7dE.js`；`/creator/jc/`、`/creator/2732376339/` 由 404 变 200，`/data/games-snapshot.json`、`/art/mirror/dash-dash/cover.jpg`、`/art/placeholder.svg` 均 200，首页 `og:image` 已是绝对地址。
- 线上回归：`npm run smoke:edge` **20/20 通过**；`node scripts/audit-live.mjs` 全 13 个页面 HTTP 200/404 符合预期、无 console error、无破图、390px 无溢出；模拟屏蔽 `supabase.co` 的线上首页正常展示兜底数据 + 底部离线提示（截图核对过）。
- 线上账号流程巡检（临时审核员账号）：登录、工作台 8 个 tab、发布向导、审核队列、390px 手机宽度均无报错 / 无溢出 / 无破图；巡检账号已删。
- 新增可复用巡检脚本 `scripts/audit-live.mjs`（逐页收集报错/破图/溢出/截图，`audit-shots/` 为输出目录，不入库）。

### 5. 待你手动处理

见 [`docs/LAUNCH-CHECKLIST.md`](LAUNCH-CHECKLIST.md)：审核待审作品《奥林匹斯TCG》、Supabase 自定义 SMTP、回调地址白名单、平台托管旧构建、密钥轮换等。

---

## 八、公测收尾续做（2026-12-15 晚）

- **审核队列处理**：下载检查待审 `olympus-tcg-e6a5f9`（奥林匹斯TCG）的安装包，确认是 Godot 网页导出（`index.html/.wasm/.data`，无 exe），以「客户端下载」发布后玩家解压双击无法运行，简介仅一句。已 `rejected` 并在 `review_note` 写明原因与改法（改「网页试玩」+ HTTPS 地址，或重新导出桌面版），提交者在工作台可见并可重交。当前队列为空。
- **首页文案对齐真实数据**（`Home.tsx`）：「正在热玩」副标题改为「按试玩次数排的」（实际按 `plays` 排序）；「编辑精选」去掉虚构的「每周四更新，三位编辑各自提名」改「站长手挑，不看数据只看手感」；「最新上架 / 过去 48 小时」改「最近发布的作品」；≤4 款时不再渲染空的「最近更新」侧栏；「两种发布方式」去掉「同一个游戏也可以两种都给」（详情页实际只支持一种运行方式）；开发者区块合并 `creators` 表与作品 `studio` 发布者（donk 之前不出现在首页开发者卡片），副标题改真实人数；发布面板示例文件名改为占位名（不再用 neon-drift）。
- **SEO 收尾**：`prerender.mjs` 生成 `dist/sitemap.xml`（首页/探索/作品/创作者）与 `dist/robots.txt`；登录/注册/发布/工作台/审核/重置密码 6 个私有路由预渲染页加 `<meta name="robots" content="noindex">`。
- **库层加固**：新增并执行 `supabase/drafts-limit.sql` —— `drafts` BEFORE INSERT 触发器限制每用户最多 12 条草稿（与前端一致，防直接调 REST 无限写入）；`boundary-tests.sql` 回归 **13/13 符合预期**。
- **部署**：`gh-pages 7c0846e`、`main 8023abc`，线上 bundle `index-DFy3YeHJ.js`；线上 `smoke:edge` 20/20；`/robots.txt`、`/sitemap.xml` 200，`/login/` 已带 noindex；首页文案与开发者卡片核对通过（2 位开发者，含 donk）。

---

## 九、安全体检（2026-12-15 晚）

实测方式：匿名 anon key 直接打 REST / Storage / RPC + 查 `pg_policies` / `pg_proc` 权限 + 翻仓库历史。

- **修掉**：`snapshot_tables()` 是 SECURITY DEFINER 且默认对 PUBLIC 授权（anon 可调，可被刷备份表塞满库）→ 已 `revoke ... from public, anon, authenticated`（实测 anon 调用返回 42501），同步修正 `supabase/pg-cron-fallback.sql`。
- **确认扎实**：15 张表全开 RLS；表策略均按 `auth.uid()` 归属收敛（含 WITH CHECK）；`games` 触发器保护 `review_state/featured/plays/likes` 且编辑已上架内容自动打回 pending；`update_my_game / set_my_game_state / delete_my_game` 均校验 owner；留言表只授列级 SELECT（不含 `author`）；私有桶 `game-builds` 仅审核员或已上架作品可签 URL（被驳回/待审对象 anon 签名返回 404，公开 URL 400）；`messages` 无 HTML 注入（React 转义，唯一 `dangerouslySetInnerHTML` 是服务端整数拼的 captcha SVG）；`.env.local` 与 service_role 从未进 git 历史；bundle 内只有 publishable key。
- **已知风险（未改，按优先级）**：
  1. 滑块答案就在 `captcha_new` 返回的 `mask_svg` 里（`rect x=`），脚本可解析后等 350ms 调 `captcha_verify` 过验证 → 只能挡人工/低端机器人；真要防刷需上 Turnstile 或 Edge Function 限流。
  2. `email_has_verified_account` 匿名可调，可枚举某邮箱是否注册（返回布尔）。
  3. `record_game_activity` 匿名可调且 `p_viewer` 由客户端传 → 可刷下载事件行（当前无 web 游戏，`plays` 计数不受影响）。
  4. 依赖漏洞扫描 `npm audit` 在本地镜像源不可用（`/-/npm/v1/security/* not implemented`），未出结果。
  5. GitHub 公开仓库提交者邮箱为 QQ 邮箱；GitHub Pages 无法自定义安全响应头（无 CSP/HSTS 可控）。
  6. 后台可手动加固：Supabase Auth 打开 Leaked password protection；确认默认 Auth 速率限制；评论/留言无每用户频率限制（登录后可连发）。

---

## 十、撤掉运行时静态兜底（2026-12-15 19:xx）

**决定（站长意见）**：静态兜底会让国内访客看到作品和图片、但登录/留言/下载全军覆没，容易误以为是站点本身坏了；宁可像以前一样直接显示「读不到」。

- `src/api/index.ts`：删掉 `loadStaticFallback` 与 `snapshot.fallback`，远端失败直接进错误态；`OfflineNotice` 组件删除；首页错误文案补「请检查网络后刷新重试」。
- 构建期快照从 `public/data/games-snapshot.json` 移到 `scripts/games-snapshot.json`（不再随站点发布）；`sync-games.mjs` / `prerender.mjs` 同步改路径。
- 保留：`public/art/mirror/` 本地镜像图（预渲染的 og:image / 创作者页封面用，微信等国内爬虫能抓到）；`imgFallback` 占位图保留。
- `edge-smoke` 恢复为「拦掉 supabase.co → 三页显示读不到」三项，共 15 项。

---

## 十、撤掉运行时静态兜底（2026-12-15 19:xx）

**决定（站长意见）**：静态兜底会让国内访客看到作品和图片、但登录/留言/下载全军覆没，容易误以为是站点本身坏了；宁可像以前一样直接显示「读不到」。

- `src/api/index.ts`：删掉 `loadStaticFallback` 与 `snapshot.fallback`，远端失败直接进错误态；`OfflineNotice` 组件删除；首页错误文案补「请检查网络后刷新重试」。
- 构建期快照从 `public/data/games-snapshot.json` 移到 `scripts/games-snapshot.json`（不再随站点发布）；`sync-games.mjs` / `prerender.mjs` 同步改路径。
- 保留：`public/art/mirror/` 本地镜像图（预渲染的 og:image / 创作者页封面用，微信等国内爬虫能抓到）；`imgFallback` 占位图保留。
- `edge-smoke` 恢复为「拦掉 supabase.co → 三页显示读不到」三项，共 15 项。

---

## 十一、安装程序自动封装与下载加速（2026-12-16）

**需求**：上传的是安装包时，玩家下载后要走正常软件安装流程（选安装路径 → 安装完在桌面生成快捷方式），安装程序本体和快捷方式都要用上传的封面做图标；同时优化玩家反馈的下载慢。

### 1. 安装程序自动封装（浏览器端完成，不需要后端）

- **安装程序桩** `packaging/installer-stub/`（C# WinForms，`net48`，Windows 10/11 自带 .NET Framework 4.8 免运行时）：`npm run build:stub` 编译并复制到 `public/installer/stub.bin`（约 120 KB）。
  - 单页向导：左侧封面 + 安装位置输入/浏览 → 进度条 → 完成页（可勾选「立即运行」）；默认装到 `%LOCALAPPDATA%\Programs\<游戏名>`（无需管理员权限），可选任意目录。
  - 解压 ZIP / 落盘单文件 EXE（带 zip-slip 防护）→ 写 `game-icon.ico` → 写 `.jcgame-install` 标记 → 生成裁剪版 `Uninstall.exe`（桩+配置，不含 payload）→ 桌面快捷方式 `<游戏名>.lnk`、开始菜单快捷方式与卸载入口 → 写 `HKCU\...\Uninstall\<appId>`（设置→应用里可卸载，带封面图标）→ 尾部追加 `[桩 PE][payload][配置 JSON][44 字节尾标 JCGINST1]` 的格式被桩读取。
  - 静默模式 `/S /D=<目录> /NOLAUNCH /SHORTCUTDIR=<目录>` 供自动化验证（`/SHORTCUTDIR` 只给测试用）。
- **浏览器端封装** `src/lib/installer.ts` + `src/lib/ico.ts` + `src/lib/zipList.ts`（按需动态加载，独立 chunk 约 75 KB）：
  - 封面 → 多尺寸 `.ico`（256/128/64/48/32/16，PNG 帧，中心裁切）与向导侧栏 JPG；`resedit` 把 `.ico` 注入桩的图标资源组（安装程序本体图标=封面）。
  - 读 ZIP 中央目录（不解压）自动识别主程序 EXE（排除 UnityCrashHandler / 卸载程序 / 运行库安装器），发布页可下拉/手改。
  - 发布时在浏览器里合成 `GameName-Setup-x.y.z.exe` 再上传到 `game-builds`（约增加 0.4 MB；仍受 Supabase 单文件 50 MB 上限约束）；`download.installer = { wrapped, icon:'cover', mainExe }` 落库。
  - 已是安装程序的 EXE（文件名含 setup/install 或含 Nullsoft/Inno 特征）：只替换图标（`patchInstallerIcon`），保留其原有安装流程；7z/MSI/其他按原文件分发。
- **发布页**（`Upload.tsx`）：选中安装包即分析并展示封装说明、主程序选择、接近 50 MB 的提醒；自动封装时隐藏「桌面快捷方式」勾选项（固定创建）；发布按钮显示阶段（生成安装程序 → 上传）。旧作品编辑不换包时逻辑不变。
- **详情页**（`GameDownload.tsx`）：`wrapped` 作品提示「运行安装程序后可选择安装位置，安装完成后在桌面创建快捷方式（图标为游戏封面）」。
- 保留了手动打包的 `packaging/windows-installer.nsi` 并补强：`/DICON` 指定的封面 ico 会随包安装为 `game-icon.ico`，桌面/开始菜单快捷方式与卸载项图标统一指向它；`node scripts/gen-ico.mjs <封面> <out.ico>` 可直接由封面生成 ico。

### 2. 下载加速

- `src/lib/download.ts`：先 `HEAD` 拿体积（不支持的源退回 `GET` 取消）+ 2 字节 `Range` 请求确认支持分段（只依赖 206 状态码，不依赖未暴露的 `Content-Range`）；支持则 **6 并发连接、每段 2 MB** 拉取并按偏移写入内存，完成后一次性交给浏览器保存；单段失败最多重试 3 次；分段下载失败/不支持/超过 300 MB 时回退浏览器原生下载。
- 详情页进度条：百分比、已下载/总量、实时速度、剩余时间、取消按钮；回退时提示「该下载源不支持多线程加速，已交给浏览器直接下载」。
- `createSignedUrl` 有效期 900s → **6 小时**，避免慢速网络下大文件下到一半签名过期；上传设置 `cacheControl: 3600`。
- 实测：Supabase 存储单连接约 2.7 MB/s，6 线程浏览器端 ~5.9 MB/s（35 MB 文件 5.7s）；GitHub Releases 无 CORS 头（浏览器无法分段读取）→ 自动回退原生下载并提示。

### 3. 验证

- 浏览器端（真实 Chrome + 本地 dev/生产构建）：ZIP 识别主程序 → 合成安装程序（471 KB 测试包）→ 静默安装到临时目录：文件解压正确、桌面/开始菜单/卸载快捷方式齐全且目标与 `game-icon.ico` 图标路径正确、卸载后目录与快捷方式清理干净；安装程序 PE 图标提取出来与封面一致。
- 详情页 E2E：`rooftop-dash`（签名 URL）进度条推进、最终 blob 28,035,064 字节与源文件一致；`dash-dash`（GitHub 外链）走回退提示并触发原生下载；生产构建 `/jcgame/` 子路径下同样通过，无 console error。
- 已知边界：Supabase 免费计划单文件 50 MB，自动封装后超出需改用外部直链（不封装）；GitHub Releases 等不支持 CORS 的外链无法多线程加速。

---

## 十二、审核反馈修复（2026-12-17）

**反馈**：用户已上传游戏，但审核列表看不到，且页面显示「无法加载审核队列，请重试」。

- **线上库核对**（service_role 查 `games`）：库里只有 4 行；没有新的 pending 作品。`olympus-tcg-e6a5f9`（奥林匹斯TCG）在 2026-12-16 被作者通过新版上传流程编辑重传——`download` 已是封装后的 `Olympus-TCG-Setup-4.7.2.exe`（50,933,063 B，installer.wrapped），`updated_at` 变为 12-16，简介也补全了；但 `review_state` 仍是 `rejected`、旧 `review_note` 还在。
- **根因 1（审核必现的产品缺陷）**：`update_my_game` 只在原状态 `approved` 时自动打回 `pending`；`rejected` / `hidden` 作品从工作台点「编辑后重交」进 `/upload?edit=` 保存后仍是原状态，而 `review_queue` 只查 `pending` 和未处理举报 → 审核列表永远看不到（页面却提示「已提交审核」）。工作台里另一个「直接重新提交」走 `set_my_game_state` 才正常。
  - 修复：`backend.ts` 的 `rowToGame` 映射 `review_state → Game.reviewState`；`Upload.tsx` 编辑保存后若原状态为 `rejected`/`hidden` 再调用 `setMyGameState(slug, 'pending')`（清空旧备注、回到队列）。
  - 存量数据：已把 `olympus-tcg-e6a5f9` 置回 `pending`、`review_note = null`、`updated_at = 2026-12-17`，等待审核。
- **根因 2（错误提示吞错 + 审核员本机网络）**：审核页 catch 后把所有失败都写成同一句。实测本机 Clash 分组「🐟漏网之鱼」当前节点（🇸🇬新加坡3 | 高速专线-hy2）连 supabase.co 与 gstatic 均超时/握手失败，换成其它节点后正常；且加载队列没超时，网络被墙住时会一直停在「正在读取」。
  - 修复：`fetchReviewQueue` 加 8s 超时（AbortController）；新增 `reviewQueueErrorMessage` 区分无审核权限（42501/PGRST202）与网络连不上，并附原始错误。
- **验证**：`npx tsc -b`、`npx vite build` 通过。

---

## 十三、安装程序自动封装打不开修复（2026-12-17 凌晨）

**反馈**：作者重传的《奥林匹斯TCG》被审核通过后，下载 `Olympus-TCG-Setup-4.7.2.exe` 运行弹窗「Olympus-TCG-Setup-4.7.2.exe - This application could not be started.」。

- **定位**：下载线上对象核对，PE 尾标与 payload（Godot 导出 ZIP）完整；但用 resedit 注入封面图标后，资源段从 97,504 字节缩到 82,935 字节。`res.outputResource(exe)` 默认 `allowShrink=false`：VirtualSize 变小而 SizeOfRawData 仍是旧的 97,792、后续 `.reloc` 也没随 `allowShrink=false` 后的布局更新，`AssemblyName.GetAssemblyName` 实测报 `BadImageFormatException`（格式不正确的程序）。封面生成的 ico（80,639 B）比桩自带 app.ico（95,217 B）小，所以必现；之前本地测试用的图标比原图标大（走扩容分支）所以没暴露。
- **修复**（`src/lib/installer.ts`）：`res.outputResource(exe, false, true)` 允许收缩并同步后移后续区段；新增 `assertPeLayout` 自检（PE 头/区段表完整、原始数据不越界、RawSize 与 VirtualSize 差值小于 FileAlignment、虚拟地址不重叠），异常直接报错不上传。
- **验证**：重建后的桩 `AssemblyName.GetAssemblyName` 返回 `JCGameSetup`；用修好的桩 + 用户原 payload/config 重建 `Olympus-TCG-Setup-4.7.2.exe`（50,918,215 B），静默安装到临时目录成功（解压出 `OlympicCards.exe` 109 MB、`OlympicCards.pck`、`game-icon.ico`、快捷方式、卸载项），测完已卸载并清掉临时目录/注册表。
- **线上数据**：存储对象原路径覆盖为重建后的安装程序，`games.download.bytes` 同步更新为 50,918,215（状态保持 approved，已上架）；后续新提交由新前端生成正常安装程序。
- 已知：已审核通过的其他作品（`dash-dash` 外链、旧 legacy 包）不受影响。

---

## 十四、安装程序版本同步与备用压缩包清理（2026-12-17 凌晨）

- **《奥林匹斯TCG》重新封装上传**：用当前源码重新编译的安装程序桩（`dotnet build packaging/installer-stub -c Release`，`.text` 与仓库 `public/installer/stub.bin` 同源仅元数据差异）+ 原图标/payload/config 重新合成 `Olympus-TCG-Setup-4.7.2.exe`（50,918,215 B），通过 `AssemblyName.GetAssemblyName` 校验并静默安装验证（解压出 `OlympicCards.exe`、`OlympicCards.pck`、图标与卸载项，测后已清理）。上传到 `game-builds/c081583f.../<新 uuid>-Olympus-TCG-Setup-4.7.2.exe`，`games.download.storagePath/bytes` 指向新对象并删除旧对象；匿名签名 URL 实测 `200`、`Content-Length: 50918215`，作品保持 `approved`。
- **备用压缩包清理**：删除 `games` 桶中的 `uploads/dimension-leap/Dimensional_Leap_v1.0.0-win64.7z`、`uploads/rooftop-dash/TiantaiDash-v0.9.0-win64.zip`、`uploads/rooftop-dash/TiantaiDash-v1.0.0-win64.zip`（列表已确认清空）；`scripts/games-snapshot.json` 移除两处 `archiveFallback`；`GameDownload.tsx` 与 `DownloadBuild` 类型删除备用压缩包入口/字段。现库内 4 款作品 `download` 均为 wrapped 安装程序且无 `archiveFallback`。
- **旧作品安装程序核对**：`dash-dash`、`dimension-leap`、`rooftop-dash` 线上安装包的桩 `.text` 哈希与当前 `stub.bin` 一致（`4355109cf635...`），已是当前版本安装 UI，无需重新上传。

---

## 十四、安装程序版本同步与备用压缩包清理（2026-12-17 凌晨）

- **《奥林匹斯TCG》重新封装上传**：用当前源码重新编译的安装程序桩（`dotnet build packaging/installer-stub -c Release`，`.text` 与仓库 `public/installer/stub.bin` 同源仅元数据差异）+ 原图标/payload/config 重新合成 `Olympus-TCG-Setup-4.7.2.exe`（50,918,215 B），通过 `AssemblyName.GetAssemblyName` 校验并静默安装验证（解压出 `OlympicCards.exe`、`OlympicCards.pck`、图标与卸载项，测后已清理）。上传到 `game-builds/c081583f.../<新 uuid>-Olympus-TCG-Setup-4.7.2.exe`，`games.download.storagePath/bytes` 指向新对象并删除旧对象；匿名签名 URL 实测 `200`、`Content-Length: 50918215`，作品保持 `approved`。
- **备用压缩包清理**：删除 `games` 桶中的 `uploads/dimension-leap/Dimensional_Leap_v1.0.0-win64.7z`、`uploads/rooftop-dash/TiantaiDash-v0.9.0-win64.zip`、`uploads/rooftop-dash/TiantaiDash-v1.0.0-win64.zip`（列表已确认清空）；`scripts/games-snapshot.json` 移除两处 `archiveFallback`；`GameDownload.tsx` 与 `DownloadBuild` 类型删除备用压缩包入口/字段。现库内 4 款作品 `download` 均为 wrapped 安装程序且无 `archiveFallback`。
- **旧作品安装程序核对**：`dash-dash`、`dimension-leap`、`rooftop-dash` 线上安装包的桩 `.text` 哈希与当前 `stub.bin` 一致（`4355109cf635...`），已是当前版本安装 UI，无需重新上传。
