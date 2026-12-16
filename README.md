# JCGame

开放式独立游戏平台。任何引擎、任何平台都能发布；网页直接试玩，桌面版给安装包。

## 线上地址

| 地址 | 说明 |
|---|---|
| **https://donk569.github.io/jcgame/** | GitHub Pages，链接干净、无查询参数，**发人用这个** |
| https://jcgame.app.workbuddy.host/?sharecode=YHQCG3L3MY | 平台托管（国内节点，速度更快，但链接带 sharecode） |

两处是同一份源码。GitHub Pages 走 `gh-pages` 分支的构建产物（`npm run build:gh`），
平台那版走 `server.mjs` + `site/`（注意：平台托管那份目前是 12 月初的旧构建，需要重新发布才会更新）。

> Vercel 也部署过（`jcgame.vercel.app`），但 `vercel.app` 在国内 DNS 被污染、直连超时，
> 不推荐作为对外地址，保留 `vercel.json` 仅为将来备用。

![](docs/preview.jpg)

## 启动

```bash
npm install
npm run build:stub # 编译安装程序桩 → public/installer/stub.bin（改过 packaging/installer-stub 才需要重跑）
npm run dev      # http://127.0.0.1:5173
npm run build    # 产物在 dist/，同时复制一份到 site/（平台托管用）
npm run build:gh # 产物 base 为 /jcgame/ 并生成 404.html（GitHub Pages 用）
npm start        # 生产静态服务器（读 PORT），带 SPA 回退
```

线上部署由 `server.mjs` 提供：读 `process.env.PORT`、绑定 `0.0.0.0`、
非静态资源路径回退到 `index.html`（这样 `/explore`、`/game/xxx` 可以直接打开）。
构建产物会被复制到 `site/` —— 发布沙箱不接收 `dist/` 这类构建目录，所以必须另存一份。

### GitHub Pages 部署

```bash
npm run sync:games                # 拉线上作品 → 构建期快照 scripts/games-snapshot.json + 图片镜像 + 预渲染清单
npm run build:gh                  # tsc -b && vite build --base=/jcgame/ && 预渲染 && 404.html/.nojekyll
node scripts/copy-dist.mjs        # dist → site（平台托管那份也一起更新）
cd site && git add -A && git commit -m "deploy" && git push origin gh-pages
cd .. && git add -A && git commit -m "..." && git push origin main
```

> `sync:games` 会生成 `scripts/games-snapshot.json` 并把 Supabase Storage 上的封面/截图镜像到 `public/art/mirror/`；
> 预渲染（作品页 / 创作者页 / sitemap / 分享卡）读这份快照，og:image 用本地镜像图，不再依赖 supabase.co。
> 运行时不读快照：访客连不上 Supabase 时页面直接显示「读不到」错误态，不展示半可用的页面。

`build:gh` 做三件事：`--base=/jcgame/`（子路径部署，路由 basename 会自动跟随
`import.meta.env.BASE_URL`）、把 `index.html` 复制成 `404.html`（Pages 没有服务端重写，
深链接靠它接管）、写 `.nojekyll`。

### 换成自己的域名（可选，免费）

GitHub Pages 支持自定义域名：在 `dist/` 里放一个内容为域名的 `CNAME` 文件、
DNS 加一条 CNAME 记录指向 `donk569.github.io`，然后在仓库 Settings → Pages 里填域名并开启 HTTPS。
这一步做完，地址就是 `jcgame.com` 这种，且仍然是免费的。

## 页面

| 路由 | 页面 | 说明 |
|---|---|---|
| `/` | 首页 | 满版图像 hero + 画中画精选面板 / 横向热玩 / 编辑精选 / 分类色块 / 最新上架 / 两种发布方式 / 纸色发布带 |
| `/explore` | 探索 | 粘性工具栏、分类彩色 chip、混合尺寸网格（前 2 张 16:10）、右侧筛选抽屉、条件写进 URL |
| `/game/:slug` | 详情 | 32px 圆角主视觉、运行入口（网页试玩沙箱浮层 / 客户端下载）、画面切换 + 灯箱、规格卡 |
| `/upload` | 发布 | 四步向导，按运行方式与引擎动态换表单，拖拽上传、校验、7 段完成度、发布成功态 |
| `/creator/:handle` | 开发者主页 | 横幅 + 压边头像、作品、关于 |
| `/me` | 工作台 | 我的游戏 / 草稿 / 收藏 / 点赞 / 资料 / 设置，含 7 天趋势图与最近动态 |

线上现有作品（2026-12-15）：`/game/dash-dash`、`/game/dimension-leap`、`/game/rooftop-dash`，均为客户端下载。

## 结构

```
src/
  data/games.ts        # 模拟数据 + 类型 + 格式化（唯一的"后端"）
  hooks/useGameSearch.ts
  components/          # Logo / Header / Footer / GameCard(Post|Tile|Row) / PlayModal / SearchDialog / Toast / Reveal
  pages/               # Home / Explore / GameDetail / Upload / Creator / Dashboard / NotFound
  index.css            # 设计 token（@theme）+ 基础样式 + 组件类
DESIGN.md              # 设计规范 v2：品牌 / 色彩 / 圆角 / 画中画 / 动效 / 组件 / 页面结构
docs/SKILLS-RESEARCH.md # GitHub 设计 Skill 调研（两轮）
scripts/
  optimize-art.mjs     # 裁水印 + 缩放 + WebP
  shoot.mjs            # 全页截图（桌面 + 移动，含溢出检测、等待图片加载）
  interact.mjs         # 交互态截图（搜索 / 试玩 / 菜单 / 校验）
public/art/            # 封面 / 截图 / 主视觉
```

## 本轮改版做了什么

- **品牌**：PLAYGROUND → **JCGame**，新标记是「切角方块 + J + C」，
  切角与 C 的开口朝同一方向；旧 Logo 与旧配色全部弃用。
- **首屏**：从「左文右图」改为**满版图像压字 + 画中画**（模糊背景 → 精选面板 → 带标题的浮动小封面，
  鼠标视差 + 滚动视差）。
- **色彩**：珊瑚 `#FF6B3D` + 青绿 `#33D6C0` + 6 级表层 + 9 个分类内容色；反色带改纸色；
  每个区块容器有 6–10% 色温染色。
- **圆角**：2–4px 的近直角体系换成 6/10/14/20/26/36 六级，并规定「尺寸越大圆角越大」。
- **卡片**：图片背景卡 + 强化的信息底座（浅色封面上也读得清）+ 悬停上浮与信息渐显。
- **动效**：主操作反馈、tab/步骤滑块（`layoutId`）、区块进场、hero 视差、图表生长；
  全部读 `prefers-reduced-motion`。
- **图标**：Lucide → **Phosphor**（bold / duotone / fill 三档语义）。
- **评审**：按 oil-ui 流程派了无上下文的评审 Agent 看真实截图，首轮 5.5/10，
  修完它指出的 10 个问题（记录在 `DESIGN.md` §12），其中 4 个是真 bug。

## 现在能做什么 / 还没做什么

已实现（2026-12-15 现状，细节见 `PROJECT-STATUS.md` 与 `docs/EDGE-CASES.md`）：
真实账号（邮箱注册 + 滑块验证 + 验证码 + 找回密码 + GitHub OAuth）、作品发布/编辑/追加版本/草稿、私有桶签名下载、
**上传 ZIP / EXE 自动封装成 Windows 安装程序（选安装路径 + 桌面快捷方式 + 用封面做安装包与快捷方式图标）**、
**多线程下载加速（6 并发分段，带进度/速度/取消；不支持 CORS 的源自动回退）**、
网页试玩沙箱、评论回复、举报、审核队列、通知、7 日统计、服务端搜索、构建期快照与本地图片镜像、
游戏/创作者主页/固定路由预渲染与分享卡片、键盘可达与移动端回归。

还没做 / 需要人工：
- 自定义 SMTP（目前用 Supabase 自带发件，额度低）——见 `docs/LAUNCH-CHECKLIST.md`
- 数据库物理删号、彻底堵死绕过前端的注册（需要 Edge Function + service_role）
- 网页试玩 ZIP 自动解压托管、支付、国内后端迁移

## 素材

12 张封面 + 3 张截图 + 1 张主视觉为 AI 生成，经 `scripts/optimize-art.mjs` 处理（裁掉生成水印、缩放、WebP，
单张 70–230KB）。线上真实作品的封面与截图由开发者上传，`sync:games` 会镜像一份到站内。
开发者头像用「首字 + 辅助色」字母块，不伪造真人照片。
