# 公测上线 · 需要手动处理的事

> 更新：2026-12-15
> 代码侧能自动修的都修完并已上线（见 `PROJECT-STATUS.md` 第七节）。
> 下面这些**只能在你的账号 / 后台界面里操作**，按优先级排。

---

## P0 · 发链接前必须确认

### 1. ~~审核待审作品《奥林匹斯TCG》~~（已处理，2026-12-15）

- 已下载审核包检查：里面是 Godot 的「网页导出」（`index.html` + `index.wasm` + `index.data` + `index.js`），没有 Windows 可执行文件；
  网页导出包解压后双击 `index.html` 在浏览器里跑不起来（file:// 限制，需要 HTTP 服务），而提交选的是「客户端下载」，
  玩家下载后打不开；简介也只有一句「一款希腊神话打牌的」。
- 已驳回，并给提交者 `SuotomeAi`（2313736430@qq.com）留了具体原因与改法：
  改选「网页试玩」并填已部署的 HTTPS 试玩地址，或重新导出桌面版安装包再提交，顺便补全简介。
  对方登录后在工作台「审核进度」能看到原因，改完可「编辑后重交 / 直接重新提交」。
- 当前审核队列为空。如果你不同意这个判断，用 `2732376339@qq.com` 登录 `/moderation/` 无法直接翻案（驳回后不在队列里），
  可以让对方重新提交，或告诉我把它改回待审。
- 以后有新作品通过审核，记得重跑构建让离线快照 / 分享卡 / sitemap 带上它：
  ```bash
  npm run sync:games && npm run build:gh && node scripts/copy-dist.mjs
  cd site && git add -A && git commit -m "deploy: 新作品" && git push origin gh-pages
  ```

### 2. Supabase 邮件发送（注册验证码 / 重置密码）

- 现状：没有接独立 SMTP，用的是 Supabase 自带发件（额度很低，且容易进垃圾箱），
  登录页已经写了兜底提示「收不到重置邮件请用 GitHub 登录」。
- 要做：Supabase Dashboard → **Authentication → SMTP Settings** 接入自定义 SMTP（Resend / Brevo / QQ 企业邮都可以，免费额度足够）；
  接入后在 **Authentication → Email Templates** 确认：
  - `Confirm signup` 模板里用的是 6 位数字码 `{{ .Token }}`（前端按验证码输入，不是点链接）；
  - `Reset password` 模板保留默认链接即可。
- 没接之前：邮箱注册/找回密码在部分邮箱收不到信；GitHub 一键登录不受影响（已验证可用）。

### 3. Supabase 回调地址白名单

- 位置：Supabase Dashboard → **Authentication → URL Configuration**。
- Site URL：`https://donk569.github.io/jcgame/`
- Redirect URLs 至少包含：
  - `https://donk569.github.io/jcgame/auth/callback`
  - `https://donk569.github.io/jcgame/reset-password`
- 如果还要发平台托管地址 `https://jcgame.app.workbuddy.host/`，把它的 `/auth/callback`、`/reset-password` 也加上。
- GitHub OAuth App 的 Authorization callback URL 是 Supabase 的 `/auth/v1/callback`，不用改。

---

## P1 · 建议尽快做

### 4. 平台托管版已是旧构建

- `https://jcgame.app.workbuddy.host/?sharecode=YHQCG3L3MY` 还跑着 12 月初的旧 bundle（`index-DU6LuTZO.js`），
  没有这轮任何修复。对外统一发 GitHub Pages 链接即可；要继续用这个地址，需要在 WorkBuddy 里重新发布一次 `site/`。

### 5. 重新生成 / 保管密钥

- `.env.local` 里那行 `VITE_SERVICE_ROLE_KEY` 是早期建表用的临时值，前端产物已确认不包含它；
  建议去 Supabase Dashboard → Settings → API Keys 轮换掉，并删掉本地这一行（`npm run sync:games` 只用 anon key，不受影响）。

### 6. 站点探活（可选）

- GitHub Actions 的 cron 在本仓库不触发，库里 `pg_cron` 只做了备份和 Supabase 自保活，**没有监测 GitHub Pages 是否可访问**。
- 免费方案：UptimeRobot 添加 `https://donk569.github.io/jcgame/` 每 5 分钟 HTTP(s) 监控。

---

## P2 · 可选

7. **自定义域名**：README「换成自己的域名」一节有步骤（CNAME 文件 + DNS CNAME + Pages 设置 HTTPS），约 10 分钟。
8. **更稳的国内访问**：目前国内访客连不上 `*.supabase.co` 时会自动切到离线快照（能逛目录/详情，登录留言下载不可用）。
   要彻底解决得把后端迁到国内可达的托管或套一层自己的反向代理/自定义域，属于下一阶段工程。
9. **图片占位与加载骨架**：破图已统一换占位图；骨架屏仍是文字「正在加载…」，不影响功能。
