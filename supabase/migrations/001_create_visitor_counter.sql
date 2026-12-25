-- =======================================================
-- 001_create_visitor_counter.sql
-- 창민 포털 '오늘 방문자 · 누적 방문자' 보안 집계 쿼리
--
-- [사용 방법]
-- Supabase 대시보드 -> SQL Editor -> + New query 클릭 후
-- 이 파일의 전체 내용을 붙여넣고 Run(실행)을 눌러 주세요.
-- 여러 번 다시 실행해도 기존 데이터가 지워지지 않고 안전합니다.
--
-- [보안 설계 원칙]
-- 1. 개인정보(IP 주소, 기기 원문 등)는 절대 저장하지 않습니다.
-- 2. 브라우저에서 SHA-256으로 단방향 암호화한 64자리 해시값만 받아
--    하루 1회 중복 방문 여부를 판별하고, 지나간 날짜의 해시는 자동 삭제합니다.
-- 3. 외부에서 방문자 수를 임의로 조작(INSERT/UPDATE/DELETE)할 수 없도록
--    테이블 직접 접근을 모두 막고 보안 함수(RPC)로만 1씩 집계합니다.
-- =======================================================

-- 1. 날짜별 방문자 수 보관 테이블 (한국 시간 KST 기준 날짜별 합계)
create table if not exists public.vibe_portal_daily_visits (
  visit_date date primary key,
  visit_count bigint not null default 0 check (visit_count >= 0),
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

-- 행 수준 보안(RLS)을 켜고 외부의 직접 읽기·쓰기를 모두 차단합니다.
alter table public.vibe_portal_daily_visits enable row level security;
revoke all on public.vibe_portal_daily_visits from anon, authenticated;

-- 2. 하루 1회 중복 집계 방지용 암호화 해시 테이블
create table if not exists public.vibe_portal_visit_dedup (
  visit_date date not null,
  visitor_hash text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  primary key (visit_date, visitor_hash)
);

-- 해시 목록 역시 외부에서는 아무도 조회하거나 수정할 수 없도록 잠급니다.
alter table public.vibe_portal_visit_dedup enable row level security;
revoke all on public.vibe_portal_visit_dedup from anon, authenticated;

-- 3. 방문 기록 및 오늘/누적 방문자 수 반환 함수
create or replace function public.portal_record_visit(p_visitor_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  -- 한국 표준시(Asia/Seoul) 기준으로 '오늘 날짜'를 계산합니다.
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_clean_hash text := lower(trim(coalesce(p_visitor_hash, '')));
  v_inserted integer := 0;
  v_today_count bigint := 0;
  v_total_count bigint := 0;
begin
  -- 어제 이전에 저장된 중복 확인용 해시는 자동으로 지워 저장 공간과 보안을 지킵니다.
  delete from public.vibe_portal_visit_dedup
  where visit_date < v_today;

  -- 정확히 64자리 SHA-256 16진수 암호화 해시 형식일 때만 중복 검사를 거쳐 1 증가시킵니다.
  if v_clean_hash ~ '^[0-9a-f]{64}$' then
    insert into public.vibe_portal_visit_dedup (visit_date, visitor_hash)
    values (v_today, v_clean_hash)
    on conflict (visit_date, visitor_hash) do nothing;

    get diagnostics v_inserted = row_count;

    -- 오늘 처음 방문한 해시라면 오늘 날짜의 방문자 수를 1 올립니다.
    if v_inserted > 0 then
      insert into public.vibe_portal_daily_visits (visit_date, visit_count, updated_at)
      values (v_today, 1, now())
      on conflict (visit_date) do update
        set visit_count = public.vibe_portal_daily_visits.visit_count + 1,
            updated_at = now();
    end if;
  end if;

  -- 오늘 방문자 수 조회 (오늘 첫 방문자가 아직 없으면 0)
  select coalesce(visit_count, 0)
    into v_today_count
    from public.vibe_portal_daily_visits
   where visit_date = v_today;
  v_today_count := coalesce(v_today_count, 0);

  -- 전체 누적 방문자 수 조회 (모든 날짜의 방문자 수 합계)
  select coalesce(sum(visit_count), 0)
    into v_total_count
    from public.vibe_portal_daily_visits;

  return jsonb_build_object(
    'today_count', v_today_count,
    'total_count', v_total_count
  );
end;
$$;

-- 4. 방문 수를 올리지 않고 현재 오늘/누적 방문자 수만 조회하는 함수 (새로고침/동기화 버튼용)
create or replace function public.portal_get_visitor_stats()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_today_count bigint := 0;
  v_total_count bigint := 0;
begin
  select coalesce(visit_count, 0)
    into v_today_count
    from public.vibe_portal_daily_visits
   where visit_date = v_today;
  v_today_count := coalesce(v_today_count, 0);

  select coalesce(sum(visit_count), 0)
    into v_total_count
    from public.vibe_portal_daily_visits;

  return jsonb_build_object(
    'today_count', v_today_count,
    'total_count', v_total_count
  );
end;
$$;

-- 5. 함수 실행 권한 부여 (누구나 정해진 보안 함수를 통해서만 방문 집계 및 조회 가능)
revoke all on function public.portal_record_visit(text) from public;
revoke all on function public.portal_get_visitor_stats() from public;
grant execute on function public.portal_record_visit(text) to anon, authenticated;
grant execute on function public.portal_get_visitor_stats() to anon, authenticated;
