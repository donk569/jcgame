-- =============================================================
-- 公开桶 games 的写入策略（封面 / 截图 / 密钥图）
--
-- 背景：`games` 是 public 桶，但 public 只影响「读」——
-- 匿名访问公开 URL 不需要策略，写入仍然要走 storage.objects 的 RLS。
-- 之前只给私有桶 `game-builds` 建了策略，`games` 桶一条 INSERT 策略都没有，
-- 所以登录用户上传封面时 storage 直接回 403，整条发布链路在第一步就断了。
--
-- 路径约定（与 src/api/backend.ts uploadFile 一致）：`<uid>/<timestamp>-<filename>`
-- 因此校验 (storage.foldername(name))[1] = auth.uid()
--
-- 可重复执行。
-- =============================================================

drop policy if exists "game images uploads" on storage.objects;
create policy "game images uploads" on storage.objects for insert to authenticated
with check (
  bucket_id = 'games'
  and (storage.foldername(name))[1] = auth.uid()::text
);

-- 覆盖上传（upsert）与删除自己的旧图需要 UPDATE / DELETE
drop policy if exists "game images owner update" on storage.objects;
create policy "game images owner update" on storage.objects for update to authenticated
using (
  bucket_id = 'games'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'games'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "game images owner delete" on storage.objects;
create policy "game images owner delete" on storage.objects for delete to authenticated
using (
  bucket_id = 'games'
  and (storage.foldername(name))[1] = auth.uid()::text
);
