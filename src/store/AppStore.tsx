/**
 * 全局状态容器：身份 / 收藏 / 点赞 / 关注 / 资料 / 草稿 / 发布 / 评论。
 *
 * 现在是 localStorage 持久化（刷新不丢，跨设备不丢不了）。
 * 接真后端时：把 load/persist 换成 API 调用，组件代码不用动。
 * 不引入额外依赖——一个 Context + 几个数组够这个阶段用。
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { Game, Draft, DraftForm, Comment, Profile } from '@/api/types';
import * as backend from '@/api/backend';
import * as auth from '@/api/auth';

const KEY = 'jcgame:state:v2';

const SEED_COMMENTS: Comment[] = [
  { id: 'seed-1', name: '林深见鹿', time: '2 小时前', target: '半光 / 第 7 关', text: '灯灭之后靠记忆走的那段太狠了，但走过去真的很爽。希望加个「只看影子」的辅助模式。', unread: true },
  { id: 'seed-2', name: 'kk_1993', time: '昨天', target: '半光 / 整体', text: '26 关打完了，最后一关的存档点位置有点劝退，其他都好。', unread: true },
  { id: 'seed-3', name: 'NINE', time: '11-14', target: '半光 / 音效', text: '雨声那层做得太好了，戴耳机玩完全是另一种体验。', unread: false },
];

interface PersistedState {
  saved: string[]; // game slug
  liked: string[]; // game slug
  following: string[]; // creator handle
  profile: Profile | null;
  drafts: Draft[];
  published: Game[];
  comments: Comment[];
  user: { handle: string; name: string } | null;
}

const EMPTY: PersistedState = {
  saved: [],
  liked: [],
  following: [],
  profile: null,
  drafts: [],
  published: [],
  comments: [],
  user: null,
};

/** 有真后端时，用户身份只认 Supabase session，绝不相信 localStorage 里的 user。 */
const TRUST_LOCAL_USER = !auth.HAS_BACKEND;

/** 会话确认的最长等待时间：超时按「未登录」处理，避免断网时首屏永久卡住 */
const SESSION_TIMEOUT = 4000;

function load(): PersistedState {
  try {
    // 兼容 v1（只有三个数组）
    const v1 = localStorage.getItem('jcgame:state:v1');
    const raw = localStorage.getItem(KEY) ?? v1;
    if (!raw) return EMPTY;
    const p = JSON.parse(raw) as Partial<PersistedState>;
    const arr = (v: unknown): string[] => (Array.isArray(v) ? (v as string[]) : []);
    return {
      saved: arr(p.saved),
      liked: arr(p.liked),
      following: arr(p.following),
      profile: p.profile ?? null,
      drafts: Array.isArray(p.drafts) ? (p.drafts as Draft[]) : [],
      published: Array.isArray(p.published) ? (p.published as Game[]) : [],
      comments: Array.isArray(p.comments) && p.comments.length > 0
        ? (p.comments as Comment[])
        : SEED_COMMENTS,
      // 后端模式：不恢复本地 user，避免 session 已失效却显示"已登录"的假象
      user: TRUST_LOCAL_USER ? (p.user ?? null) : null,
    };
  } catch {
    return EMPTY;
  }
}

function persist(next: PersistedState) {
  try {
    // 后端模式：user 不落盘（身份以 Supabase session 为准），其余数据照存
    const toSave: PersistedState = TRUST_LOCAL_USER ? next : { ...next, user: null };
    localStorage.setItem(KEY, JSON.stringify(toSave));
  } catch {
    // 隐私模式 / 配额满：静默降级为内存态
  }
}

interface StoreValue extends PersistedState {
  toggleSaved: (slug: string) => boolean;
  toggleLiked: (slug: string) => boolean;
  toggleFollowing: (handle: string) => boolean;
  isSaved: (slug: string) => boolean;
  isLiked: (slug: string) => boolean;
  isFollowing: (handle: string) => boolean;
  saveDraft: (form: DraftForm, progress: number) => void;
  removeDraft: (id: string) => void;
  addPublished: (game: Game) => void;
  saveProfile: (profile: Profile) => Promise<void>;
  addComment: (comment: Comment) => void;
  replyComment: (id: string, reply: string) => Promise<void>;
  refreshComments: () => Promise<void>;
  login: (handle: string, name: string) => void;
  logout: () => void;
  signIn: (email: string, password: string) => Promise<{ handle: string; name: string }>;
  signUp: (email: string, password: string, captchaToken: string, handle?: string, name?: string) => Promise<{ needsConfirmation: boolean; email: string }>;
  verifyEmail: (email: string, code: string) => Promise<void>;
  resendCode: (email: string) => Promise<void>;
  signInGithub: (from: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** 后端会话（Supabase Auth 用户），本地演示登录时为 null */
  backendUserId: string | null;
  /** 会话是否已确认（后端模式下首屏为 false，getSession 返回后为 true） */
  authReady: boolean;
  /** 从后端拉取该用户的收藏/点赞/关注/草稿 */
  syncFromBackend: () => Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

export function AppStoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PersistedState>(load);
  const [backendUserId, setBackendUserId] = useState<string | null>(null);
  const [commentInbox, setCommentInbox] = useState<{ owner: string; comments: Comment[] } | null>(null);
  const inboxRequest = useRef(0);
  // 会话是否已确认：后端模式下首屏要等 getSession 返回，避免刷新瞬间把已登录用户误踢去登录页
  const [authReady, setAuthReady] = useState(!auth.HAS_BACKEND);

  // Supabase 会话：登录后把 user_id 记下来，写操作同步落库
  useEffect(() => {
    let alive = true;
    // getSession 在断网时可能一直不 settle（刷新 token 会挂住），
    // 不设上限的话 RequireAuth 会永远停在「正在确认登录状态…」。
    const timeout = window.setTimeout(() => {
      if (alive) setAuthReady(true);
    }, SESSION_TIMEOUT);
    void auth.getSession().then((u) => {
      if (!alive) return;
      if (u) {
        setBackendUserId(u.id);
        // OAuth 回调后必须同步 user，否则 RequireAuth 不认登录态
        setState((prev) => ({ ...prev, user: { handle: u.handle, name: u.name } }));
        void hydrate(u.id);
      }
    }).catch(() => undefined).finally(() => {
      if (!alive) return;
      window.clearTimeout(timeout);
      setAuthReady(true);
    });
    const off = auth.onAuthChange((u) => {
      if (!alive) return;
      setAuthReady(true);
      setBackendUserId(u?.id ?? null);
      // 登录/退出都同步 user 状态；回调页 exchange 成功后会走这里
      setState((prev) => ({
        ...prev,
        user: u ? { handle: u.handle, name: u.name } : null,
      }));
      if (u) void hydrate(u.id);
    });
    return () => {
      alive = false;
      off();
    };
  }, []);

  // 从后端拉该用户的数据，覆盖本地同名状态
  const hydrate = useCallback(async (userId: string) => {
    try {
      const [ug, following, drafts, remoteProfile] = await Promise.all([
        backend.fetchUserGames(userId),
        backend.fetchFollowing(userId),
        backend.fetchDrafts(),
        backend.fetchProfile(userId),
      ]);
      setState((prev) => {
        const nextName = remoteProfile?.name?.trim();
        const next: PersistedState = {
          ...prev,
          saved: ug.saved,
          liked: ug.liked,
          following,
          drafts: drafts.length ? drafts : prev.drafts,
          profile: remoteProfile ?? prev.profile,
          user: prev.user && nextName ? { ...prev.user, name: nextName } : prev.user,
        };
        persist(next);
        return next;
      });
    } catch {
      /* 后端不可用时保留本地状态 */
    }
  }, []);

  useEffect(() => {
    persist(state);
  }, [state]);

  // 所有写操作统一走 commit：setState + 同步落盘，避免 effect 时序问题
  const commit = useCallback(
    (fn: (prev: PersistedState) => PersistedState) =>
      setState((prev) => {
        const next = fn(prev);
        persist(next);
        return next;
      }),
    [],
  );

  /** 有后端会话时，把写操作同步到 Supabase（失败不影响本地） */
  const sync = useCallback(
    (fn: () => Promise<void>) => {
      if (!backendUserId) return;
      void fn().catch(() => {});
    },
    [backendUserId],
  );

  const makeToggle = useCallback(
    (field: 'saved' | 'liked' | 'following') =>
      (key: string): boolean => {
        const next = !state[field].includes(key);
        commit((prev) => ({
          ...prev,
          [field]: next ? [...prev[field], key] : prev[field].filter((x) => x !== key),
        }));
        if (backendUserId) {
          sync(() =>
            field === 'following'
              ? backend.setFollowing(backendUserId, key, next)
              : backend.setUserGame(backendUserId, key, field, next),
          );
        }
        return next;
      },
    [state, commit, backendUserId, sync],
  );

  const refreshComments = useCallback(async () => {
    const request = ++inboxRequest.current;
    if (!backendUserId) return;
    const comments = await backend.fetchCreatorComments(backendUserId);
    if (request === inboxRequest.current) setCommentInbox({ owner: backendUserId, comments });
  }, [backendUserId]);

  const value = useMemo<StoreValue>(
    () => ({
      ...state,
      comments: auth.HAS_BACKEND
        ? (commentInbox?.owner === backendUserId ? commentInbox.comments : [])
        : state.comments,
      refreshComments,
      backendUserId,
      authReady,
      syncFromBackend: () => (backendUserId ? hydrate(backendUserId) : Promise.resolve()),
      toggleSaved: makeToggle('saved'),
      toggleLiked: makeToggle('liked'),
      toggleFollowing: makeToggle('following'),
      isSaved: (slug) => state.saved.includes(slug),
      isLiked: (slug) => state.liked.includes(slug),
      isFollowing: (handle) => state.following.includes(handle),
      saveDraft: (form, progress) => {
        commit((prev) => {
          // 同名草稿覆盖，不重复堆
          const rest = prev.drafts.filter((d) => d.form.title !== form.title || !form.title);
          return {
            ...prev,
            drafts: [
              { id: `d-${Date.now()}`, form, progress },
              ...rest,
            ].slice(0, 12),
          };
        });
        if (backendUserId) sync(() => backend.insertDraft(form, progress));
      },
      removeDraft: (id) => {
        commit((prev) => ({ ...prev, drafts: prev.drafts.filter((d) => d.id !== id) }));
        if (backendUserId) sync(() => backend.deleteDraft(id));
      },
      addPublished: (game) => {
        commit((prev) => ({
          ...prev,
          published: [game, ...prev.published.filter((g) => g.slug !== game.slug)],
        }));
        if (backendUserId) sync(() => backend.insertGame(game, backendUserId));
      },
      saveProfile: async (profile) => {
        const cleaned: Profile = {
          name: profile.name.trim(),
          bio: profile.bio.trim(),
          site: profile.site.trim(),
        };
        if (!cleaned.name) throw new Error('显示名称不能为空');
        if (backendUserId) {
          const handle = state.user?.handle ?? 'player';
          await backend.saveProfile(backendUserId, handle, cleaned);
        }
        commit((prev) => ({
          ...prev,
          profile: cleaned,
          user: prev.user ? { ...prev.user, name: cleaned.name } : prev.user,
        }));
      },
      addComment: (comment) =>
        commit((prev) => ({ ...prev, comments: [comment, ...prev.comments] })),
      replyComment: async (id, reply) => {
        const text = reply.trim();
        if (!text || text.length > 1000) throw new Error('请输入 1–1000 字的回复。');
        const markReplied = (comments: Comment[]) => comments.map((comment) =>
          comment.id === id ? { ...comment, reply: text, unread: false } : comment,
        );
        if (auth.HAS_BACKEND) {
          if (!backendUserId) throw new Error('登录后才能回复留言。');
          await backend.replyComment(id, text);
          setCommentInbox((prev) => prev?.owner === backendUserId
            ? { ...prev, comments: markReplied(prev.comments) }
            : prev);
          return;
        }
        commit((prev) => ({
          ...prev,
          comments: markReplied(prev.comments),
        }));
      },
      login: (handle, name) => commit((prev) => ({ ...prev, user: { handle, name } })),
      // 真后端登录（邮箱密码 / GitHub OAuth）
      signIn: async (email: string, password: string) => {
        const u = await auth.signInWithEmail(email, password);
        commit((prev) => ({ ...prev, user: { handle: u.handle, name: u.name } }));
        await hydrate(u.id);
        return u;
      },
      signUp: async (email: string, password: string, captchaToken: string, handle?: string, name?: string) => {
        // 滑块凭证随注册请求交给服务端：auth.users 的 BEFORE INSERT Trigger
        // 会在创建用户的同一事务里原子消费并校验，前端/API 直调都无法绕过。
        // 前端不预先消费，避免与 Trigger 双重消费导致凭证失效。
        const result = await auth.signUpWithEmail(email, password, captchaToken, handle, name);
        if (!result.needsConfirmation) {
          commit((prev) => ({ ...prev, user: { handle: result.user.handle, name: result.user.name } }));
        }
        return { needsConfirmation: result.needsConfirmation, email };
      },
      verifyEmail: async (email: string, code: string) => {
        const u = await auth.verifyEmailCode(email, code);
        commit((prev) => ({ ...prev, user: { handle: u.handle, name: u.name } }));
        await hydrate(u.id);
      },
      resendCode: async (email: string) => {
        await auth.resendConfirmation(email);
      },
      signInGithub: async (from: string) => {
        await auth.signInWithGithub(from);
      },
      signOut: async () => {
        await auth.signOut();
        commit((prev) => ({ ...prev, user: null }));
      },
      logout: () => commit((prev) => ({ ...prev, user: null })),
    }),
    [state, makeToggle, commit, backendUserId, authReady, hydrate, commentInbox, refreshComments],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useAppStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useAppStore 必须在 AppStoreProvider 内使用');
  return ctx;
}
