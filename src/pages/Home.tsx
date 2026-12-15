import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
} from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Browser,
  CaretRight,
  DownloadSimple,
  Play,
  Sparkle,
} from '@phosphor-icons/react';
import { GamePost, GameRow } from '@/components/GameCard';
import { Reveal } from '@/components/Reveal';
import { SectionHead, TextLink } from '@/components/SectionHead';
import { getCategories, getEngines } from '@/api';
import type { Game } from '@/api/types';
import { useGames, useRemoteData } from '@/hooks/useData';
import { formatCount } from '@/lib/format';
import { imgFallback } from '@/lib/img';

const categories = getCategories();
const engines = getEngines();

export default function Home() {
  const games = useGames();
  const { loaded, error, creators } = useRemoteData();

  if (!games.length) {
    return (
      <div className="wrap inner-page inner-empty">
        <h1>独立游戏</h1>
        <p role="status">{error ? '暂时无法读取作品，请检查网络后刷新重试。' : loaded ? '暂无公开作品。' : '正在加载作品…'}</p>
        {loaded && !error && <Link to="/upload" className="btn btn-primary">提交作品</Link>}
      </div>
    );
  }
  return <HomeContent games={games} creators={creators} />;
}

function HomeContent({ games, creators }: { games: Game[]; creators: ReturnType<typeof useRemoteData>['creators'] }) {
  const byNew = [...games].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const featured = games[0];
  const hot = [...games].sort((a, b) => b.plays - a.plays).slice(0, 6);
  const engineCount = new Set(games.map((g) => g.engine).filter(Boolean)).size;
  // 开发者列表 = 创作者表 + 只在作品 studio 里出现的发布者（新注册用户没有 creators 行）
  const knownHandles = new Set(creators.map((c) => c.handle));
  const extraDevs = [...new Map(
    games
      .filter((g) => g.studio.handle && !knownHandles.has(g.studio.handle))
      .map((g) => [g.studio.handle, { handle: g.studio.handle, name: g.studio.name || g.studio.handle, bio: '' }]),
  ).values()];
  const devs = [...creators.map((c) => ({ handle: c.handle, name: c.name, bio: c.bio })), ...extraDevs];
  const creatorCount = Math.max(creators.length, new Set(games.map((g) => g.studio.handle).filter(Boolean)).size);
  const reduce = useReducedMotion();
  const heroRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const [activeCat, setActiveCat] = useState(-1);

  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const bgY = useTransform(scrollYProgress, [0, 1], ['0%', '14%']);
  const bgScale = useTransform(scrollYProgress, [0, 1], [1.06, 1.14]);
  const contentY = useTransform(scrollYProgress, [0, 1], [0, -40]);
  const contentOpacity = useTransform(scrollYProgress, [0, 0.7], [1, 0.25]);

  // 鼠标视差：两张浮动封面往反方向走
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const sx = useSpring(mx, { stiffness: 120, damping: 20 });
  const sy = useSpring(my, { stiffness: 120, damping: 20 });
  const fx1 = useTransform(sx, (v) => v * 14);
  const fy1 = useTransform(sy, (v) => v * 10);

  const onHeroMove = (e: React.MouseEvent) => {
    if (reduce) return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };

  const scrollRow = (dir: number) => {
    rowRef.current?.scrollBy({ left: dir * 380, behavior: 'smooth' });
  };

  return (
    <>
      {/* ================= HERO：满版图像压字 + 画中画 ================= */}
      <section
        ref={heroRef}
        onMouseMove={onHeroMove}
        className="relative -mt-[74px] overflow-hidden pb-10 pt-[74px]"
      >
        <motion.div
          className="absolute inset-0"
          style={reduce ? undefined : { y: bgY, scale: bgScale }}
        >
          <img
            src={featured.keyart ?? featured.cover}
            alt=""
            className="h-full w-full scale-105 object-cover object-center blur-[2px] brightness-[0.95]"
            onError={imgFallback}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-ink-900 via-ink-900/55 to-ink-950/75" />
          <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_78%_18%,#f0603c1c,transparent_65%)]" />
          <div className="noise absolute inset-0" />
        </motion.div>

        <motion.div
          className="wrap relative flex min-h-[calc(100vh-74px)] flex-col justify-center pb-16 pt-20"
          style={reduce ? undefined : { y: contentY, opacity: contentOpacity }}
        >
          <div className="grid-12 items-end gap-y-12">
            <div className="col-span-12 lg:col-span-7">
              <div className="inline-flex items-center gap-2">
                <span className="h-1.5 w-1.5 rounded-full bg-teal" />
                <span className="text-[12px] text-bone-dim">
                  已收录 {games.length} 款作品，{engineCount} 种引擎
                </span>
              </div>

              <h1 className="display-hero mt-6 text-bone">
                你的游戏，
                <br />
                值得一个更好的货架。
              </h1>

              <p className="mt-6 max-w-[560px] text-[16px] leading-[1.75] text-bone-dim [text-wrap:pretty] max-sm:[text-wrap:balance]">
                JCGame 是开放的游戏发布平台。Unity、Unreal、Godot、Cocos、H5，什么引擎都能发布。
                <br />
                <span className="hidden sm:inline">
                  <br />
                  网页直接试玩，桌面版放安装包。
                </span>
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link to="/upload" className="btn btn-primary btn-lg w-full sm:w-auto">
                  发布我的游戏
                </Link>
                <Link to="/explore" className="btn btn-ghost btn-lg w-full sm:w-auto">
                  看看别人做了什么
                </Link>
              </div>

              <dl className="mt-10 flex flex-wrap gap-x-10 gap-y-4">
                {[
                  [formatCount(games.length), '款已上架'],
                  [formatCount(creatorCount), '位开发者'],
                  [String(engineCount), '种引擎与运行时'],
                ].map(([n, label]) => (
                  <div key={label}>
                    <dt className="mono text-[19px] leading-none text-bone">{n}</dt>
                    <dd className="mt-1.5 text-[12px] text-muted">{label}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* 画中画：主面板 + 两张浮出的封面 */}
            <div className="col-span-12 lg:col-span-5">
              <div className="relative mx-auto max-w-[400px] lg:ml-auto lg:mr-0">
                {games[8] && (
                <motion.div
                  style={reduce ? undefined : { x: fx1, y: fy1 }}
                  className="absolute -left-[104px] -top-[74px] hidden w-[92px] rotate-[-8deg] lg:block"
                >
                  <Link to={`/game/${games[8].slug}`} className="block">
                    <img
                      src={games[8].cover}
                      alt={games[8].titleCn}
                      onError={imgFallback}
                      className="rounded-none border border-white/15 shadow-[0_20px_40px_-16px_#000]"
                    />
                    <span className="mt-1.5 block truncate text-center text-[11px] text-bone-dim">
                      {games[8].titleCn}
                    </span>
                  </Link>
                </motion.div>
                )}
                <Link
                  to={`/game/${featured.slug}`}
                  className="group relative block overflow-hidden"
                >
                  <img
                    src={featured.shots?.[0] ?? featured.keyart ?? featured.cover}
                    alt={featured.titleCn}
                    onError={imgFallback}
                    className="aspect-[16/10] w-full object-cover transition-transform duration-[900ms] ease-[cubic-bezier(0.22,0.68,0,1)] group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/35 to-transparent" />
                  <span className="absolute left-3.5 top-3.5 inline-flex items-center gap-1.5 text-[11px] text-bone/80">
                    <Sparkle size={11} weight="fill" className="text-brand" /> 本周精选
                  </span>
                  <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 p-4">
                    <div className="min-w-0">
                      <div className="truncate text-[17px] font-semibold">{featured.titleCn}</div>
                      <div className="mono mt-1 truncate text-[11px] text-bone-dim">
                        {featured.engine} / {featured.runMode === 'web' ? '网页版' : '客户端'}
                      </div>
                    </div>
                    <span className="btn btn-primary btn-sm shrink-0">
                      <Play size={12} weight="fill" /> 查看游戏
                    </span>
                  </div>
                </Link>
              </div>
            </div>
          </div>
        </motion.div>
      </section>

      {/* ================= 引擎条 ================= */}
      <div className="wrap">
        <div className="flex items-center gap-4 overflow-x-auto border-y border-line-soft py-3.5 no-scrollbar">
          <span className="mono shrink-0 text-muted-dim">支持的引擎</span>
          <div className="flex shrink-0 items-center gap-1.5">
            {engines.map((e) => {
              const count = games.filter((g) => g.engine === e.name).length;
              return (
                <Link
                  key={e.name}
                  to={`/explore?engine=${encodeURIComponent(e.name)}`}
                  className="chip"
                >
                  {e.name}
                  <span className="mono text-muted-dim">{count}</span>
                </Link>
              );
            })}
          </div>
          <span className="mono ml-auto hidden shrink-0 text-muted-dim md:block">
            不限制构建格式
          </span>
        </div>
      </div>

      {/* ================= 正在热玩：横向 ================= */}
      <section className="mt-16 md:mt-24">
        <div className="wrap">
          <SectionHead
            title="正在热玩"
            note="按试玩次数排的"
            action={
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => scrollRow(-1)}
                  className="grid h-9 w-9 place-items-center rounded-full border border-line text-muted transition-colors hover:border-line-bright hover:text-bone"
                  aria-label="向左滚动"
                >
                  <ArrowLeft size={14} weight="bold" />
                </button>
                <button
                  onClick={() => scrollRow(1)}
                  className="grid h-9 w-9 place-items-center rounded-full border border-line text-muted transition-colors hover:border-line-bright hover:text-bone"
                  aria-label="向右滚动"
                >
                  <ArrowRight size={14} weight="bold" />
                </button>
              </div>
            }
          />
        </div>
        <div
          ref={rowRef}
          className="flex gap-4 overflow-x-auto pb-3 pl-7 pr-7 pt-1 drag-scroll no-scrollbar md:pl-[calc(50vw-652px)]"
        >
          {hot.map((g) => (
            <div key={g.slug} className="w-[268px] shrink-0 sm:w-[310px]">
              <GamePost game={g} ratio="wide" />
            </div>
          ))}
        </div>
      </section>

      {/* ================= 精选：嵌套容器 ================= */}
      <section className="wrap mt-16 md:mt-24">
        <div className="shell shell-tint-brand noise">
          <div className="relative">
            <SectionHead
              title="编辑精选"
              note="这几款值得你先关掉别的标签页"
              action={<TextLink to="/explore">全部游戏</TextLink>}
            />
            <div className="grid-12 items-start">
              <div className="col-span-12 lg:col-span-8">
                <GamePost
                  game={games[2] ?? featured}
                  ratio="wide"
                  className="h-[300px] w-full sm:h-[340px] lg:h-[380px] shadow-[0_30px_60px_-30px_#000]"
                />
              </div>
              {games[4] && <div className="col-span-12 lg:col-span-4">
                <GamePost game={games[4]} ratio="portrait" className="h-[300px] w-full sm:h-[340px] lg:h-[380px]" />
              </div>}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[games[6], games[7], games[10]].filter(Boolean).map((g) => (
                <Link
                  key={g.slug}
                  to={`/game/${g.slug}`}
                  className="group flex items-center gap-3 rounded-none border border-line-soft bg-ink-900/50 p-2 transition-colors hover:border-line-bright"
                >
                  <img
                    src={g.cover}
                    alt=""
                    className="h-[46px] w-[35px] shrink-0 rounded-[2px] object-cover"
                    loading="lazy"
                    onError={imgFallback}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium transition-colors group-hover:text-brand">
                      {g.titleCn}
                    </span>
                    <span className="mono mt-0.5 block truncate text-muted-dim">
                      {g.engine}
                    </span>
                  </span>
                  <span className="mono shrink-0 text-muted-dim">{formatCount(g.plays)}</span>
                </Link>
              ))}
              <Link
                to="/explore?sort=recommended"
                className="flex items-center justify-between rounded-none border border-line-soft bg-ink-900/50 px-4 py-3 transition-colors hover:border-line-bright"
              >
                <span className="max-w-[24ch] text-[12.5px] leading-relaxed text-muted">
                  站长手挑，不看数据只看手感。
                </span>
                <ArrowRight size={14} weight="bold" className="shrink-0 text-bone-dim" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ================= 分类：有色瓷砖 ================= */}
      <section id="categories" className="wrap mt-16 md:mt-24">
        <Reveal>
          <div className="shell shell-tint-teal noise">
            <div className="relative">
              <SectionHead
                title="按分类找"
                note="九个入口，每个后面是一批同类的作品"
                action={<TextLink to="/explore">全部 {games.length} 款</TextLink>}
              />
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {categories.map((c, i) => {
                  const count = games.filter((g) => g.categories.includes(c.name)).length;
                  return (
                  <Link
                    key={c.slug}
                    to={`/explore?category=${encodeURIComponent(c.name)}`}
                    onMouseEnter={() => setActiveCat(i)}
                    onFocus={() => setActiveCat(i)}
                    className="group relative overflow-hidden rounded-[2px] border border-line p-4 transition-colors duration-300 hover:border-line-bright"
                  >
                    <img
                      src={c.preview}
                      alt=""
                      className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${
                        activeCat === i ? 'opacity-35' : 'opacity-[0.16]'
                      } group-hover:opacity-35`}
                      loading="lazy"
                    />
                    <div className="relative flex items-start justify-between">
                      <div>
                        <div className="text-[16px] font-semibold text-bone">{c.name}</div>
                        <div className="mt-0.5 text-[12.5px] text-bone-dim/85">{c.desc}</div>
                      </div>
                      <CaretRight
                        size={14}
                        weight="bold"
                        className="mt-1 text-bone-dim/50 transition-transform duration-300 group-hover:translate-x-1"
                      />
                    </div>
                    <div className="relative mt-8">
                      <span className="mono text-[11px] text-bone-dim/60">{count} 款</span>
                    </div>
                  </Link>
                  );
                })}
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* ================= 最新发布：紧凑列表 ================= */}
      <section className="wrap mt-16 md:mt-24">
        <SectionHead
          title="最新上架"
          note="最近发布的作品"
          action={<TextLink to="/explore?sort=new">看更多新品</TextLink>}
        />
        <div className="grid-12">
          <div className={`col-span-12 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4 ${byNew.length > 4 ? 'lg:col-span-8' : ''}`}>
            {byNew.slice(0, 4).map((g) => (
              <GamePost key={g.slug} game={g} ratio="portrait" />
            ))}
          </div>
          {byNew.length > 4 && (
            <div className="col-span-12 lg:col-span-4">
              <div className="rounded-none border border-line-soft bg-ink-800 p-2">
                <div className="mono px-3 py-2 text-muted-dim">最近更新</div>
                {byNew.slice(4, 9).map((g, i) => (
                  <GameRow key={g.slug} game={g} index={i} />
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ================= 两种运行方式 ================= */}
      <section id="run-modes" className="wrap mt-16 md:mt-24">
        <SectionHead
          title="两种发布方式，各走各的路"
          note="统一的是发布信息规范，不是构建产物格式"
        />
        <div className="grid gap-4 md:grid-cols-2">
          <RunPanel
            kind="web"
            icon={<Browser size={16} weight="duotone" />}
            title="网页试玩"
            desc="提交独立站点上的网页游戏入口，通过审核后可在平台内运行。"
            points={['无需安装', '独立域名 + 沙箱 iframe 运行', '首包建议控制在 80 MB 以内']}
            shot={games[0].shots?.[1]}
            sample="Unity WebGL · Godot Web · Cocos Web · 静态站点"
          />
          <RunPanel
            kind="download"
            icon={<DownloadSimple size={16} weight="duotone" />}
            title="客户端下载"
            desc="提供桌面安装程序或压缩包，详情页展示文件类型、大小与版本更新记录。"
            points={['Windows / macOS / Linux 分平台发布', '版本号 + 更新日志随包记录', '下载前先看系统要求']}
            shot={games[0].keyart}
            sample="Unity Windows · Unreal Win64 · Godot Windows · 自建安装包"
          />
        </div>
      </section>

      {/* ================= 开发者：纸色反色带 ================= */}
      <section id="for-devs" className="mt-16 md:mt-24">
        <div className="wrap">
          <div className="relative overflow-hidden rounded-none bg-paper px-6 py-14 text-paper-ink md:px-14 md:py-16">
            <div className="grid-12 items-start">
              <div className="col-span-12 lg:col-span-6">
                <h2 className="text-[clamp(2rem,3.4vw,3.1rem)] font-bold leading-[1.08] tracking-[-0.035em]">
                  把作品放上货架，
                  <br />
                  剩下的交给玩家。
                </h2>
                <p className="mt-5 max-w-[38ch] text-[14.5px] leading-[1.72] text-paper-muted">
                  不用为了上架把游戏改成统一格式。填完发布信息提交审核，通过后就有公开链接，
                  网页版当场可玩，桌面版直接放包。
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <Link to="/upload" className="btn btn-ink btn-lg">
                    开始发布
                  </Link>
                  <Link
                    to="/me"
                    className="text-[13.5px] font-medium text-paper-ink/70 underline-offset-4 hover:text-paper-ink hover:underline"
                  >
                    先看我的草稿
                  </Link>
                </div>
              </div>
              <ol className="col-span-12 mt-10 lg:col-span-6 lg:mt-0">
                {[
                  ['打包构建', 'Unity / Unreal / Godot / Cocos 按各自方式导出，网页版传产物目录，桌面版传压缩包。'],
                  ['填写发布信息', '封面、截图、分类、引擎、支持的平台和版本号 —— 只填一次，之后更新复用。'],
                  ['选择运行方式', '网页试玩或客户端下载，按你的构建产物来选。'],
                ].map(([title, desc], i) => (
                  <li
                    key={title}
                    className="flex gap-5 border-t border-paper-ink/12 py-5 first:border-t-0 first:pt-0"
                  >
                    <span className="mono shrink-0 pt-1 text-paper-muted">0{i + 1}</span>
                    <div>
                      <div className="text-[16px] font-semibold">{title}</div>
                      <p className="mt-1.5 max-w-[42ch] text-[13.5px] leading-relaxed text-paper-muted">
                        {desc}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      </section>

      {/* ================= 开发者：灰米色便签 ================= */}
      <section className="wrap mt-16 md:mt-24">
        <SectionHead title="平台上的开发者" note={`${devs.length} 位开发者`} />
        <div className="grid gap-3 sm:grid-cols-3">
          {devs.slice(0, 3).map((c) => (
            <Link
              key={c.handle}
              to={`/creator/${c.handle}`}
              className="group bg-note px-5 py-5 text-note-ink transition-colors duration-200 hover:bg-note-hi"
            >
              <div className="flex items-start justify-between gap-4">
                <span className="avatar-sq on-note h-10 w-10 text-[14px]" aria-hidden="true">
                  {c.name.slice(0, 1)}
                </span>
                <span className="mono text-[10px] text-note-ink/55">
                  {games.filter((g) => g.studio.handle === c.handle).length} 款
                </span>
              </div>
              <div className="serif mt-6 text-[15px] leading-none">{c.name}</div>
              <p className="mt-2 line-clamp-2 text-[11.5px] leading-relaxed text-note-ink/65">
                {c.bio}
              </p>
            </Link>
          ))}
        </div>
      </section>

    </>
  );
}

function RunPanel({
  kind,
  icon,
  title,
  desc,
  points,
  shot,
  sample,
}: {
  kind: 'web' | 'download';
  icon: React.ReactNode;
  title: string;
  desc: string;
  points: string[];
  shot?: string;
  sample: string;
}) {
  const accent = kind === 'web' ? 'var(--color-teal)' : 'var(--color-brand)';
  return (
    <div className="overflow-hidden rounded-none border border-line-soft bg-ink-800">
      {/* 迷你设备框：让说明变成"看得见的东西" */}
      <div className="p-3 pb-0">
        <div className="overflow-hidden rounded-none border border-line bg-ink-950">
          <div className="flex items-center gap-2 border-b border-line-soft px-3 py-2">
            {kind === 'web' ? (
              <>
                <span className="flex gap-1" aria-hidden="true">
                  <i className="h-2 w-2 rounded-full bg-line-bright" />
                  <i className="h-2 w-2 rounded-full bg-line-bright" />
                  <i className="h-2 w-2 rounded-full bg-line-bright" />
                </span>
                <span className="mono ml-1 truncate rounded-[5px] bg-ink-800 px-2 py-0.5 text-[10.5px] text-muted-dim">
                  play.yourgame.dev
                </span>
              </>
            ) : (
              <>
                <DownloadSimple size={12} weight="bold" className="text-muted-dim" />
                <span className="mono truncate text-[10.5px] text-muted-dim">
                  YourGame-1.0.0-win64.zip · 62 MB
                </span>
              </>
            )}
          </div>
          <div className="relative">
            <img
              src={shot ?? ''}
              alt=""
              className="aspect-[16/9] w-full object-cover"
              loading="lazy"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-ink-950/55 via-transparent to-transparent" />
          </div>
        </div>
      </div>

      <div className="p-6">
        <div className="flex items-center gap-2" style={{ color: accent }}>
          {icon}
          <span className="text-[13px] font-semibold" style={{ color: 'var(--color-bone)' }}>
            {title}
          </span>
        </div>
        <p className="mt-3 text-[13.5px] leading-relaxed text-bone-dim">{desc}</p>
        <ul className="mt-4 space-y-2">
          {points.map((p) => (
            <li key={p} className="flex gap-2.5 text-[13px] text-bone-dim/80">
              <span
                className="mt-[9px] h-[1px] w-2.5 shrink-0 bg-line-bright"
                aria-hidden="true"
              />
              {p}
            </li>
          ))}
        </ul>
        <div className="mono mt-5 border-t border-line-soft pt-3 text-muted-dim">{sample}</div>
      </div>
    </div>
  );
}
