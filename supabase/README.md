# 接 Supabase 后端：执行步骤

项目地址：https://supabase.com/dashboard/project/hvnfewrdzvhpazfwducc

前端已经全部就绪（认证、库表映射、双模式回落、种子数据都已写好），
**只差你执行一次 SQL 建表**。

---

## 第 1 步：建表（必做，一次性）

1. 打开上面的项目地址 → 左侧 **SQL Editor** → **New query**
2. 打开本地文件 `D:\gameshare\supabase\init-all.sql`，全选复制
3. 粘贴进去 → 右下角 **Run**

跑完应该看到两批成功：`profiles / creators / games / drafts / comments /
user_games / follows` 七张表建好，以及 12 款演示游戏 + 6 位创作者导入完成。

> `init-all.sql` = `schema.sql`（表结构 + 行级安全策略）+ `seed.sql`（种子数据）。
> 也可以分开跑：先 `schema.sql` 再 `seed.sql`。

**为什么要你自己跑**：建表需要 DDL 权限，anon key 做不到；
而能建表的 `service_role` key 能绕过所有权限规则，太敏感，不该进对话记录。
你在 Dashboard 点一下是最安全的方式。

---

## 第 2 步：开启邮箱登录

1. 左侧 **Authentication → Sign In / Providers → Email**
2. 把 **Enable Email provider** 打开（默认开着，确认一下）
3. 如果想免邮箱验证：把 **Confirm email** 关掉，这样注册后直接能登录

---

## 第 3 步（可选）：GitHub OAuth 登录

想让用户用 GitHub 一键登录的话：

1. 在 GitHub ���置 → Developer settings → OAuth Apps → New OAuth App
   - Homepage URL：`https://donk569.github.io/jcgame/`
   - Authorization callback URL：`https://hvnfewrdzvhpazfwducc.supabase.co/auth/v1/callback`
2. 复制 Client ID 和 Client Secret
3. 回到 Supabase → Authentication → Providers → GitHub，填进去并打开
4. 在 Supabase → Authentication → URL Configuration 里，
   把 **Site URL** 和 **Redirect URLs** 都加上：
   `https://donk569.github.io/jcgame/`

不做这步也能用，邮箱密码登录是完整的。

---

## 第 4 步：验证

前端配置已经写在 `.env.local` 里了：

```
VITE_SUPABASE_URL=https://hvnfewrdzvhpazfwducc.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_OBtd5voovLX4hd3zVnAOkQ_dUNld3Ne
VITE_DATA_SOURCE=remote
```

本地跑 `npm run dev`，打开 `/login`，应该看到邮箱密码表单（不再是演示账号输入框）。
注册一个账号 → 登录 → 进工作台 → 收藏一个游戏 → 刷新 → 状态还在（这次是从数据库读回来的）。

---

## 国内访问的实际情况（重要）

`*.supabase.co` 在中国大陆会被网络干扰，直连会 `ERR_CONNECTION_RESET`。
实测结论：

| 场景 | 结果 |
|---|---|
| 本机开代理 | ✅ 完全正常 |
| 本机直连 | ❌ 连接被重置 |
| 访客直连（无代理） | ❌ 打不开 Supabase |

所以现在的策略是：**后端连不上就自动回落本地数据**，站点永远能看、不会白屏。
真正的数据同步需要用户自己有代理，或者后面换成国内可直连的后端
（阿里云 OSS + 自建 API、或腾讯云 CloudBase）。

如果后面确定走国内方案，替换点只有一个：`src/api/backend.ts` 里的那几个函数，
页面代码一行都不用动——这正是前两天做数据层拆分的意义。

---

## 出了错怎么办

| 现象 | 原因 | 解决 |
|---|---|---|
| 页面报 `PGRST205 ... Could not find the table` | SQL 没执行成功 | 重跑第 1 步 |
| 登录提示 `Invalid login credentials` | 邮箱密码不对，或开了邮箱验证 | 检查 Confirmation email 设置 |
| `fetch failed` / 连不上 | 网络被干扰 | 开代理；或把 `VITE_DATA_SOURCE` 改回 `mock` |
| 登录后还是演示账号输入框 | `.env.local` 没生效 | 确认文件在项目根目录，且 dev server 已重启 |


## 发布审核、试玩与找回密码

已有生产库先执行增量 SQL，按 [moderation.sql](moderation.sql)、[comments.sql](comments.sql)、[search.sql](search.sql)、[game-stats.sql](game-stats.sql) 顺序执行。不要重灌样例数据。旧作品保持可见，新作品由数据库强制设为待审核。角色使用 Supabase Auth 的服务端 `app_metadata.jcgame_moderator: true`，给指定授权用户设置后，让该用户重新登录更新令牌。审核入口在工作台和 `/moderation`。

在 Supabase Auth 的重定向白名单加入 `https://donk569.github.io/jcgame/reset-password`，测试域名则填写对应的完整路径。重置邮件使用 Supabase 的确认链接模板（`{{ .ConfirmationURL }}`）。用户在发起重置的同一浏览器打开邮件链接，完成 PKCE 验证与新密码设置。

网页作品提交独立 HTTPS 入口。运行站点必须允许 JCGame 使用 iframe 嵌入。当前运行容器不授予同源访问，需按实际 Unity WebGL 构建检查资源请求的跨域响应和 WebAssembly 载入，尤其是分离的 JS、WASM 与 data 文件。旧记录中的示例 host 不作为可运行地址。平台自动解压并托管 ZIP 属于后续阶段。

客户端每次提交上传一份对应平台的安装程序或压缩包。安装包进入私有 `game-builds` 桶，审核通过后玩家通过限时下载链接获取。Windows 开发者若需创建桌面快捷方式，应把完整 Unity 构建打成 EXE 或 MSI 安装程序，并在 Windows 安装测试中验证快捷方式打开的是游戏主程序。ZIP 保留原样分发。安装程序与签名由开发者提供。

部署工作台通知前，在上述增量 SQL 之后执行 [notifications.sql](notifications.sql)。通知从迁移后产生，覆盖作品审核结果、玩家留言和开发者首次回复。登录用户只能读取自己的通知及更新其已读状态。

之后还要跑两个运维/约束脚本（都可重复执行）：

- [storage-policies.sql](storage-policies.sql)：`games` 公开桶的写入策略（缺了会让上传封面直接 403）
- [boundary-constraints.sql](boundary-constraints.sql)：长度/格式/协议类 CHECK 约束，把「前端挡了但库里没挡」的口子补上
- [pg-cron-fallback.sql](pg-cron-fallback.sql)：库内每日备份快照 + 保活（GitHub Actions 的 cron 在本仓库不触发，见 `PROJECT-STATUS.md` 第五节）

改完库可以用 `npx supabase db query --remote=<ref> --yes -f supabase/boundary-tests.sql` 跑一遍边界回归（13 条越界写入，全部回滚，期望 13/13 符合预期）。

上线验收建议用测试账号分别走提交、审前不可见、过审、可玩或下载、举报和撤下。统计记录迁移后产生的活动，历史累计值与新近趋势使用各自的数据来源。
