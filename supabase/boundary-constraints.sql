-- ============================================================
-- 边界条件约束：把「前端已经挡住、数据库没挡」的口子补上
--
-- 背景：前端表单有长度/格式限制，但 anon key 是公开的，任何人都能绕过界面
-- 直接调 REST/RPC 写库。没有 CHECK 约束时，一条 10 万字的标题就能进库，
-- 之后首页排版、预渲染 og:title、分享卡片全部会出问题。
--
-- 这里只加「前端本来就要求」的约束，不放宽也不收紧业务规则。
-- 2026-12-10 执行前已核对现有 3 条作品 + 1 条资料，全部在范围内。
-- 可重复执行。
-- ============================================================

begin;

-- ---------- games ----------
alter table public.games drop constraint if exists games_title_len;
alter table public.games add constraint games_title_len
  check (char_length(btrim(title)) between 1 and 60);

alter table public.games drop constraint if exists games_title_cn_len;
alter table public.games add constraint games_title_cn_len
  check (char_length(btrim(title_cn)) between 1 and 60);

alter table public.games drop constraint if exists games_tagline_len;
alter table public.games add constraint games_tagline_len
  check (char_length(tagline) <= 90);

alter table public.games drop constraint if exists games_version_len;
alter table public.games add constraint games_version_len
  check (char_length(btrim(version)) between 1 and 24);

alter table public.games drop constraint if exists games_engine_len;
alter table public.games add constraint games_engine_len
  check (char_length(engine) <= 30);

-- slug 会进 URL 和预渲染目录名，只允许小写字母/数字/连字符
alter table public.games drop constraint if exists games_slug_format;
alter table public.games add constraint games_slug_format
  check (slug ~ '^[a-z0-9][a-z0-9-]{1,63}$');

-- 数组字段必须是数组，且数量有上限（分类 3 / 标签 8 / 截图 8）
alter table public.games drop constraint if exists games_categories_shape;
alter table public.games add constraint games_categories_shape
  check (jsonb_typeof(categories) = 'array' and jsonb_array_length(categories) between 0 and 3);

alter table public.games drop constraint if exists games_tags_shape;
alter table public.games add constraint games_tags_shape
  check (jsonb_typeof(tags) = 'array' and jsonb_array_length(tags) between 0 and 8);

alter table public.games drop constraint if exists games_shots_shape;
alter table public.games add constraint games_shots_shape
  check (jsonb_typeof(shots) = 'array' and jsonb_array_length(shots) between 0 and 8);

alter table public.games drop constraint if exists games_description_shape;
alter table public.games add constraint games_description_shape
  check (jsonb_typeof(description) = 'array');

-- 网页试玩地址只能是 https（沙箱 iframe 里加载 http 会被浏览器拦）
alter table public.games drop constraint if exists games_launch_https;
alter table public.games add constraint games_launch_https
  check (
    web_build is null
    or jsonb_typeof(web_build) <> 'object'
    or web_build ->> 'launchUrl' is null
    or web_build ->> 'launchUrl' ~ '^https://'
  );

-- 外部下载直链只能是 http/https（挡 javascript: / data: 这类）
alter table public.games drop constraint if exists games_download_url_scheme;
alter table public.games add constraint games_download_url_scheme
  check (
    download is null
    or jsonb_typeof(download) <> 'object'
    or coalesce(download ->> 'file', '') = ''
    or download ->> 'file' ~ '^https?://'
  );

-- ---------- profiles ----------
-- 昵称会被复制进 comments.author_name，没有上限时能撑爆留言列表
alter table public.profiles drop constraint if exists profiles_name_len;
alter table public.profiles add constraint profiles_name_len
  check (char_length(btrim(name)) between 1 and 40);

alter table public.profiles drop constraint if exists profiles_bio_len;
alter table public.profiles add constraint profiles_bio_len
  check (char_length(bio) <= 500);

alter table public.profiles drop constraint if exists profiles_site_len;
alter table public.profiles add constraint profiles_site_len
  check (char_length(site) <= 200);

-- ---------- comments ----------
-- 写入只能走 post_game_comment / reply_to_game_comment（已校验 1–1000），
-- 这里再加一道，防止将来有人直接开写权限时绕过函数。
alter table public.comments drop constraint if exists comments_body_len;
alter table public.comments add constraint comments_body_len
  check (char_length(btrim(body)) between 1 and 1000);

alter table public.comments drop constraint if exists comments_reply_len;
alter table public.comments add constraint comments_reply_len
  check (reply is null or char_length(btrim(reply)) between 1 and 1000);

-- ---------- drafts ----------
alter table public.drafts drop constraint if exists drafts_title_len;
alter table public.drafts add constraint drafts_title_len
  check (char_length(title) <= 100);

commit;
