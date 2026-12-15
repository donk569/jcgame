import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Bookmark,
  ArrowLeft,
  CaretLeft,
  CaretRight,
  Heart,
  Play,
  ShareNetwork,
  X,
} from '@phosphor-icons/react';
import { CatalogTile } from '@/components/GameCard';
import { PlayModal } from '@/components/PlayModal';
import { GameComments } from '@/components/GameComments';
import { GameDownload } from '@/components/GameDownload';
import { ReportGame } from '@/components/ReportGame';
import { recordGameActivity } from '@/api/stats';
import { getGameLaunchUrl } from '@/lib/gameLaunch';
import { useToast } from '@/components/Toast';
import { useAppStore } from '@/store/AppStore';
import { formatBytes, formatCount } from '@/lib/format';
import { imgFallback } from '@/lib/img';
import { useDocumentMeta } from '@/lib/pageMeta';
import { useGame, useCreator, useGames } from '@/hooks/useData';
import { HAS_BACKEND } from '@/api/supabase';
import NotFound from './NotFound';

export default function GameDetail() {
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const { game, isLoading, failed } = useGame(slug);
  const games = useGames();
  const creator = useCreator(game?.studio.handle);
  const toast = useToast();
  const store = useAppStore();
  const saved = slug ? store.isSaved(slug) : false;
  const liked = slug ? store.isLiked(slug) : false;
  /** 只在本次会话里点过赞才给数字 +1（服务端聚合值已包含历史那一票） */
  const [likedLocally, setLikedLocally] = useState(false);

  useDocumentMeta({
    title: game ? `${game.titleCn} — JCGame` : undefined,
    description: game?.tagline,
    image: game ? game.keyart ?? game.cover : undefined,
  });

  const [playOpen, setPlayOpen] = useState(false);
  const [shot, setShot] = useState(0);
  const [lightbox, setLightbox] = useState(false);
  const webLaunchAddress = game?.webBuild?.launchUrl;
  const launchUrl = useMemo(() => getGameLaunchUrl(webLaunchAddress, window.location.origin), [webLaunchAddress]);

  useEffect(() => {
    if (params.get('play') === '1' && game?.runMode === 'web' && launchUrl) {
      setPlayOpen(true);
      params.delete('play');
      setParams(params, { replace: true });
    }
  }, [params, setParams, game, launchUrl]);

  // 灯箱：Esc 关闭、左右方向键翻页、锁住背景滚动
  useEffect(() => {
    if (!lightbox) return;
    const total = game?.shots?.length ? game.shots.length : 1;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightbox(false);
      else if (event.key === 'ArrowLeft' && total > 1) setShot((i) => (i - 1 + total) % total);
      else if (event.key === 'ArrowRight' && total > 1) setShot((i) => (i + 1) % total);
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
    };
  }, [lightbox, game]);

  const related = useMemo(() => {
    if (!game) return [];
    return games
      .filter((g) => g.slug !== game.slug)
      .sort((a, b) => {
        const score = (x: typeof a) =>
          (x.engine === game.engine ? 2 : 0) +
          x.categories.filter((c) => game.categories.includes(c)).length;
        return score(b) - score(a);
      })
      .slice(0, 4);
  }, [game, games]);

  if (isLoading) return <p className="wrap inner-page text-muted" role="status">正在加载游戏信息…</p>;
  // 查不到时区分两种情况：后端/网络故障不该让玩家以为作品被删了
  if (!game) {
    if (failed) {
      return (
        <div className="wrap inner-page py-20">
          <h1 className="serif-title text-[24px]">暂时读不到这个作品</h1>
          <p className="mt-3 text-[13.5px] text-muted">可能是网络或数据服务暂时不可用，作品本身还在。</p>
          <button type="button" className="btn btn-ghost btn-sm mt-5" onClick={() => window.location.reload()}>
            重新加载
          </button>
        </div>
      );
    }
    return <NotFound />;
  }

  const shots = game.shots?.length ? game.shots : [game.cover];
  const isWeb = game.runMode === 'web';

  const share = async () => {
    const url = `${window.location.origin}${window.location.pathname}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.push('链接已复制', 'ok');
    } catch {
      toast.push(`复制失败，手动复制：${url}`);
    }
  };

  const actions = (
    <>
      <motion.button
        whileTap={{ scale: 0.92 }}
        onClick={() => {
          // 未登录时点了只会写进 localStorage，刷新 / 登录后就被覆盖 —— 属于「假成功」，先拦住
          if (HAS_BACKEND && !store.backendUserId) {
            toast.push('登录后才能收藏');
            return;
          }
          const on = slug ? store.toggleSaved(slug) : false;
          toast.push(on ? '已收藏，去工作台看' : '已取消收藏', 'ok');
        }}
        className={`btn ${saved ? 'btn-primary' : 'btn-ghost'} btn-icon`}
        aria-pressed={saved}
        aria-label={saved ? '取消收藏' : '收藏'}
      >
        <motion.span animate={saved ? { scale: [1, 1.25, 1] } : {}} transition={{ duration: 0.3 }}>
          <Bookmark size={17} weight={saved ? 'fill' : 'regular'} />
        </motion.span>
      </motion.button>
      <motion.button
        whileTap={{ scale: 0.92 }}
        onClick={() => {
          if (HAS_BACKEND && !store.backendUserId) {
            toast.push('登录后才能点赞');
            return;
          }
          if (slug) setLikedLocally(store.toggleLiked(slug));
        }}
        className="btn btn-ghost h-[46px] gap-2 px-4"
        aria-pressed={liked}
        aria-label="点赞"
      >
        <motion.span
          animate={liked ? { scale: [1, 1.35, 0.95, 1] } : { scale: 1 }}
          transition={{ duration: 0.42, ease: [0.22, 0.68, 0, 1] }}
          className={liked ? 'text-warm' : ''}
        >
          <Heart size={17} weight={liked ? 'fill' : 'regular'} />
        </motion.span>
        {/* likes 是服务端聚合值，已经包含自己那一票；只有本次会话新点的赞才 +1 */}
        <span className="mono">{formatCount(game.likes + (liked && likedLocally ? 1 : 0))}</span>
      </motion.button>
      <button onClick={share} className="btn btn-ghost btn-icon" aria-label="分享">
        <ShareNetwork size={17} />
      </button>
    </>
  );

  const meta = (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        {game.categories.map((c) => (
          <Link
            key={c}
            to={`/explore?category=${encodeURIComponent(c)}`}
            className="text-[12px] text-bone-dim transition-colors hover:text-brand"
          >
            {c}
          </Link>
        ))}
        <span className="h-3 w-px bg-line" aria-hidden="true" />
        <span className={`text-[12px] ${isWeb ? 'text-teal' : 'text-warm'}`}>
          {isWeb ? '网页试玩' : '客户端下载'}
        </span>
      </div>
      <h1 className="mt-3 text-[clamp(2.1rem,4.4vw,3.6rem)] font-extrabold leading-none tracking-[-0.04em] text-bone">
        {game.titleCn}
      </h1>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-bone-dim">
        <Link
          to={`/creator/${game.studio.handle}`}
          className="link-underline font-medium hover:text-brand"
        >
          {game.studio.name}
        </Link>
        <span className="text-bone-dim/40">/</span>
        <span className="mono text-muted">{game.title}</span>
        <span className="text-bone-dim/40">/</span>
        <span className="mono text-muted">v{game.version}</span>
      </div>
      <p className="mt-3 max-w-[46ch] text-[14px] leading-relaxed text-bone-dim">
        {game.tagline}
      </p>
    </>
  );

  return (
    <article className="wrap inner-page game-page">
      <Link to="/explore" className="inner-back"><ArrowLeft size={15} aria-hidden="true" />探索游戏</Link>
      <header className={`game-masthead ${game.keyart ? 'has-keyart' : ''}`}>
        <div className="game-masthead-art">
          <img src={game.keyart ?? game.cover} alt={game.keyart ? '' : `${game.titleCn} 封面`} fetchPriority="high" onError={imgFallback} />
        </div>
        <div className="game-masthead-copy">
          {meta}
          <div className="game-actions">
            {isWeb && launchUrl && (
              <button className="btn btn-primary" onClick={() => setPlayOpen(true)}>
                <Play size={16} weight="fill" /> 网页试玩
              </button>
            )}
            {actions}
          </div>
          {isWeb
            ? !launchUrl && <p className="mt-3 text-[13px] text-muted">开发者暂未提供可用的网页运行地址。</p>
            : <GameDownload game={game} onDownload={() => void recordGameActivity(game.slug, 'download')} />}
        </div>
      </header>

      <div className="game-body">
        <div className="min-w-0">
          {/* 画面：主图 + 缩略图切换 */}
          <section className="game-section">
            <div className="mb-3 flex items-end justify-between">
              <h2>游戏画面</h2>
              <button
                onClick={() => setLightbox(true)}
                className="text-[12.5px] text-muted transition-colors hover:text-brand"
              >
                放大看
              </button>
            </div>
            {(game.shots?.length ?? 0) > 0 && (
            <div className="relative overflow-hidden bg-ink-900">
              <AnimatePresence mode="wait">
                <motion.img
                  key={shots[shot]}
                  src={shots[shot]}
                  alt={`${game.titleCn} 画面 ${shot + 1}`}
                  onError={imgFallback}
                  className="mx-auto block max-h-[620px] w-auto max-w-full"
                  initial={{ opacity: 0, scale: 1.01 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.32, ease: [0.22, 0.68, 0, 1] }}
                />
              </AnimatePresence>
            </div>
            )}
            {shots.length > 1 && (
              <div className="game-filmstrip">
                {shots.map((src, i) => (
                  <button
                    key={src + i}
                    onClick={() => setShot(i)}
                    className={`relative overflow-hidden rounded-[2px] border-2 transition-all ${
                      i === shot ? 'border-brand' : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                    aria-label={`第 ${i + 1} 张画面`}
                    aria-pressed={i === shot}
                  >
                    <img src={src} alt="" className="h-14 w-24 object-cover" loading="lazy" onError={imgFallback} />
                  </button>
                ))}
              </div>
            )}
            {(!game.shots || game.shots.length === 0) && (
              <p className="mt-2 text-[12px] text-muted-dim">
                开发者只上传了封面，暂无游戏内截图。
              </p>
            )}
          </section>

          {/* 关于 */}
          <section className="game-section">
            <h2>关于这款游戏</h2>
            <div className="mt-3 max-w-[66ch] space-y-4 text-[15px] leading-[1.75] text-bone-dim">
              {game.description.map((p) => (
                <p key={p.slice(0, 12)}>{p}</p>
              ))}
            </div>
          </section>

          {/* 系统要求 / 运行环境 */}
          <section className="game-section">
            <h2>{isWeb ? '运行环境' : '系统要求'}</h2>
            <dl className="mt-3 overflow-hidden rounded-none border border-line-soft">
              {(isWeb
                ? [
                    ['运行方式', '浏览器内运行（WebGL / WASM）'],
                    ['入口文件', game.webBuild?.entry ?? 'index.html'],
                    ['构建体积', formatBytes(game.webBuild?.bytes ?? 0)],
                    ['引擎版本', game.webBuild?.engineVersion ?? game.engineVersion],
                    ['隔离域', game.webBuild?.host ?? '—'],
                  ]
                : (game.download?.requirements ?? []).map((r) => [r.label, r.value])
              ).filter(([, v]) => Boolean(v)).map(([k, v], i) => (
                <div
                  key={k}
                  className={`flex items-baseline justify-between gap-6 px-4 py-3 ${
                    i % 2 === 0 ? 'bg-ink-800/50' : ''
                  }`}
                >
                  <dt className="shrink-0 text-[13px] text-muted">{k}</dt>
                  <dd className="text-right text-[13px] text-bone-dim">{v}</dd>
                </div>
              ))}
            </dl>
          </section>

          {/* 更新日志 */}
          {game.changelog && (
            <section className="game-section">
              <h2>更新日志</h2>
              <ol className="mt-4 space-y-6">
                {game.changelog.map((c) => (
                  <li key={c.version} className="relative pl-5">
                    <span className="absolute left-0 top-[7px] h-[7px] w-[7px] rounded-full bg-brand/70" />
                    <span className="absolute bottom-0 left-[3px] top-5 w-px bg-line" aria-hidden="true" />
                    <div className="flex items-center gap-2.5">
                      <span className="mono text-bone">v{c.version}</span>
                      <span className="mono text-muted-dim">{c.date}</span>
                    </div>
                    <ul className="mt-2 space-y-1.5">
                      {c.notes.map((n) => (
                        <li key={n} className="text-[13.5px] leading-relaxed text-muted">
                          {n}
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            </section>
          )}
          <GameComments key={game.slug} gameSlug={game.slug} />
        </div>

        {/* ---------- 右栏 ---------- */}
        <aside className="game-facts" aria-label="作品信息">
          <div className="sticky top-[92px] space-y-3">
            <div className="pb-3">
              <div className="flex items-center gap-3">
                <span
                  className="avatar-sq h-10 w-10 border border-line text-[14px]"
                  aria-hidden="true"
                >
                  {game.studio.name.slice(0, 1)}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-semibold">{game.studio.name}</div>
                  <div className="mono mt-0.5 text-muted-dim">
                    {creator ? `${formatCount(creator.followers)} 关注` : '新加入'}
                  </div>
                </div>
                <Link
                  to={`/creator/${game.studio.handle}`}
                  className="ml-auto shrink-0 rounded-[2px] border border-line px-2.5 py-1 text-[12px] text-bone-dim transition-colors hover:border-brand hover:text-brand"
                >
                  主页
                </Link>
              </div>

              <dl className="game-fact-list">
                {[
                  ['引擎', game.engine],
                  ['引擎版本', game.engineVersion],
                  ['支持平台', game.platforms.join(' / ')],
                  ['运行方式', isWeb ? '网页试玩' : '客户端下载'],
                  ['版本', `v${game.version}`],
                  ['最后更新', game.updatedAt],
                  ['价格', game.price === 'free' ? '免费' : '付费'],
                ].filter(([, v]) => Boolean(v)).map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between gap-3">
                    <dt className="text-[12.5px] text-muted">{k}</dt>
                    <dd className="mono text-right text-[12px] text-bone-dim">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="border-t border-line-soft pt-5">
              <div className="mono mb-3 text-muted-dim">标签</div>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {game.tags.map((t) => (
                  <Link
                    key={t}
                    to={`/explore?tag=${encodeURIComponent(t)}`}
                    className="text-[12.5px] text-bone-dim transition-colors hover:text-brand"
                  >
                    {t}
                  </Link>
                ))}
              </div>
            </div>

            <ReportGame key={game.slug} slug={game.slug} />
          </div>
        </aside>
      </div>

      {/* ---------- 相似 ---------- */}
      <section className="mt-14 border-t border-line pt-7">
        <div className="section-head">
          <h2 className="display-h2">相似的游戏</h2>
          <Link to="/explore" className="text-[13.5px] text-bone-dim hover:text-brand">
            更多
          </Link>
        </div>
        <div className="catalog-grid">
          {related.map((g) => (
            <CatalogTile key={g.slug} game={g} />
          ))}
        </div>
      </section>

      {isWeb && launchUrl && playOpen && (
        <PlayModal game={game} url={launchUrl} onClose={() => setPlayOpen(false)}
          onLaunch={() => void recordGameActivity(game.slug, 'play')} />
      )}

      {/* ---------- 灯箱 ---------- */}
      <AnimatePresence>
        {lightbox && (
          <motion.div
            className="fixed inset-0 z-[105] flex items-center justify-center bg-ink-950/94 p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={(event) => { if (event.target === event.currentTarget) setLightbox(false); }}
            role="dialog"
            aria-modal="true"
            aria-label={`${game.titleCn} 画面大图`}
          >
            <button
              className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-[2px] border border-line text-bone"
              onClick={() => setLightbox(false)}
              aria-label="关闭"
            >
              <X size={18} weight="bold" />
            </button>
            <button
              className="absolute left-3 grid h-10 w-10 place-items-center rounded-[2px] border border-line text-bone md:left-8"
              onClick={() => setShot((i) => (i - 1 + shots.length) % shots.length)}
              aria-label="上一张"
            >
              <CaretLeft size={18} weight="bold" />
            </button>
            <img
              src={shots[shot]}
              alt={`${game.titleCn} 画面`}
              onError={imgFallback}
              className="max-h-[84vh] w-auto max-w-full rounded-none border border-line"
            />
            <button
              className="absolute right-3 grid h-10 w-10 place-items-center rounded-[2px] border border-line text-bone md:right-8"
              onClick={() => setShot((i) => (i + 1) % shots.length)}
              aria-label="下一张"
            >
              <CaretRight size={18} weight="bold" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}
