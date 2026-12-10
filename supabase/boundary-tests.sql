-- 边界条件回归测试：以 authenticated 身份逐条尝试越界写入，全部回滚。
-- 结果收集到临时表最后统一返回（NOTICE 不会回传给客户端）。
-- 期望每行 result = '拦截'；出现「未拦截」即为漏洞。
begin;

create table public._boundary_results (case_no int, name text, result text, detail text);
grant insert, select on public._boundary_results to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"5c69f1cf-b545-424c-b72d-9b39fed2a496","role":"authenticated"}';

do $$
declare
  uid uuid := '5c69f1cf-b545-424c-b72d-9b39fed2a496'::uuid;
  affected int;
  state text;
begin
  -- 1. 超长标题（200 字）
  begin
    insert into public.games (slug, title, title_cn, owner) values ('t-long-title', 'x', repeat('长', 200), uid);
    insert into public._boundary_results values (1, '超长标题 200 字', '未拦截', null);
  exception when others then
    insert into public._boundary_results values (1, '超长标题 200 字', '拦截', sqlerrm);
  end;

  -- 2. 非法 slug（路径穿越）
  begin
    insert into public.games (slug, title, title_cn, owner) values ('../evil', 'x', 'x', uid);
    insert into public._boundary_results values (2, '非法 slug ../evil', '未拦截', null);
  exception when others then
    insert into public._boundary_results values (2, '非法 slug ../evil', '拦截', sqlerrm);
  end;

  -- 3. download.file 填 javascript:
  begin
    insert into public.games (slug, title, title_cn, owner, download)
    values ('t-js-url', 'x', 'x', uid,
      '{"file":"javascript:alert(1)","platform":"Windows","bytes":0,"fileName":"a.exe","requirements":[]}'::jsonb);
    insert into public._boundary_results values (3, 'javascript: 下载直链', '未拦截', null);
  exception when others then
    insert into public._boundary_results values (3, 'javascript: 下载直链', '拦截', sqlerrm);
  end;

  -- 4. web_build.launchUrl 用 http
  begin
    insert into public.games (slug, title, title_cn, owner, web_build)
    values ('t-http-launch', 'x', 'x', uid, '{"launchUrl":"http://example.com/game"}'::jsonb);
    insert into public._boundary_results values (4, 'http 运行地址', '未拦截', null);
  exception when others then
    insert into public._boundary_results values (4, 'http 运行地址', '拦截', sqlerrm);
  end;

  -- 5. 分类塞 5 个
  begin
    insert into public.games (slug, title, title_cn, owner, categories)
    values ('t-many-cats', 'x', 'x', uid, '["a","b","c","d","e"]'::jsonb);
    insert into public._boundary_results values (5, '5 个分类', '未拦截', null);
  exception when others then
    insert into public._boundary_results values (5, '5 个分类', '拦截', sqlerrm);
  end;

  -- 6. 改别人的作品
  begin
    update public.games set title = 'hacked' where slug = 'dimension-leap';
    get diagnostics affected = row_count;
    if affected = 0 then
      insert into public._boundary_results values (6, '改他人作品', '拦截', 'RLS 过滤，0 行受影响');
    else
      insert into public._boundary_results values (6, '改他人作品', '未拦截', '影响了 ' || affected || ' 行');
    end if;
  exception when others then
    insert into public._boundary_results values (6, '改他人作品', '拦截', sqlerrm);
  end;

  -- 7. 越权把自己作品直接改成 approved
  begin
    insert into public.games (slug, title, title_cn, owner, review_state, featured, plays)
    values ('t-self-approve', 'x', 'x', uid, 'approved', true, 999)
    returning review_state into state;
    if state = 'pending' then
      insert into public._boundary_results values (7, '自审通过 + 改 featured/plays', '拦截', '触发器强制 pending');
    else
      insert into public._boundary_results values (7, '自审通过 + 改 featured/plays', '未拦截', '状态=' || state);
    end if;
  exception when others then
    insert into public._boundary_results values (7, '自审通过 + 改 featured/plays', '拦截', sqlerrm);
  end;

  -- 8. 超长留言（1001 字）
  begin
    perform public.post_game_comment('dash-dash', repeat('字', 1001));
    insert into public._boundary_results values (8, '超长留言 1001 字', '未拦截', null);
  exception when others then
    insert into public._boundary_results values (8, '超长留言 1001 字', '拦截', sqlerrm);
  end;

  -- 9. 空白留言
  begin
    perform public.post_game_comment('dash-dash', '    ');
    insert into public._boundary_results values (9, '空白留言', '未拦截', null);
  exception when others then
    insert into public._boundary_results values (9, '空白留言', '拦截', sqlerrm);
  end;

  -- 10. 给不存在的作品留言
  begin
    perform public.post_game_comment('no-such-game', 'hi');
    insert into public._boundary_results values (10, '不存在的作品留言', '未拦截', null);
  exception when others then
    insert into public._boundary_results values (10, '不存在的作品留言', '拦截', sqlerrm);
  end;

  -- 11. 非审核员调审核接口
  begin
    perform public.set_game_review('dash-dash', 'hidden', 'x');
    insert into public._boundary_results values (11, '非审核员审核', '未拦截', null);
  exception when others then
    insert into public._boundary_results values (11, '非审核员审核', '拦截', sqlerrm);
  end;

  -- 12. 超长昵称
  begin
    insert into public.profiles (id, handle, name) values (uid, 'x', repeat('名', 60))
    on conflict (id) do update set name = excluded.name;
    insert into public._boundary_results values (12, '超长昵称 60 字', '未拦截', null);
  exception when others then
    insert into public._boundary_results values (12, '超长昵称 60 字', '拦截', sqlerrm);
  end;
  -- 13. 正常发布（必须放行，否则说明约束加过头了）
  begin
    insert into public.games (
      slug, title, title_cn, tagline, description, studio, engine, engine_version,
      categories, tags, run_mode, platforms, version, cover, shots, download, changelog, owner
    ) values (
      't-normal', 'Normal', '正常作品', '一句话简介',
      '["一句话简介"]'::jsonb, '{"name":"JC","handle":"jc"}'::jsonb, 'Unity', '1.0.0',
      '["动作"]'::jsonb, '["像素"]'::jsonb, 'download', '["Windows"]'::jsonb, '1.0.0',
      'https://example.com/cover.webp', '["https://example.com/1.webp"]'::jsonb,
      '{"file":"https://example.com/a.exe","platform":"Windows","bytes":0,"fileName":"a.exe","requirements":[]}'::jsonb,
      '[]'::jsonb, uid
    );
    insert into public._boundary_results values (13, '正常发布（应放行）', '放行', null);
  exception when others then
    insert into public._boundary_results values (13, '正常发布（应放行）', '误拦', sqlerrm);
  end;
end $$;

reset role;
select case_no, name, result, left(coalesce(detail, ''), 60) as detail
from public._boundary_results order by case_no;

rollback;
