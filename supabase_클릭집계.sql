-- 카드 막대용 클릭 집계 (Supabase > SQL Editor에서 한 번만 Run)
-- (이 파일을 다시 실행했다면 supabase/migrations/002_private_links.sql도 다시 실행해 주세요)
-- 같은 브라우저가 같은 앱을 하루에 여러 번 눌러도 1번으로 셉니다. 날짜는 한국 시간 기준.

create table if not exists public.vibe_portal_clicks (
  link text not null,
  visitor text not null,
  day date not null default ((now() at time zone 'Asia/Seoul')::date),
  primary key (link, visitor, day)
);

-- 표를 직접 읽거나 쓰지 못하게 막고, 아래 함수 두 개로만 다룹니다.
alter table public.vibe_portal_clicks enable row level security;

create or replace function public.portal_click(p_link text, p_visitor text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.vibe_portal_clicks (link, visitor)
  select p_link, p_visitor
  where length(p_link) between 1 and 1000 and length(p_visitor) = 64
  on conflict do nothing;
$$;

create or replace function public.portal_click_counts()
returns table (link text, clicks bigint)
language sql
stable
security definer
set search_path = public
as $$
  select c.link, count(*) as clicks
  from public.vibe_portal_clicks c
  where c.day > (now() at time zone 'Asia/Seoul')::date - 30
  group by c.link;
$$;

revoke all on function public.portal_click(text, text) from public;
revoke all on function public.portal_click_counts() from public;
grant execute on function public.portal_click(text, text) to anon, authenticated;
grant execute on function public.portal_click_counts() to anon, authenticated;
