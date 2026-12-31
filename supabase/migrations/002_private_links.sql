-- =======================================================
-- 002_private_links.sql : 링크별 공개 · 비공개
-- Supabase > SQL Editor에 통째로 붙여넣고 Run (여러 번 실행해도 안전)
--  · 비공개 링크는 밖에서 읽을 수 없는 표에 따로 보관
--  · 관리자 비밀번호가 맞을 때만 내려줌
--  · 저장할 때 목록에서 빠진 비공개 링크는 지우지 않음 (지우기는 따로 알려준 것만)
-- =======================================================

create table if not exists public.vibe_portal_private (
  id text primary key,
  apps jsonb not null default '[]'::jsonb
);
alter table public.vibe_portal_private enable row level security;
revoke all on public.vibe_portal_private from anon, authenticated;
insert into public.vibe_portal_private (id) values ('global') on conflict (id) do nothing;

-- 받은 목록을 공개/비공개로 나눠 담는 내부 기능 (밖에서는 부를 수 없음)
create or replace function public.portal_store_split(new_config jsonb, new_apps jsonb, removed_ids text[])
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  old_private jsonb;
  incoming jsonb;
  pub jsonb;
  priv jsonb;
begin
  select apps into old_private from public.vibe_portal_private where id = 'global' for update;
  old_private := coalesce(old_private, '[]'::jsonb);

  -- 이미 비공개인 링크는 private 값을 분명히 false로 보낸 때만 공개로 바꿈
  select coalesce(jsonb_agg(
    case when not (e ? 'private')
          and exists (select 1 from jsonb_array_elements(old_private) o where o->>'id' = e->>'id')
      then e || '{"private": true}'::jsonb else e end order by n), '[]'::jsonb)
    into incoming
    from jsonb_array_elements(coalesce(new_apps, '[]'::jsonb)) with ordinality t(e, n);

  select coalesce(jsonb_agg(e order by n) filter (where e->'private' is distinct from 'true'::jsonb), '[]'::jsonb),
         coalesce(jsonb_agg(e order by n) filter (where e->'private' = 'true'::jsonb), '[]'::jsonb)
    into pub, priv
    from jsonb_array_elements(incoming) with ordinality t(e, n);

  select priv || coalesce(jsonb_agg(o), '[]'::jsonb)
    into priv
    from jsonb_array_elements(old_private) o
   where not exists (select 1 from jsonb_array_elements(incoming) i where i->>'id' = o->>'id')
     and not (o->>'id' = any (coalesce(removed_ids, '{}'::text[])));

  insert into public.vibe_portal_private (id, apps) values ('global', priv)
  on conflict (id) do update set apps = excluded.apps;

  insert into public.vibe_portal_data (id, config, apps, updated_at)
  values ('global', new_config - 'adminPassword', pub, now())
  on conflict (id) do update
    set config = excluded.config, apps = excluded.apps, updated_at = excluded.updated_at;
end;
$$;
revoke all on function public.portal_store_split(jsonb, jsonb, text[]) from public, anon, authenticated;

-- 비공개 링크 읽기 (비밀번호가 맞을 때만)
create or replace function public.portal_private_apps(pw text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
stable
as $$
begin
  if not public.portal_check_password(pw) then
    raise exception '관리자 비밀번호가 맞지 않습니다' using errcode = '28P01';
  end if;
  return coalesce((select apps from public.vibe_portal_private where id = 'global'), '[]'::jsonb);
end;
$$;
revoke all on function public.portal_private_apps(text) from public;
grant execute on function public.portal_private_apps(text) to anon, authenticated;

-- 저장 기능을 나눠 담는 방식으로 교체
drop function if exists public.portal_save(text, jsonb, jsonb, text);
create or replace function public.portal_save(pw text, new_config jsonb, new_apps jsonb, new_pw text default null, removed_ids text[] default '{}')
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public.portal_check_password(pw) then
    raise exception '관리자 비밀번호가 맞지 않습니다' using errcode = '28P01';
  end if;
  perform public.portal_store_split(new_config, new_apps, removed_ids);
  if new_pw is not null and length(trim(new_pw)) >= 4 then
    update public.vibe_portal_secret
      set pw_hash = extensions.crypt(trim(new_pw), extensions.gen_salt('bf'))
      where id = 'global';
  end if;
  return true;
end;
$$;
revoke all on function public.portal_save(text, jsonb, jsonb, text, text[]) from public;
grant execute on function public.portal_save(text, jsonb, jsonb, text, text[]) to anon, authenticated;

-- 클로드 편집 저장도 같은 방식 (클로드는 비공개 링크를 볼 수도, 지울 수도 없음)
create or replace function public.portal_helper_save(helper_key text, new_config jsonb, new_apps jsonb)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not exists (
    select 1 from public.vibe_portal_secret
    where id = 'global'
      and helper_open_until > now()
      and helper_key_hash is not null
      and helper_key_hash = extensions.crypt(coalesce(helper_key, ''), helper_key_hash)
  ) then
    raise exception '클로드 편집이 닫혀 있거나 열쇠가 맞지 않습니다' using errcode = '28P01';
  end if;
  perform public.portal_store_split(new_config, new_apps, '{}'::text[]);
  return true;
end;
$$;
revoke all on function public.portal_helper_save(text, jsonb, jsonb) from public;
grant execute on function public.portal_helper_save(text, jsonb, jsonb) to anon, authenticated;

-- 클릭 수 목록에서도 비공개 링크 주소는 빼고 내려줌
do $do$
begin
  if to_regclass('public.vibe_portal_clicks') is not null then
    execute $fn$
      create or replace function public.portal_click_counts()
      returns table (link text, clicks bigint)
      language sql stable security definer set search_path = public
      as $body$
        select c.link, count(*) as clicks
        from public.vibe_portal_clicks c
        where c.day > (now() at time zone 'Asia/Seoul')::date - 30
          and not exists (
            select 1 from public.vibe_portal_private p, jsonb_array_elements(p.apps) a
            where a->>'link' = c.link)
        group by c.link;
      $body$;
    $fn$;
  end if;
end $do$;

notify pgrst, 'reload schema';
select '비공개 기능 준비 완료' as "결과";
