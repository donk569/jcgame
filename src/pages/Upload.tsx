import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  CheckCircle,
  CloudArrowUp,
  FileArchive,
  Info,
  Plus,
  Trash,
} from '@phosphor-icons/react';
import { useToast } from '@/components/Toast';
import { useAppStore } from '@/store/AppStore';
import { insertGame, uploadFile } from '@/api/backend';
import { uploadDesktopBuild } from '@/api/distribution';
import { fetchMyGames, toStoredAsset, updateMyGame, setMyGameState } from '@/api/manage';
import { HAS_BACKEND } from '@/api/supabase';
import { getGameLaunchUrl } from '@/lib/gameLaunch';
import { installerFileName } from '@/lib/installerName';
import type { BuildPlan } from '@/lib/installer';
import type { DraftForm, DownloadBuild, Game } from '@/api/types';
import { getCategories, getEngines, getEngineBuildGuide, getCurrentUser } from '@/api';
import { formatBytes } from '@/lib/format';

type Picked = { name: string; size: number; url?: string; file?: File };
const desktopPlatforms = ['Windows', 'macOS', 'Linux'] as const;

const engineOptions = [...getEngines().map((e) => e.name), 'GameMaker', 'RPG Maker', '其它引擎'];
const steps = ['基本信息', '媒体', '运行与技术', '检查并发布'];

/** 输入长度上限：和数据库 CHECK 约束保持一致，前端先挡一道，避免提交后才发现 */
const TITLE_LIMIT = 60;
const TAGLINE_LIMIT = 90;
const ENGINE_LIMIT = 30;
const VERSION_LIMIT = 24;
const CHANGELOG_LIMIT = 500;
const CATEGORY_LIMIT = 3;

const initial = {
  title: '',
  titleEn: '',
  tagline: '',
  developer: getCurrentUser().name,
  cats: [] as string[],
  tags: [] as string[],
  cover: null as Picked | null,
  shots: [] as Picked[],
  runMode: 'web' as 'web' | 'download',
  engine: '',
  engineOther: '',
  launchUrl: '',
  build: null as Picked | null,
  /** ZIP 包里供桌面快捷方式指向的主程序（相对安装目录的路径） */
  mainExe: '',
  /** 超过 50 MB 的包走外部直链（GitHub Releases / 对象存储），与 build 二选一 */
  downloadUrl: '',
  /** 安装程序是否创建桌面快捷方式（详情页据此提示「选择安装位置，安装后从桌面启动」） */
  desktopShortcut: true,
  platforms: ['Windows'] as string[],
  version: '0.1.0',
  changelog: '',
};

/** 外部下载直链：只接受 http/https，且必须带路径（防止填成站点首页） */
function isValidDownloadUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
    return url.pathname.replace(/\/+$/, '').length > 1;
  } catch {
    return false;
  }
}

function fileNameFromUrl(raw: string): string {
  try {
    const name = decodeURIComponent(new URL(raw).pathname.split('/').filter(Boolean).pop() ?? '');
    return name || '安装包';
  } catch {
    return '安装包';
  }
}

export default function Upload() {
  const toast = useToast();
  const navigate = useNavigate();
  const categories = getCategories();
  const engineBuildGuide = getEngineBuildGuide();
  const store = useAppStore();
  const [params] = useSearchParams();
  const draftId = params.get('draft');
  const editSlug = params.get('edit');
  const restored = draftId ? store.drafts.find((d) => d.id === draftId) : undefined;
  const [editGame, setEditGame] = useState<Game | null>(null);
  const [editLoading, setEditLoading] = useState(Boolean(editSlug));
  const [editError, setEditError] = useState('');
  /** 上传的构建包分析结果：决定是否自动封装安装程序 / 替换图标 */
  const [plan, setPlan] = useState<BuildPlan | null>(null);
  const [planning, setPlanning] = useState(false);
  const [publishStage, setPublishStage] = useState('');

  const [step, setStep] = useState(restored ? Math.min(Math.round((restored.progress / 100) * 3), 3) : 0);
  const [form, setForm] = useState(() => {
    if (!restored) return initial;
    const f = restored.form;
    return {
      ...initial,
      title: f.title,
      titleEn: f.titleEn,
      tagline: f.tagline,
      developer: f.developer,
      cats: f.cats,
      tags: f.tags,
      cover: f.coverName ? ({ name: f.coverName, size: 0, url: undefined } as Picked) : null,
      shots: f.shotNames.map((name) => ({ name, size: 0, url: undefined }) as Picked),
      runMode: f.runMode,
      launchUrl: f.launchUrl ?? '',
      engine: f.engine,
      engineOther: f.engineOther,
      version: f.version,
      changelog: f.changelog,
    };
  });
  useEffect(() => {
    if (!editSlug) return;
    let active = true;
    void fetchMyGames().then(
      (games) => {
        const game = games.find((g) => g.slug === editSlug);
        if (!active) return;
        if (!game) {
          setEditError('没找到这个作品，或你没有编辑权限。');
          setEditLoading(false);
          return;
        }
        submissionId.current = game.slug;
        setEditGame(game);
        const known = engineOptions.includes(game.engine);
        setForm({
          title: game.titleCn,
          titleEn: game.title === game.titleCn ? '' : game.title,
          tagline: game.tagline,
          developer: game.studio.name || getCurrentUser().name,
          cats: game.categories,
          tags: game.tags,
          cover: game.cover ? { name: '封面', size: 0, url: game.cover } : null,
          shots: (game.shots ?? []).map((url, i) => ({ name: `截图 ${i + 1}`, size: 0, url })),
          runMode: game.runMode,
          engine: known ? game.engine : '其它引擎',
          engineOther: known ? '' : game.engine,
          launchUrl: game.webBuild?.launchUrl ?? '',
          build: game.download?.storagePath
            ? { name: game.download.fileName || '已上传安装包', size: game.download.bytes, url: game.download.storagePath }
            : null,
          mainExe: game.download?.installer?.mainExe ?? '',
          downloadUrl: game.download && !game.download.storagePath ? (game.download.file ?? '') : '',
          desktopShortcut: game.download?.desktopShortcut ?? true,
          platforms: game.runMode === 'download' ? (game.platforms.length ? game.platforms : ['Windows']) : ['Windows'],
          version: game.version,
          changelog: '',
        });
        setStep(0);
        setEditLoading(false);
      },
      () => {
        if (!active) return;
        setEditError('读取作品失败，请回工作台重试。');
        setEditLoading(false);
      },
    );
    return () => { active = false; };
  }, [editSlug]);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [tagInput, setTagInput] = useState('');
  const [published, setPublished] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submissionInProgress = useRef(false);
  const submissionId = useRef<string>();
  const uploadedImages = useRef(new WeakMap<File, string>());
  const uploadedPackages = useRef(new WeakMap<File, string>());
  const [dir, setDir] = useState(1);

  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: '' }));
  };

  const effectiveEngine = form.engine === '其它引擎' ? form.engineOther.trim() : form.engine;
  const guide = engineBuildGuide[form.engine];

  /**
   * 收集校验错误（纯函数，不改状态）。
   * 发布和「下一步」共用这一份规则——之前这段逻辑在 publish() 里复制了一遍，
   * 两处一旦不同步，就会出现「能点发布但提示的是旧规则」这种鬼问题。
   */
  const collectErrors = (target: number) => {
    const e: Record<string, string> = {};
    if (target >= 1) {
      const title = form.title.trim();
      if (!title) e.title = '给游戏取个名字';
      else if (title.length > TITLE_LIMIT) e.title = `名称控制在 ${TITLE_LIMIT} 字以内`;
      if (form.titleEn.trim().length > TITLE_LIMIT) e.titleEn = `英文名控制在 ${TITLE_LIMIT} 字以内`;
      const tagline = form.tagline.trim();
      if (!tagline) e.tagline = '用一句话说清它是什么';
      else if (tagline.length > TAGLINE_LIMIT) e.tagline = `简介控制在 ${TAGLINE_LIMIT} 字以内`;
      if (form.cats.length === 0) e.cats = '至少选一个分类';
      else if (form.cats.length > CATEGORY_LIMIT) e.cats = `最多选 ${CATEGORY_LIMIT} 个分类`;
    }
    if (target >= 2 && !form.cover?.file && !form.cover?.url) e.cover = '封面是玩家第一眼看到的东西，必须上传';
    if (target >= 3) {
      if (!effectiveEngine) e.engine = '选择或填写你用的引擎';
      else if (effectiveEngine.length > ENGINE_LIMIT) e.engine = `引擎名控制在 ${ENGINE_LIMIT} 字以内`;
      if (form.runMode === 'web') {
        if (!getGameLaunchUrl(form.launchUrl.trim(), window.location.origin)) e.launchUrl = '填写可嵌入的独立 HTTPS 运行地址';
      } else {
        const external = form.downloadUrl.trim();
        if (!form.build?.file && !form.build?.url && !external) {
          e.build = '请选择安装包，或粘贴外部下载地址';
        } else if (!form.build?.file && external && !isValidDownloadUrl(external)) {
          e.downloadUrl = '请填写 http/https 开头的直链地址';
        } else if (form.build?.file && !/\.(zip|7z|exe|msi|dmg|tar\.gz)$/i.test(form.build.name)) {
          e.build = '不支持这个文件格式';
        }
        if (form.build?.file && plan?.mode === 'wrap-zip' && !form.mainExe.trim()) {
          e.mainExe = '请填写压缩包内的主程序（EXE），桌面快捷方式会指向它';
        }
        if (form.platforms.length !== 1) e.platforms = '每个安装包需要对应一个平台';
      }
      if (!form.version.trim()) e.version = '填一个版本号，例如 1.0.0';
      else if (form.version.trim().length > VERSION_LIMIT) e.version = `版本号控制在 ${VERSION_LIMIT} 字以内`;
      if (form.changelog.length > CHANGELOG_LIMIT) e.changelog = `更新说明控制在 ${CHANGELOG_LIMIT} 字以内`;
    }
    return e;
  };

  const validate = (target: number) => {
    const e = collectErrors(target);
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const go = (target: number) => {
    if (target > step && !validate(target)) return;
    setDir(target > step ? 1 : -1);
    setStep(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const addTag = () => {
    const v = tagInput.trim().replace(/[，,]/g, '');
    if (!v || form.tags.includes(v) || form.tags.length >= 8) return;
    set('tags', [...form.tags, v]);
    setTagInput('');
  };

  /** 选中安装包后立刻分析：ZIP/EXE 会被自动封装成带封面图标、可选安装路径、建桌面快捷方式的安装程序 */
  const handleBuildPicked = (f: Picked) => {
    set('build', f);
    set('mainExe', '');
    setPlan(null);
    if (!f.file) return;
    const file = f.file;
    setPlanning(true);
    // resedit（PE 资源编辑）体积不小，按需加载，不拖慢首页
    import('@/lib/installer')
      .then(({ inspectBuildFile }) => inspectBuildFile(file))
      .then((result) => {
        setPlan(result);
        if (result.mode === 'wrap-exe') set('mainExe', f.name);
        else if (result.mode === 'wrap-zip') set('mainExe', result.candidates[0] ?? '');
      })
      .catch(() => setPlan({ mode: 'raw', candidates: [], note: '构建包分析失败，将按原文件分发。' }))
      .finally(() => setPlanning(false));
  };

  const clearBuild = () => {
    set('build', null);
    set('mainExe', '');
    setPlan(null);
  };

  async function publish() {
    if (submissionInProgress.current) return;
    const errorsNow = collectErrors(3);
    if (Object.keys(errorsNow).length > 0) {
      // 把用户引导回第一个有错误的步骤，并提示具体原因
      setErrors(errorsNow);
      const keys = Object.keys(errorsNow);
      const firstKey = keys[0];
      const step0Fields = ['title', 'titleEn', 'tagline', 'cats'];
      const step1Fields = ['cover'];
      const targetStep = step0Fields.includes(firstKey) ? 0 : step1Fields.includes(firstKey) ? 1 : 2;
      toast.push(errorsNow[firstKey], 'error');
      setDir(-1);
      setStep(targetStep);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const ownerId = store.backendUserId;
    if (HAS_BACKEND && !ownerId) {
      toast.push('登录会话已失效，请重新登录');
      return;
    }

    submissionInProgress.current = true;
    setSubmitting(true);
    try {
      const date = new Date().toISOString().slice(0, 10);
      // slug 只用 ascii：中文标题不留拼音/汉字（URL 里会被百分号编码，很难看），
      // 兜底用短哈希，避免像之前那样挂一整串 UUID
      const titleSlug = (form.titleEn || form.title)
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      submissionId.current ??= `${titleSlug || 'game'}-${crypto.randomUUID().slice(0, 6)}`;
      const slug = submissionId.current;
      const isEdit = Boolean(editGame);
      const launchUrl = form.runMode === 'web' ? getGameLaunchUrl(form.launchUrl.trim(), window.location.origin) : null;
      const packageFile = form.runMode === 'download' ? form.build?.file : undefined;
      const uploadImage = async (picked: Picked | null) => {
        if (!picked) return;
        if (!picked.file) return picked.url; // 编辑模式：沿用已有图片，不重复上传
        if (ownerId) {
          const existing = uploadedImages.current.get(picked.file);
          if (existing) return existing;
          const { url } = await uploadFile(picked.file);
          uploadedImages.current.set(picked.file, url);
          return url;
        }
        const file = picked.file;
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('无法读取图片'));
          reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('无法读取图片'));
          reader.readAsDataURL(file);
        });
        return data;
      };

      const cover = await uploadImage(form.cover);
      if (!cover) throw new Error('请重新选择封面');
      const shots = (await Promise.all(form.shots.map(uploadImage))).filter((url): url is string => Boolean(url));
      const externalUrl = form.runMode === 'download' ? form.downloadUrl.trim() : '';
      let download: DownloadBuild | undefined;
      if (packageFile && ownerId) {
        // 先按封面 + 构建包合成真正的 Windows 安装程序（或给现成安装程序换图标），再上传
        const coverSource: Blob | string = form.cover?.file ?? cover;
        const wrapZip = plan?.mode === 'wrap-zip';
        const wrapExe = plan?.mode === 'wrap-exe';
        const wrap = wrapZip || wrapExe;
        const mainExe = wrapZip ? form.mainExe.trim().replace(/\\/g, '/') : packageFile.name;
        let uploadName = packageFile.name;
        let uploadBytes = packageFile.size;
        let installerInfo: DownloadBuild['installer'];
        if (wrap) {
          uploadName = installerFileName(form.titleEn.trim() || slug, form.version.trim());
          installerInfo = { wrapped: true, icon: 'cover', mainExe };
        } else if (plan?.mode === 'patch-icon') {
          installerInfo = { patched: true, icon: 'cover' };
        }
        let storagePath = uploadedPackages.current.get(packageFile);
        if (!storagePath) {
          let uploadBlob: Blob = packageFile;
          if (wrap) {
            setPublishStage('正在生成安装程序（写入封面图标）…');
            const { buildWrappedInstaller, loadInstallerStub } = await import('@/lib/installer');
            const stub = await loadInstallerStub();
            const wrapped = await buildWrappedInstaller({
              stub,
              payload: packageFile,
              kind: wrapZip ? 'zip' : 'exe',
              cover: coverSource,
              meta: {
                appName: form.title.trim() || '游戏',
                appId: slug,
                version: form.version.trim() || '1.0.0',
                publisher: store.profile?.name || store.user?.name || form.developer || 'JCGame',
                exeName: mainExe,
                homepage: `${window.location.origin}${import.meta.env.BASE_URL}game/${slug}/`,
              },
            });
            uploadBlob = wrapped.blob;
            uploadBytes = wrapped.bytes;
          } else if (plan?.mode === 'patch-icon') {
            setPublishStage('正在替换安装程序图标…');
            const { patchInstallerIcon } = await import('@/lib/installer');
            const patched = await patchInstallerIcon(packageFile, coverSource);
            uploadBlob = patched.blob;
            uploadBytes = patched.bytes;
          }
          setPublishStage('正在上传安装包…');
          storagePath = await uploadDesktopBuild(ownerId, uploadBlob, uploadName);
          uploadedPackages.current.set(packageFile, storagePath);
        }
        download = {
          platform: form.platforms[0] as DownloadBuild['platform'],
          arch: '',
          bytes: uploadBytes,
          file: '',
          fileName: uploadName,
          storagePath,
          desktopShortcut: wrap ? true : form.desktopShortcut,
          installer: installerInfo,
          requirements: [],
        };
      } else if (externalUrl && isValidDownloadUrl(externalUrl)) {
        // 大包走外部直链：不占 storage 配额，也不受单文件上限约束
        download = {
          platform: form.platforms[0] as DownloadBuild['platform'],
          arch: '',
          bytes: 0,
          file: externalUrl,
          fileName: fileNameFromUrl(externalUrl),
          desktopShortcut: form.desktopShortcut,
          requirements: [],
        };
      } else if (isEdit && editGame?.download) {
        // 编辑但未换安装包：沿用原包（file 允许为空，storagePath 已在库里）
        download = editGame.download;
      }
      const game: Game = {
        slug,
        title: form.titleEn || form.title,
        titleCn: form.title,
        tagline: form.tagline,
        description: [form.tagline],
        studio: { name: store.profile?.name || store.user?.name || form.developer, handle: store.user?.handle || getCurrentUser().handle },
        engine: effectiveEngine,
        // 引擎版本不是游戏版本：发布表单没有单独采集时留空，详情页会隐藏这一行
        engineVersion: isEdit && editGame ? editGame.engineVersion : '',
        categories: form.cats,
        tags: form.tags,
        runMode: form.runMode,
        platforms: form.runMode === 'download' ? form.platforms : ['Web'],
        version: form.version,
        updatedAt: date,
        releasedAt: isEdit && editGame ? editGame.releasedAt : date,
        plays: isEdit && editGame ? editGame.plays : 0,
        likes: isEdit && editGame ? editGame.likes : 0,
        price: 'free',
        cover,
        keyart: isEdit && editGame && form.shots.every((s) => !s.file)
          ? editGame.keyart ?? shots[0]
          : shots[0],
        shots,
        webBuild: launchUrl ? { entry: launchUrl.pathname, host: launchUrl.host, bytes: 0, engineVersion: isEdit && editGame?.webBuild?.engineVersion ? editGame.webBuild.engineVersion : '', launchUrl: launchUrl.href } : undefined,
        download,
        // 编辑时把新版本说明追加到最前，不覆盖历史
        changelog: form.changelog.trim()
          ? [{ version: form.version, date, notes: [form.changelog.trim()] }, ...(isEdit && editGame ? editGame.changelog ?? [] : [])]
          : (isEdit && editGame ? editGame.changelog ?? [] : []),
      };
      if (isEdit) {
        // 作者改资料走 security definer RPC，服务端校验 owner + 自动打回待审核
        await updateMyGame(slug, {
          title: game.title,
          title_cn: game.titleCn,
          tagline: game.tagline,
          description: game.description,
          studio: game.studio,
          engine: game.engine,
          engine_version: game.engineVersion,
          categories: game.categories,
          tags: game.tags,
          cover: toStoredAsset(game.cover),
          keyart: toStoredAsset(game.keyart),
          shots: (game.shots ?? []).map((s) => toStoredAsset(s)),
          web_build: game.webBuild ?? null,
          download: game.download ?? null,
          version: game.version,
          changelog: game.changelog ?? [],
        });
        // update_my_game 只在原状态是 approved 时自动打回 pending；
        // 被驳回 / 已下架的作品编辑保存后仍是原状态，必须显式重新提交，否则审核队列永远看不到它。
        if (editGame && (editGame.reviewState === 'rejected' || editGame.reviewState === 'hidden')) {
          await setMyGameState(slug, 'pending');
        }
        setEditGame({ ...game, reviewState: 'pending' });
      } else if (ownerId) await insertGame(game, ownerId);
      else store.addPublished(game);
      if (draftId) store.removeDraft(draftId);
      setPublished(true);
      window.scrollTo({ top: 0 });
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error ?? '');
      if (/duplicate key|23505/i.test(raw)) {
        // slug 撞了（重试/并发）：换一个新链接，让用户再点一次即可
        submissionId.current = undefined;
        toast.push('作品链接已被占用，已为你换一个新链接，请再点一次发布', 'error');
      } else if (/violates check constraint|23514/i.test(raw)) {
        toast.push('有字段超出允许范围（名称/简介/分类等），检查后再试', 'error');
      } else if (/Failed to fetch|NetworkError|network|timeout|aborted/i.test(raw)) {
        toast.push('网络中断，提交没有完成，请检查网络后重试', 'error');
      } else {
        toast.push(raw || '提交失败。请确认网络和文件大小后重试。', 'error');
      }
    } finally {
      submissionInProgress.current = false;
      setSubmitting(false);
      setPublishStage('');
    }
  }

  const checklist = useMemo(
    () => [
      { label: '游戏名称与简介', done: Boolean(form.title && form.tagline) },
      { label: '分类', done: form.cats.length > 0 },
      { label: '封面', done: Boolean(form.cover) },
      { label: '至少一张截图', done: form.shots.length > 0 },
      { label: '引擎信息', done: Boolean(effectiveEngine) },
      { label: '运行地址或安装包', done: form.runMode === 'web' ? Boolean(form.launchUrl.trim()) : Boolean(form.build?.file || form.build?.url || form.downloadUrl.trim()) },
      { label: '版本与更新说明', done: Boolean(form.version && form.changelog.trim()) },
    ],
    [form, effectiveEngine],
  );
  const doneCount = checklist.filter((c) => c.done).length;

  if (published) {
    return (
      <div className="wrap flex min-h-[64vh] flex-col items-center justify-center py-16 text-center">
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 340, damping: 18 }}
          className="grid h-16 w-16 place-items-center rounded-full bg-teal/14 text-teal"
        >
          <CheckCircle size={34} weight="duotone" />
        </motion.span>
        <h1 className="mt-6 text-[26px] font-bold tracking-[-0.03em]">{editGame ? '已经提交更新' : '已经提交发布'}</h1>
        <p className="mt-2 max-w-[42ch] text-[13.5px] leading-relaxed text-muted">
          《{form.title}》{HAS_BACKEND ? '已提交审核，通过后公开展示。' : '已保存到本地演示数据。'}
        </p>
        <div className="mt-7 flex gap-2">
          <Link to="/me" className="btn btn-primary btn-sm">
            回到工作台
          </Link>
          <button
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setPublished(false);
              setEditGame(null);
              submissionId.current = undefined;
              setForm(initial);
              setStep(0);
              if (editSlug) navigate('/upload', { replace: true });
            }}
          >
            再发一个
          </button>
        </div>
      </div>
    );
  }

  if (editLoading) {
    return <div className="wrap inner-page py-16 text-[13px] text-muted" role="status">正在读取作品资料…</div>;
  }
  if (editError) {
    return (
      <div className="wrap inner-page py-16">
        <p className="text-[13px] text-danger" role="alert">{editError}</p>
        <Link to="/me" className="link-underline mt-3 inline-block text-[13px] text-bone-dim">回到工作台 →</Link>
      </div>
    );
  }

  return (
    <div className="wrap inner-page upload-page">
      <div className="inner-heading">
        <div>
          <h1>
            {editGame ? '编辑作品' : '发布游戏'}
          </h1>
          <p className="mt-2 max-w-[54ch] text-[13.5px] leading-relaxed text-muted">
            {editGame
              ? '修改资料或添加新版本说明。提交后需要重新审核通过才会公开展示。'
              : '填写作品资料并提供网页运行地址或客户端安装包。'}
          </p>
        </div>
      </div>

      <div className="upload-layout">
        <div>
          {/* 步骤 */}
          <div className="relative mb-7 flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line">
            {steps.map((s, i) => {
              const active = i === step;
              const done = i < step;
              return (
                <button
                  key={s}
                  onClick={() => go(i)}
                  className={`relative flex items-center gap-2 pb-2.5 text-[12.5px] transition-colors ${
                    active ? 'text-bone' : done ? 'text-bone-dim' : 'text-muted-dim'
                  }`}
                  aria-current={active ? 'step' : undefined}
                >
                  {active && (
                    <motion.span
                      layoutId="step-ink"
                      className="tabline-ink"
                      transition={{ type: 'spring', stiffness: 340, damping: 30 }}
                    />
                  )}
                  <span className="relative z-[1] flex items-center gap-2">
                    <span className={`mono ${active ? 'text-brand' : ''}`}>
                      {done ? '✓' : `0${i + 1}`}
                    </span>
                    {s}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 表单容器 */}
          <div className="relative">
            <AnimatePresence mode="wait" custom={dir}>
              <motion.div
                key={step}
                custom={dir}
                initial={{ opacity: 0, x: dir * 24 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: dir * -18 }}
                transition={{ duration: 0.26, ease: [0.22, 0.68, 0, 1] }}
              >
                {step === 0 && (
                  <div className="space-y-6">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="游戏名称" required error={errors.title} htmlFor="title">
                        <input
                          id="title"
                          className="input"
                          value={form.title}
                          maxLength={TITLE_LIMIT}
                          onChange={(e) => set('title', e.target.value)}
                          placeholder="例如：霓虹漂移"
                          aria-invalid={Boolean(errors.title)}
                        />
                      </Field>
                      <Field label="英文名" hint="可留空，展示在标题下方；填了会用在作品链接上（/game/dash-dash/）" htmlFor="titleEn" error={errors.titleEn}>
                        <input
                          id="titleEn"
                          className="input"
                          value={form.titleEn}
                          maxLength={TITLE_LIMIT}
                          onChange={(e) => set('titleEn', e.target.value)}
                          placeholder="Neon Drift"
                          aria-invalid={Boolean(errors.titleEn)}
                        />
                      </Field>
                    </div>

                    <Field
                      label="一句话简介"
                      required
                      error={errors.tagline}
                      hint={`像对朋友介绍那样写。${form.tagline.length}/90`}
                      htmlFor="tagline"
                    >
                      <textarea
                        id="tagline"
                        className="textarea min-h-[80px]"
                        value={form.tagline}
                        maxLength={90}
                        onChange={(e) => set('tagline', e.target.value)}
                        placeholder="雨夜、没有刹车、只有一条街和八秒钟。"
                        aria-invalid={Boolean(errors.tagline)}
                      />
                    </Field>

                    <Field label="分类" required error={errors.cats} hint="最多选 3 个">
                      <div className="flex flex-wrap gap-1.5">
                        {categories.map((c) => (
                          <button
                            key={c.slug}
                            className={`border-b pb-0.5 text-[12.5px] transition-colors ${
                              form.cats.includes(c.name)
                                ? 'border-brand text-brand'
                                : 'border-transparent text-muted hover:text-bone-dim'
                            }`}
                            onClick={() => {
                              if (form.cats.includes(c.name))
                                set('cats', form.cats.filter((x) => x !== c.name));
                              else if (form.cats.length < CATEGORY_LIMIT) set('cats', [...form.cats, c.name]);
                            }}
                          >
                            {c.name}
                          </button>
                        ))}
                      </div>
                    </Field>

                    <Field label="标签" hint="回车添加，最多 8 个。标签决定玩家怎么搜到它。">
                      <div className="flex flex-wrap items-center gap-1.5 rounded-[2px] border border-line bg-ink-950 p-2">
                        {form.tags.map((t) => (
                          <span key={t} className="chip chip-brand">
                            {t}
                            <button
                              onClick={() => set('tags', form.tags.filter((x) => x !== t))}
                              aria-label={`移除标签 ${t}`}
                            >
                              <Trash size={11} />
                            </button>
                          </span>
                        ))}
                        <input
                          value={tagInput}
                          onChange={(e) => setTagInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              addTag();
                            }
                          }}
                          onBlur={addTag}
                          className="h-8 min-w-[120px] flex-1 bg-transparent px-1 text-[13px] outline-none placeholder:text-muted-dim"
                          placeholder="输入标签，回车添加"
                          aria-label="添加标签"
                        />
                      </div>
                    </Field>

                    <Field label="开发者名称" hint="会显示在游戏详情页，团队名或工作室名都行" htmlFor="dev">
                      <input
                        id="dev"
                        className="input"
                        value={form.developer}
                        onChange={(e) => set('developer', e.target.value)}
                      />
                    </Field>
                  </div>
                )}

                {step === 1 && (
                  <div className="space-y-6">
                    <Field
                      label="封面"
                      required
                      error={errors.cover}
                      hint="竖版 3:4，建议 1200×1600。这是玩家第一眼看到的东西。"
                    >
                      <DropZone
                        accept="image/*"
                        label="拖入封面，或点击选择"
                        icon={<CloudArrowUp size={22} weight="duotone" />}
                        value={form.cover}
                        onChange={(f) => set('cover', f)}
                        onClear={() => set('cover', null)}
                        preview
                      />
                    </Field>

                    <Field label="游戏截图" hint={`最多 5 张，16:10 横向。已上传 ${form.shots.length}/5`}>
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                        <AnimatePresence initial={false}>
                          {form.shots.map((s, i) => (
                            <motion.div
                              key={s.name + i}
                              layout
                              initial={{ opacity: 0, scale: 0.94 }}
                              animate={{ opacity: 1, scale: 1 }}
                              exit={{ opacity: 0, scale: 0.94 }}
                              className="group relative overflow-hidden rounded-[2px] border border-line"
                            >
                              <img src={s.url} alt="" className="aspect-[16/10] w-full object-cover" />
                              <button
                                onClick={() => set('shots', form.shots.filter((_, idx) => idx !== i))}
                                className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-[2px] bg-ink-950/85 text-bone opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                                aria-label="移除截图"
                              >
                                <Trash size={11} />
                              </button>
                            </motion.div>
                          ))}
                        </AnimatePresence>
                        {form.shots.length < 5 && (
                          <label className="flex aspect-[16/10] cursor-pointer flex-col items-center justify-center gap-1 rounded-[2px] border border-dashed border-line text-muted-dim transition-colors hover:border-brand hover:text-brand">
                            <Plus size={16} weight="bold" />
                            <span className="text-[11px]">添加</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              className="sr-only"
                              onChange={(e) => {
                                const files = Array.from(e.target.files ?? []);
                                const picked = files.slice(0, 5 - form.shots.length).map((f) => ({
                                  name: f.name,
                                  size: f.size,
                                  url: URL.createObjectURL(f),
                                  file: f,
                                }));
                                set('shots', [...form.shots, ...picked]);
                              }}
                            />
                          </label>
                        )}
                      </div>
                    </Field>
                  </div>
                )}

                {step === 2 && (
                  <div className="space-y-6">
                    <Field label="运行方式" required hint="两种方式可以后期再加，先选主要的那个">
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(
                          [
                            ['web', '网页试玩', '玩家点开就跑，适合 WebGL / HTML5 / Web Export 构建'],
                            ['download', '客户端下载', '提供桌面安装包，玩家下载后运行'],
                          ] as const
                        ).map(([value, label, desc]) => (
                          <button
                            key={value}
                            onClick={() => set('runMode', value)}
                            className={`relative overflow-hidden rounded-none border p-4 text-left transition-all ${
                              form.runMode === value
                                ? 'border-brand/60 bg-brand/8'
                                : 'border-line hover:border-line-bright'
                            }`}
                            aria-pressed={form.runMode === value}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[13.5px] font-semibold">{label}</span>
                              <span
                                className={`grid h-[18px] w-[18px] place-items-center rounded-full border ${
                                  form.runMode === value
                                    ? 'border-brand bg-brand text-brand-ink'
                                    : 'border-line'
                                }`}
                              >
                                {form.runMode === value && <Check size={11} weight="bold" />}
                              </span>
                            </div>
                            <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted">{desc}</p>
                          </button>
                        ))}
                      </div>
                    </Field>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field label="游戏引擎" required error={errors.engine}>
                        <select
                          className="select"
                          value={form.engine}
                          onChange={(e) => set('engine', e.target.value)}
                          aria-invalid={Boolean(errors.engine)}
                        >
                          <option value="">选择引擎</option>
                          {engineOptions.map((e) => (
                            <option key={e} value={e}>
                              {e}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="版本号" required error={errors.version}>
                        <input
                          className="input mono"
                          value={form.version}
                          maxLength={VERSION_LIMIT}
                          onChange={(e) => set('version', e.target.value)}
                          placeholder="1.0.0"
                          aria-invalid={Boolean(errors.version)}
                        />
                      </Field>
                    </div>

                    {form.engine === '其它引擎' && (
                      <Field label="引擎名称" hint="随便填，平台不会限制" error={errors.engine}>
                        <input
                          className="input"
                          value={form.engineOther}
                          maxLength={ENGINE_LIMIT}
                          onChange={(e) => set('engineOther', e.target.value)}
                          placeholder="例如：自研引擎、Love2D、Bevy"
                          aria-invalid={Boolean(errors.engine)}
                        />
                      </Field>
                    )}

                    {guide && (
                      <div className="flex gap-2.5 border-l-2 border-brand/40 pl-3.5 py-1 text-[12.5px] leading-relaxed text-muted">
                        <Info size={14} className="mt-0.5 shrink-0 text-brand" />
                        <span>
                          按你选的引擎，{form.runMode === 'web' ? '网页版' : '桌面版'}需要上传：
                          <span className="text-bone">
                            {(form.runMode === 'web' ? guide.web : guide.download) ?? '对应构建产物'}
                          </span>
                        </span>
                      </div>
                    )}

                    {form.runMode === 'web' ? (
                      <Field label="网页运行地址" required error={errors.launchUrl}
                        hint="填写游戏入口的完整 HTTPS 地址。运行站点需允许嵌入，发布前请确认游戏能在 iframe 中打开。"
                        htmlFor="game-launch-url">
                        <input
                          id="game-launch-url"
                          className="input"
                          type="url"
                          value={form.launchUrl}
                          onChange={(event) => set('launchUrl', event.target.value)}
                          aria-invalid={Boolean(errors.launchUrl)}
                          placeholder="https://games.example.com/my-game/index.html"
                        />
                      </Field>
                    ) : (
                      <>
                        <Field label="支持平台" required error={errors.platforms}>
                          <div className="flex flex-wrap gap-1.5">
                            {desktopPlatforms.map((p) => (
                              <button
                                key={p}
                                className="text-[12.5px]"
                                data-active={form.platforms.includes(p)}
                                onClick={() => set('platforms', [p])}
                                aria-pressed={form.platforms.includes(p)}
                              >
                                {p}
                              </button>
                            ))}
                          </div>
                        </Field>
                        <Field
                          label="安装包"
                          required
                          error={errors.build}
                          hint="Windows 推荐上传游戏文件夹打成的 ZIP（或未打包的主程序 EXE），平台会自动封装成安装程序：可选安装位置、创建带封面图标的桌面快捷方式。现成的安装程序会替换为封面图标；7z / MSI 按原文件分发。"
                        >
                          <DropZone
                            accept=".zip,.7z,.exe,.msi,.dmg,.tar.gz"
                            label="拖入安装包，或点击选择"
                            icon={<FileArchive size={22} weight="duotone" />}
                            value={form.build}
                            onChange={handleBuildPicked}
                            onClear={clearBuild}
                          />
                          {planning && (
                            <p className="field-hint" role="status">正在分析构建包，识别主程序…</p>
                          )}
                          {plan && !planning && form.build?.file && (
                            <div className="mt-3 border-l-2 border-brand/40 pl-3.5 py-1 text-[12.5px] leading-relaxed text-muted">
                              <p className="text-bone-dim">{plan.note}</p>
                              {(plan.mode === 'wrap-zip' || plan.mode === 'wrap-exe') && form.build.size > 49 * 1024 * 1024 && (
                                <p className="mt-1 text-warm">
                                  注意：自动封装会增加约 0.4 MB，而这个包已经接近单文件 50 MB 上限，上传可能被拒。建议压缩一下包体，或改用外部下载地址。
                                </p>
                              )}
                              {plan.mode === 'wrap-zip' && (
                                <div className="mt-2.5">
                                  <label className="field-label" htmlFor="main-exe">
                                    启动程序（桌面快捷方式指向它）
                                  </label>
                                  <input
                                    id="main-exe"
                                    className="input mono"
                                    list="main-exe-options"
                                    value={form.mainExe}
                                    onChange={(e) => set('mainExe', e.target.value)}
                                    aria-invalid={Boolean(errors.mainExe)}
                                    placeholder="例如 Game.exe 或 MyGame/Game.exe"
                                  />
                                  {plan.candidates.length > 0 && (
                                    <datalist id="main-exe-options">
                                      {plan.candidates.map((candidate) => (
                                        <option key={candidate} value={candidate} />
                                      ))}
                                    </datalist>
                                  )}
                                  {errors.mainExe ? (
                                    <p className="field-error">{errors.mainExe}</p>
                                  ) : (
                                    <p className="field-hint">
                                      {plan.candidates.length > 0
                                        ? '已从压缩包里找到这些 EXE，默认选了最像主程序的那个，可改。'
                                        : '压缩包里没识别到 EXE，请手动填写主程序在包内的相对路径（例如 Game/MyGame.exe）。'}
                                    </p>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </Field>

                        <Field
                          label="或粘贴外部下载地址"
                          error={errors.downloadUrl}
                          hint="超过 50 MB 的包可以传到 GitHub Releases、对象存储或自己的 CDN，把直链贴在这里。上面选了文件就用文件，只想用外链时把文件留空。"
                          htmlFor="game-download-url"
                        >
                          <input
                            id="game-download-url"
                            className="input"
                            type="url"
                            inputMode="url"
                            value={form.downloadUrl}
                            onChange={(e) => set('downloadUrl', e.target.value)}
                            aria-invalid={Boolean(errors.downloadUrl)}
                            placeholder="https://github.com/you/repo/releases/download/v1.0.0/Dash.zip"
                          />
                        </Field>

                        {(plan?.mode === 'wrap-zip' || plan?.mode === 'wrap-exe') ? (
                          <p className="text-[12.5px] text-bone-dim">
                            <Check size={12} weight="bold" className="mr-1 inline text-teal" />
                            安装程序会自动选择安装位置并在桌面创建快捷方式，安装程序与快捷方式图标均使用封面。
                          </p>
                        ) : (
                          <label className="flex items-center gap-2 text-[12.5px] text-bone-dim">
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 accent-[var(--color-brand)]"
                              checked={form.desktopShortcut}
                              onChange={(e) => set('desktopShortcut', e.target.checked)}
                            />
                            安装程序会在桌面创建快捷方式
                          </label>
                        )}
                      </>
                    )}

                    <Field label="更新说明" hint="这次改了什么，一行一条" error={errors.changelog}>
                      <textarea
                        className="textarea"
                        value={form.changelog}
                        maxLength={CHANGELOG_LIMIT}
                        onChange={(e) => set('changelog', e.target.value)}
                        placeholder={'新增第 13 条赛道\n修复手柄断连后无法重连'}
                        aria-invalid={Boolean(errors.changelog)}
                      />
                    </Field>
                  </div>
                )}

                {step === 3 && (
                  <div className="space-y-4">
                    <div className="flex items-start gap-4 border-t border-line-soft pt-4">
                      <div className="w-[92px] shrink-0 overflow-hidden">
                        {form.cover ? (
                          <img src={form.cover.url} alt="封面预览" className="aspect-[3/4] w-full object-cover" />
                        ) : (
                          <div className="grid aspect-[3/4] place-items-center bg-ink-700 text-[11px] text-muted-dim">
                            无封面
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[17px] font-semibold">{form.title || '未命名游戏'}</div>
                        <div className="mono mt-1 text-muted-dim">
                          {form.titleEn || '—'} / {effectiveEngine || '未选引擎'}
                        </div>
                        <p className="mt-2 text-[13px] leading-relaxed text-muted">
                          {form.tagline || '还没有写简介'}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {form.cats.map((c) => (
                            <span key={c} className="chip">
                              {c}
                            </span>
                          ))}
                          <span className={`chip ${form.runMode === 'web' ? 'chip-teal' : 'chip-brand'}`}>
                            {form.runMode === 'web' ? '网页试玩' : '客户端下载'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <dl className="grid gap-x-8 gap-y-3 border-t border-line-soft pt-4 sm:grid-cols-2">
                      {[
                        ['开发者', form.developer || '—'],
                        ['版本', form.version || '—'],
                        ['构建产物', form.build
                          ? (plan?.mode === 'wrap-zip' || plan?.mode === 'wrap-exe')
                            ? `${form.build.name}（${formatBytes(form.build.size)}）→ 自动生成安装程序${form.mainExe ? `，启动 ${form.mainExe}` : ''}`
                            : `${form.build.name}（${formatBytes(form.build.size)}）`
                          : form.downloadUrl.trim()
                            ? `外部直链（${fileNameFromUrl(form.downloadUrl.trim())}）`
                            : '未上传'],
                        ['网页运行地址', form.runMode === 'web' ? form.launchUrl || '—' : '不适用'],
                        ['支持平台', form.runMode === 'web' ? 'Web' : form.platforms.join(' / ') || '—'],
                        ['截图', `${form.shots.length} 张`],
                      ].map(([k, v]) => (
                        <div key={k} className="flex items-baseline justify-between gap-4">
                          <dt className="text-[12.5px] text-muted">{k}</dt>
                          <dd className="truncate text-right text-[12.5px] text-bone-dim">{v}</dd>
                        </div>
                      ))}
                    </dl>

                    <div className="border-t border-line-soft pt-4">
                      <div className="text-[13px] font-semibold">发布前检查</div>
                      <ul className="mt-3 space-y-2">
                        {checklist.map((c) => (
                          <li key={c.label} className="flex items-center gap-2.5 text-[13px]">
                            <span
                              className={`grid h-[16px] w-[16px] shrink-0 place-items-center rounded-full border ${
                                c.done ? 'border-teal/50 bg-teal/15 text-teal' : 'border-line text-transparent'
                              }`}
                            >
                              <Check size={9} weight="bold" />
                            </span>
                            <span className={c.done ? 'text-bone-dim' : 'text-muted-dim'}>{c.label}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-3 text-[12px] leading-relaxed text-muted-dim">
                        没有全部打勾也可以发布，缺失的项会在详情页显示为"开发者未填写"。
                      </p>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <button
              className="btn btn-quiet btn-sm"
              onClick={() => {
                const draftForm: DraftForm = {
                  title: form.title,
                  titleEn: form.titleEn,
                  tagline: form.tagline,
                  developer: form.developer,
                  cats: form.cats,
                  tags: form.tags,
                  coverName: form.cover?.name ?? '',
                  shotNames: form.shots.map((x) => x.name),
                  runMode: form.runMode,
                  launchUrl: form.launchUrl,
                  engine: form.engine,
                  engineOther: form.engineOther,
                  version: form.version,
                  changelog: form.changelog,
                  savedAt: new Date().toISOString().slice(0, 16).replace('T', ' '),
                };
                const filled = [form.title, form.tagline, form.cover, effectiveEngine, form.build].filter(Boolean).length;
                store.saveDraft(draftForm, Math.round((filled / 5) * 100));
                toast.push('草稿已保存，可在工作台继续', 'ok');
              }}
            >
              保存草稿
            </button>
            <div className="flex gap-2">
              {step > 0 && (
                <button className="btn btn-ghost btn-sm" onClick={() => go(step - 1)}>
                  上一步
                </button>
              )}
              {step < 3 ? (
                <button className="btn btn-primary btn-sm" onClick={() => go(step + 1)}>
                  下一步
                </button>
              ) : (
                <button
                  className="btn btn-primary btn-sm"
                  disabled={submitting || planning}
                  onClick={() => void publish()}
                >
                  {submitting ? (publishStage || '正在提交…') : HAS_BACKEND ? (editGame ? '提交更新' : '提交审核') : '保存演示作品'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 右栏 */}
        <aside>
          <div className="sticky top-[92px] space-y-3">
            <div className="border-t border-line-soft pt-4">
              <div className="mono mb-3 text-muted-dim">发布后长这样</div>
              <div className="flex items-center gap-3">
                <div className="w-[64px] shrink-0 overflow-hidden rounded-[2px]">
                  {form.cover ? (
                    <img src={form.cover.url} alt="" className="aspect-[3/4] w-full object-cover" />
                  ) : (
                    <div className="grid aspect-[3/4] place-items-center bg-ink-900 text-[9px] text-muted-dim">
                      无封面
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold">
                    {form.title || '游戏名称'}
                  </div>
                  <div className="mono mt-1 truncate text-muted-dim">
                    {effectiveEngine || '引擎'} /{' '}
                    {form.runMode === 'web' ? '网页试玩' : '客户端下载'}
                  </div>
                  <div className="mono mt-0.5 truncate text-muted-dim">
                    {form.cats[0] ?? '未选分类'} · v{form.version}
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t border-line-soft pt-4">
              <div className="flex items-baseline justify-between">
                <span className="text-[13px] font-semibold">完成度</span>
                <span className="mono text-brand">
                  {doneCount}/{checklist.length}
                </span>
              </div>
              <div className="mt-2.5 flex gap-1">
                {checklist.map((c, i) => (
                  <motion.span
                    key={i}
                    className={`h-1.5 flex-1 rounded-full ${c.done ? 'bg-brand' : 'bg-white/10'}`}
                    initial={false}
                    animate={{ opacity: c.done ? 1 : 0.55 }}
                    transition={{ duration: 0.25 }}
                  />
                ))}
              </div>
              <ul className="mt-3 space-y-1.5">
                {checklist.map((c) => (
                  <li
                    key={c.label}
                    className={`flex items-center gap-2 text-[12px] ${
                      c.done ? 'text-bone-dim' : 'text-muted-dim'
                    }`}
                  >
                    <span
                      className={`h-1 w-1 rounded-full ${c.done ? 'bg-teal' : 'bg-line-bright'}`}
                      aria-hidden="true"
                    />
                    {c.label}
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-line-soft pt-4">
              <div className="text-[12.5px] font-semibold">不限制构建格式</div>
              <p className="mt-1.5 text-[12px] leading-relaxed text-muted">
                Unity 传 WebGL 或 exe，Godot 传 .pck，H5 传静态站点 —— 平台统一的是发布信息，不是产物格式。
              </p>
              <div className="mono mt-3 space-y-1 text-muted-dim">
                <div>WebGL · WASM · HTML5</div>
                <div>Win64 · macOS · Linux</div>
              </div>
            </div>

            <p className="px-1 text-[11px] leading-relaxed text-muted-dim">
              {HAS_BACKEND
                ? '封面与截图公开访问；安装包存入私有存储桶，审核通过后生成限时下载链接。'
                : '当前为本地预览模式，作品仅保存在当前浏览器。'}
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function Field({
  label,
  required,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  htmlFor?: string;
}) {
  return (
    <div>
      <label className="field-label" htmlFor={htmlFor}>
        {label}
        {required && <span className="ml-1 text-brand">*</span>}
      </label>
      {children}
      {error ? (
        <p className="field-error">{error}</p>
      ) : (
        hint && <p className="field-hint">{hint}</p>
      )}
    </div>
  );
}

function DropZone({
  label,
  icon,
  accept,
  value,
  onChange,
  onClear,
  preview,
}: {
  label: string;
  icon: React.ReactNode;
  accept: string;
  value: Picked | null;
  onChange: (f: Picked) => void;
  onClear: () => void;
  preview?: boolean;
}) {
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const take = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    onChange({ name: f.name, size: f.size, url: URL.createObjectURL(f), file: f });
  };

  if (value) {
    return (
      <motion.div
        initial={{ opacity: 0, scale: 0.98 }}
        animate={{ opacity: 1, scale: 1 }}
        className="flex items-center gap-3 rounded-none border border-line bg-ink-900/60 p-3"
      >
        {preview && value.url ? (
          <img src={value.url} alt="" className="h-[68px] w-[51px] rounded-[2px] object-cover" />
        ) : (
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[2px] border border-line text-brand">
            {icon}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px]">{value.name}</div>
          <div className="mono text-muted-dim">
            {value.size > 0 ? formatBytes(value.size) : value.url ? '沿用已上传文件' : '草稿仅记住文件名，提交前请重选文件'}
          </div>
        </div>
        <button
          onClick={onClear}
          className="grid h-8 w-8 place-items-center rounded-[2px] text-muted transition-colors hover:bg-ink-700 hover:text-bone"
          aria-label="移除文件"
        >
          <Trash size={14} />
        </button>
      </motion.div>
    );
  }

  return (
    <motion.div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files);
      }}
      onClick={() => inputRef.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click();
      }}
      animate={{ scale: over ? 1.008 : 1 }}
      transition={{ type: 'spring', stiffness: 300, damping: 24 }}
      className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-none border-2 border-dashed px-4 py-9 text-center transition-colors ${
        over ? 'border-brand bg-brand/8' : 'border-line hover:border-line-bright hover:bg-white/2'
      }`}
    >
      <motion.span
        animate={over ? { y: -3 } : { y: 0 }}
        className={over ? 'text-brand' : 'text-muted'}
      >
        {icon}
      </motion.span>
      <span className="text-[13px] text-bone-dim">{label}</span>
      <span className="text-[11.5px] text-muted-dim">支持拖拽或点击选择文件</span>
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="sr-only"
        onChange={(e) => take(e.target.files)}
      />
    </motion.div>
  );
}
