# 公测上线 · 需要手动处理的事

> 更新：2026-12-15
> 代码侧能自动修的都修完并已上线（见 `PROJECT-STATUS.md` 第七节）。
> 下面这些**只能在你的账号 / 后台界面里操作**，按优先级排。

---

## P0 · 发链接前必须确认

### 1. 审核待审作品《奥林匹斯TCG》

- 现状：库里有一条 `pending` 提交，提交者是 `SuotomeAi`（2313736430@qq.com），
  Godot 4.7.2、安装包 21.9 MB，简介只有一句「一款希腊神话打牌的」。
- 操作：用 `2732376339@qq.com` 登录 → 打开 `/moderation/` → 预览封面截图、下载安装包检查 → 「审核通过」或填理由「驳回提交」。
- 建议：通过前让对方补一句完整简介与截图说明；不通过就写清理由。
- 通过后：线上目录会立刻出现它；但**离线快照、分享卡片、创作者主页**要重跑构建才带上：
  ```bash
  npm run sync:games
  npm run build:gh
  node scripts/copy-dist.mjs
  cd site && git add -A && git commit -m "deploy: add olympus-tcg" && git push origin gh-pages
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
