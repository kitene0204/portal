import { createClient } from '@supabase/supabase-js';
import PRIVATE_LINKS_SQL from '../../supabase/migrations/002_private_links.sql?raw';
import { PortalData, INITIAL_DATA, VibeApp } from '../types';

const supabaseUrl = (import.meta as any).env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = (import.meta as any).env.VITE_SUPABASE_ANON_KEY || '';

export const isSupabaseConfigured = (): boolean => {
  return (
    typeof supabaseUrl === 'string' &&
    supabaseUrl.length > 0 &&
    !supabaseUrl.includes('your-project') &&
    typeof supabaseAnonKey === 'string' &&
    supabaseAnonKey.length > 0 &&
    !supabaseAnonKey.includes('your-anon-key')
  );
};

// Lazy initialization of Supabase client to avoid crashes
let supabaseClientInstance: any = null;

export const getSupabase = () => {
  if (!isSupabaseConfigured()) {
    return null;
  }
  if (!supabaseClientInstance) {
    try {
      supabaseClientInstance = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: false
        }
      });
    } catch (error) {
      console.error('Failed to initialize Supabase client:', error);
      return null;
    }
  }
  return supabaseClientInstance;
};

const STORAGE_KEY = 'vibe_portal_local_data';

/**
 * Safely saves data to localStorage, stripping large base64 thumbnails if quota is exceeded
 */
export const safeSaveToLocalStorage = (full: PortalData): void => {
  // 비공개 링크는 기기에 남기지 않음 (잠근 뒤에도 남아 있으면 안 되므로)
  const data = isSupabaseConfigured() ? withoutPrivate(full) : full;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e: any) {
    console.warn('LocalStorage save failed, trying fallback without heavy thumbnails:', e);
    try {
      // Create a lightweight version stripping data:image base64 strings if storage quota is full
      const lightData: PortalData = {
        config: data.config,
        apps: data.apps.map(app => {
          if (app.thumbnail && app.thumbnail.startsWith('data:')) {
            // Keep URL thumbnails, strip heavy base64 for local storage safety
            return { ...app, thumbnail: '' };
          }
          return app;
        })
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lightData));
    } catch (innerErr) {
      console.error('Critical localStorage quota exceeded:', innerErr);
    }
  }
};

// ===== 비공개 링크 =====
export const PRIVATE_SQL_NEEDED = '비공개 기능을 쓰려면 Supabase에서 비공개 SQL을 한 번 실행해야 해요.';

function withoutPrivate(data: PortalData): PortalData {
  return data.apps.some(a => a.private) ? { ...data, apps: data.apps.filter(a => !a.private) } : data;
}
export { withoutPrivate };

// 비밀번호가 맞을 때만 창고가 내려줌. 못 읽으면 null
export const fetchPrivateApps = async (): Promise<VibeApp[] | null> => {
  const supabase = getSupabase();
  const pw = getStoredAdminPassword();
  if (!supabase || !pw) return null;
  try {
    const { data, error } = await supabase.rpc('portal_private_apps', { pw: pw.trim() });
    return error || !Array.isArray(data) ? null : data;
  } catch {
    return null;
  }
};

// 공개 목록에 비공개 링크를 끼워 넣음 (분류·순번 자리에 맞게)
const addPrivateApps = async (data: PortalData): Promise<PortalData> => {
  const secret = await fetchPrivateApps();
  // 기다리는 사이에 잠갔으면 넣지 않음
  if (!secret?.length || !getStoredAdminPassword()) return data;
  const ids = new Set(secret.map(a => a.id));
  const cats = (data.config.categories || []).map(c => c.id);
  const rank = (a: VibeApp) => (cats.includes(a.category) ? cats.indexOf(a.category) : cats.length);
  const apps = [...secret, ...data.apps.filter(a => !ids.has(a.id))]
    .sort((a, b) => rank(a) - rank(b) || a.order - b.order);
  return { ...data, apps };
};

// 창고는 목록에서 빠진 비공개 링크를 지우지 않으므로, 정말 지운 것은 따로 알려줌
const removedIds = new Set<string>();
export const markAppRemoved = (id: string) => { removedIds.add(id); };

// Fetch helper
export const fetchPortalData = async (): Promise<{ data: PortalData; source: 'supabase' | 'local'; error?: string }> => {
  // First, load from localStorage as fallback
  let localData: PortalData = INITIAL_DATA;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      localData = JSON.parse(saved);
    }
  } catch (e) {
    console.error('Error loading local storage data:', e);
  }

  const supabase = getSupabase();
  if (!supabase) {
    return { data: localData, source: 'local' };
  }

  try {
    const { data, error } = await supabase
      .from('vibe_portal_data')
      .select('config, apps')
      .eq('id', 'global')
      .maybeSingle();

    if (error) {
      console.warn('Supabase fetch error or table not found, using local storage:', error);
      
      const errorCode = error.code || '';
      const errorMsg = error.message || '';

      if (errorCode === '42P01' || errorMsg.includes('does not exist')) {
        return { 
          data: localData, 
          source: 'local', 
          error: "Supabase에 'vibe_portal_data' 테이블이 없습니다. Supabase SQL Editor에서 스크립트를 실행해 주세요."
        };
      }

      if (errorCode === '42501' || errorMsg.includes('row-level security') || errorMsg.includes('permission denied')) {
        return { 
          data: localData, 
          source: 'local', 
          error: "Supabase RLS(보안 정책) 권한이 없습니다. SQL 스크립트를 실행하여 읽기/쓰기를 허용해 주세요."
        };
      }
      
      return { 
        data: localData, 
        source: 'local', 
        error: `Supabase 연동 오류 (${errorCode || 'DB 오류'}): ${errorMsg || '데이터를 불러올 수 없습니다.'}`
      };
    }

    if (data && data.config) {
      const merged: PortalData = {
        config: data.config,
        apps: Array.isArray(data.apps) ? data.apps : []
      };
      
      // Keep localStorage in sync safely
      safeSaveToLocalStorage(merged);
      return { data: await addPrivateApps(merged), source: 'supabase' };
    }

    // If data is null (table exists but is empty), seed it automatically with local/initial data!
    const saveResult = await savePortalData(localData);
    if (saveResult.success) {
      return { data: localData, source: 'supabase' };
    }

    return { data: localData, source: 'supabase' };
  } catch (err: any) {
    console.error('Supabase fetch exception:', err);
    return { data: localData, source: 'local', error: err.message || 'Supabase 연결 오류' };
  }
};

// ===== 관리자 비밀번호 (브라우저에만 보관, 창고에서 확인) =====
const ADMIN_PW_KEY = 'vibe_portal_admin_pw';
const ADMIN_AT_KEY = 'vibe_portal_admin_at';
// 로그인하고 30분이 지나면 저절로 잠김
export const ADMIN_SESSION_MS = 30 * 60 * 1000;

// 로그인이 끝나는 시각(밀리초). 로그인 안 했으면 0
export const getAdminExpiresAt = (): number => {
  try {
    const at = Number(sessionStorage.getItem(ADMIN_AT_KEY) || localStorage.getItem(ADMIN_AT_KEY) || 0);
    return at ? at + ADMIN_SESSION_MS : 0;
  } catch {
    return 0;
  }
};

export const getStoredAdminPassword = (): string => {
  try {
    const pw = sessionStorage.getItem(ADMIN_PW_KEY) || localStorage.getItem(ADMIN_PW_KEY) || '';
    if (!pw) return '';
    // 시간이 지났거나 로그인 시각 기록이 없으면(예전 방식) 잠금
    if (getAdminExpiresAt() <= Date.now()) {
      clearStoredAdminPassword();
      return '';
    }
    return pw;
  } catch {
    return '';
  }
};

export const storeAdminPassword = (pw: string, remember: boolean): void => {
  try {
    const now = String(Date.now());
    sessionStorage.setItem(ADMIN_PW_KEY, pw);
    sessionStorage.setItem(ADMIN_AT_KEY, now);
    if (remember) {
      localStorage.setItem(ADMIN_PW_KEY, pw);
      localStorage.setItem(ADMIN_AT_KEY, now);
    } else {
      localStorage.removeItem(ADMIN_PW_KEY);
      localStorage.removeItem(ADMIN_AT_KEY);
    }
    // 예전 방식(통과 표시만 저장) 흔적 지우기
    localStorage.removeItem('vibe_portal_admin_auth');
    sessionStorage.removeItem('vibe_portal_admin_auth');
  } catch {}
};

const updateStoredAdminPassword = (pw: string): void => {
  try {
    sessionStorage.setItem(ADMIN_PW_KEY, pw);
    if (localStorage.getItem(ADMIN_PW_KEY)) localStorage.setItem(ADMIN_PW_KEY, pw);
  } catch {}
};

export const clearStoredAdminPassword = (): void => {
  try {
    sessionStorage.removeItem(ADMIN_PW_KEY);
    localStorage.removeItem(ADMIN_PW_KEY);
    sessionStorage.removeItem(ADMIN_AT_KEY);
    localStorage.removeItem(ADMIN_AT_KEY);
    localStorage.removeItem('vibe_portal_admin_auth');
    sessionStorage.removeItem('vibe_portal_admin_auth');
  } catch {}
};

// 창고(Supabase)에게 비밀번호가 맞는지 물어봄. 연결이 없으면 null
export const verifyAdminPassword = async (pw: string): Promise<boolean | null> => {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('portal_check_password', { pw: pw.trim() });
  if (error) {
    console.error('Password check error:', error);
    return null;
  }
  return data === true;
};

// ===== 클로드 편집 허용 (관리자가 정한 시간 동안만) =====
export const getHelperOpenUntil = async (): Promise<Date | null> => {
  const supabase = getSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('portal_helper_status');
  if (error || !data) return null;
  return new Date(data);
};

export const setHelperOpen = async (minutes: number): Promise<{ until: Date | null; error?: string }> => {
  const supabase = getSupabase();
  if (!supabase) return { until: null, error: 'Supabase에 연결되어 있지 않습니다.' };
  const pw = getStoredAdminPassword();
  if (!pw) return { until: null, error: '관리자 비밀번호로 다시 로그인해 주세요.' };
  const { data, error } = await supabase.rpc('portal_helper_open', { pw: pw.trim(), minutes });
  if (error) {
    if (error.code === 'PGRST202') return { until: null, error: 'Supabase에 이 기능이 아직 없습니다. 보안 SQL을 다시 실행해 주세요.' };
    return { until: null, error: error.message || '설정하지 못했습니다.' };
  }
  return { until: data ? new Date(data) : null };
};

// Save helper
export const savePortalData = async (data: PortalData): Promise<{ success: boolean; source: 'supabase' | 'local'; error?: string }> => {
  // 비밀번호는 절대 데이터에 넣어 저장하지 않음
  const { adminPassword: typedPassword, ...cleanConfig } = data.config;
  const cleanData: PortalData = { config: cleanConfig, apps: data.apps };

  // Always save to localStorage safely
  safeSaveToLocalStorage(cleanData);

  const supabase = getSupabase();
  if (!supabase) {
    return { success: true, source: 'local' };
  }

  const currentPw = getStoredAdminPassword();
  if (!currentPw) {
    return {
      success: false,
      source: 'supabase',
      error: '관리자 비밀번호를 입력해야 저장할 수 있습니다.'
    };
  }

  // 비공개 기능이 창고에 없는데 보내면 공개 목록에 섞이므로 저장하지 않음
  const removed = [...removedIds].filter(id => !data.apps.some(a => a.id === id));
  const needsPrivate = data.apps.some(a => a.private);
  const privateReady = (needsPrivate || removed.length > 0) && (await fetchPrivateApps()) !== null;
  if (needsPrivate && !privateReady) {
    return { success: false, source: 'supabase', error: PRIVATE_SQL_NEEDED };
  }

  // 설정창에서 비밀번호를 새로 바꾼 경우에만 새 비밀번호를 함께 보냄
  const newPw = typedPassword && typedPassword.trim().length >= 4 && typedPassword.trim() !== currentPw.trim()
    ? typedPassword.trim()
    : null;

  try {
    const { error } = await supabase.rpc('portal_save', {
      pw: currentPw.trim(),
      new_config: cleanConfig,
      new_apps: data.apps,
      new_pw: newPw,
      ...(privateReady && removed.length ? { removed_ids: removed } : {})
    });

    if (error) {
      console.error('Supabase save error:', error);
      const errorCode = error.code || '';
      const errorMsg = error.message || '';

      if (errorCode === '28P01' || errorMsg.includes('비밀번호')) {
        clearStoredAdminPassword();
        return {
          success: false,
          source: 'supabase',
          error: '관리자 비밀번호가 맞지 않아 저장하지 못했습니다. 다시 로그인해 주세요.'
        };
      }

      if (errorCode === 'PGRST202' || errorMsg.includes('portal_save')) {
        return {
          success: false,
          source: 'local',
          error: "Supabase에 저장 기능(portal_save)이 없습니다. SQL Editor에서 보안 스크립트를 실행해 주세요."
        };
      }

      return { 
        success: false, 
        source: 'local', 
        error: `Supabase 저장 실패 (${errorCode}): ${errorMsg}` 
      };
    }

    if (newPw) updateStoredAdminPassword(newPw);
    if (privateReady) removed.forEach(id => removedIds.delete(id));
    return { success: true, source: 'supabase' };
  } catch (err: any) {
    console.error('Supabase save exception:', err);
    return { success: false, source: 'local', error: err.message || 'Supabase 저장 중 오류가 발생했습니다.' };
  }
};

export const subscribeToPortalData = (onUpdate: (data: PortalData) => void) => {
  const supabase = getSupabase();
  if (!supabase) return () => {};
  let latest = 0;

  try {
    const channel = supabase
      .channel('portal_realtime_data')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'vibe_portal_data', filter: 'id=eq.global' },
        (payload: any) => {
          if (payload?.new && payload.new.config && payload.new.apps) {
            const updated: PortalData = {
              config: payload.new.config,
              apps: Array.isArray(payload.new.apps) ? payload.new.apps : []
            };
            safeSaveToLocalStorage(updated);
            const turn = ++latest;
            addPrivateApps(updated).then(full => { if (turn === latest) onUpdate(full); });
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  } catch (err) {
    console.error('Failed to subscribe to realtime changes:', err);
    return () => {};
  }
};

// ===== 오늘 방문자 · 누적 방문자 집계 (SHA-256 단방향 암호화 적용) =====
export interface VisitorStats {
  today: number;
  total: number;
  source: 'supabase' | 'local';
  needsSqlSetup?: boolean;
}

const VISITOR_TOKEN_KEY = 'vibe_portal_visitor_token';
const VISITOR_LOCAL_STATS_KEY = 'vibe_portal_visitor_local_stats';
const VISITOR_LAST_RECORDED_DATE_KEY = 'vibe_portal_visitor_last_date';

// 한국 표준시(Asia/Seoul) 기준 오늘 날짜를 'YYYY-MM-DD' 형태로 반환합니다.
export const getKstDateString = (): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
    return kst.toISOString().slice(0, 10);
  }
};

// 브라우저에만 보관되는 임의의 익명 토큰을 가져오거나 새로 만듭니다. (원문은 절대 서버로 보내지 않음)
export const getOrCreateAnonymousVisitorToken = (): string => {
  try {
    const existing = localStorage.getItem(VISITOR_TOKEN_KEY);
    if (existing && existing.length >= 16) {
      return existing;
    }
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(VISITOR_TOKEN_KEY, generated);
    return generated;
  } catch {
    // 시크릿 모드나 스토리지 차단 환경에서도 세션 동안 일정한 익명 값을 유지합니다.
    return `ephemeral-${navigator.userAgent.length}-${screen?.width || 0}x${screen?.height || 0}`;
  }
};

// 익명 토큰과 오늘 날짜를 결합해 SHA-256 64자리 16진수 암호화 해시로 변환합니다.
export const sha256Hex = async (plainText: string): Promise<string> => {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(plainText);
    const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // http 로컬 네트워크 등 crypto.subtle 미지원 환경을 위한 64자리 16진수 결정적 해시 폴백
  let h1 = 0xdeadbeef ^ plainText.length;
  let h2 = 0x41c6ce57 ^ plainText.length;
  for (let i = 0; i < plainText.length; i++) {
    const ch = plainText.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  const part = (seed: number) =>
    ((seed >>> 0).toString(16).padStart(8, '0') + ((Math.imul(seed, 1664525) + 1013904223) >>> 0).toString(16).padStart(8, '0'));
  return (part(h1) + part(h2) + part(h1 ^ h2) + part(~h1)).slice(0, 64).toLowerCase();
};

// Supabase 미연결 또는 방문자 SQL 실행 전일 때 사용하는 로컬 백업 집계
const getLocalVisitorFallback = (recordVisit: boolean): { today: number; total: number } => {
  const todayKst = getKstDateString();
  try {
    const raw = localStorage.getItem(VISITOR_LOCAL_STATS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    let lastDate: string = parsed?.lastDate || '';
    let todayCount: number = Number(parsed?.today) || 0;
    let totalCount: number = Number(parsed?.total) || 0;

    if (lastDate !== todayKst) {
      // 날짜가 바뀌었으면 오늘 방문자를 새로 시작합니다.
      if (recordVisit) {
        lastDate = todayKst;
        todayCount = 1;
        totalCount += 1;
      } else {
        todayCount = 0;
      }
    } else if (recordVisit && todayCount === 0) {
      todayCount = 1;
      totalCount = Math.max(totalCount, 1);
    }

    localStorage.setItem(
      VISITOR_LOCAL_STATS_KEY,
      JSON.stringify({ lastDate: lastDate || todayKst, today: todayCount, total: totalCount })
    );
    return { today: Math.max(todayCount, 1), total: Math.max(totalCount, 1) };
  } catch {
    return { today: 1, total: 1 };
  }
};

// 포털에 접속했을 때 하루 1회 방문을 기록하고 최신 오늘/누적 방문자 수를 가져옵니다.
export const recordAndFetchVisitorStats = async (): Promise<VisitorStats> => {
  const supabase = getSupabase();
  if (!supabase) {
    const fallback = getLocalVisitorFallback(true);
    return { ...fallback, source: 'local' };
  }

  const todayKst = getKstDateString();
  const rawToken = getOrCreateAnonymousVisitorToken();
  const visitorHash = await sha256Hex(`portal-visit-v1:${todayKst}:${rawToken}`);

  try {
    const { data, error } = await supabase.rpc('portal_record_visit', {
      p_visitor_hash: visitorHash,
    });

    if (error) {
      const code = error.code || '';
      const msg = error.message || '';
      const isMissingFunction =
        code === 'PGRST202' ||
        code === '42883' ||
        msg.includes('portal_record_visit') ||
        msg.includes('Could not find the function');

      const fallback = getLocalVisitorFallback(true);
      return {
        ...fallback,
        source: 'local',
        needsSqlSetup: isMissingFunction,
      };
    }

    try {
      localStorage.setItem(VISITOR_LAST_RECORDED_DATE_KEY, todayKst);
    } catch {}

    return {
      today: Number(data?.today_count ?? 0),
      total: Number(data?.total_count ?? 0),
      source: 'supabase',
      needsSqlSetup: false,
    };
  } catch (err) {
    console.warn('Visitor counter RPC fallback to local:', err);
    const fallback = getLocalVisitorFallback(true);
    return { ...fallback, source: 'local' };
  }
};

// 수동 동기화나 탭 복귀 시 방문자 수를 중복 증가시키지 않고 현재 수치만 새로 읽어옵니다.
export const fetchVisitorStatsOnly = async (): Promise<VisitorStats> => {
  const todayKst = getKstDateString();
  try {
    const lastRecorded = localStorage.getItem(VISITOR_LAST_RECORDED_DATE_KEY);
    // 자정이 지나 날짜가 바뀌었다면 오늘 첫 방문도 함께 기록합니다.
    if (lastRecorded !== todayKst) {
      return recordAndFetchVisitorStats();
    }
  } catch {}

  const supabase = getSupabase();
  if (!supabase) {
    const fallback = getLocalVisitorFallback(false);
    return { ...fallback, source: 'local' };
  }

  try {
    const { data, error } = await supabase.rpc('portal_get_visitor_stats');
    if (error) {
      // 조회 전용 함수가 아직 없으면 기록/조회 겸용 함수로 재시도합니다 (해시 중복 방지가 되어 있어 안전)
      return recordAndFetchVisitorStats();
    }
    return {
      today: Number(data?.today_count ?? 0),
      total: Number(data?.total_count ?? 0),
      source: 'supabase',
      needsSqlSetup: false,
    };
  } catch {
    const fallback = getLocalVisitorFallback(false);
    return { ...fallback, source: 'local' };
  }
};

export const VISITOR_COUNTER_SQL_SCRIPT = `
-- =======================================================
-- 001_create_visitor_counter.sql
-- 창민 포털 '오늘 방문자 · 누적 방문자' 보안 집계 쿼리
-- Supabase SQL Editor에 붙여넣고 Run(실행)을 눌러 주세요.
-- =======================================================

create table if not exists public.vibe_portal_daily_visits (
  visit_date date primary key,
  visit_count bigint not null default 0 check (visit_count >= 0),
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);
alter table public.vibe_portal_daily_visits enable row level security;
revoke all on public.vibe_portal_daily_visits from anon, authenticated;

create table if not exists public.vibe_portal_visit_dedup (
  visit_date date not null,
  visitor_hash text not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  primary key (visit_date, visitor_hash)
);
alter table public.vibe_portal_visit_dedup enable row level security;
revoke all on public.vibe_portal_visit_dedup from anon, authenticated;

create or replace function public.portal_record_visit(p_visitor_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Seoul')::date;
  v_clean_hash text := lower(trim(coalesce(p_visitor_hash, '')));
  v_inserted integer := 0;
  v_today_count bigint := 0;
  v_total_count bigint := 0;
begin
  delete from public.vibe_portal_visit_dedup
  where visit_date < v_today;

  if v_clean_hash ~ '^[0-9a-f]{64}$' then
    insert into public.vibe_portal_visit_dedup (visit_date, visitor_hash)
    values (v_today, v_clean_hash)
    on conflict (visit_date, visitor_hash) do nothing;

    get diagnostics v_inserted = row_count;

    if v_inserted > 0 then
      insert into public.vibe_portal_daily_visits (visit_date, visit_count, updated_at)
      values (v_today, 1, now())
      on conflict (visit_date) do update
        set visit_count = public.vibe_portal_daily_visits.visit_count + 1,
            updated_at = now();
    end if;
  end if;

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

revoke all on function public.portal_record_visit(text) from public;
revoke all on function public.portal_get_visitor_stats() from public;
grant execute on function public.portal_record_visit(text) to anon, authenticated;
grant execute on function public.portal_get_visitor_stats() to anon, authenticated;
`;

export const SQL_CREATION_SCRIPT = `
-- =======================================================
-- 창민 포털 Supabase 설정 (보안판)
-- Supabase SQL Editor에 통째로 붙여넣고 Run을 눌러 주세요.
-- 여러 번 실행해도 안전합니다.
--  · 누구나: 읽기만 가능
--  · 저장·수정: 관리자 비밀번호가 맞을 때만 (창고가 직접 확인)
--  · 비밀번호: 알아볼 수 없게 바꿔서 아무도 읽을 수 없는 곳에 보관
-- =======================================================

create extension if not exists pgcrypto with schema extensions;

-- 1. 포털 데이터 표
create table if not exists public.vibe_portal_data (
  id text primary key,
  config jsonb not null,
  apps jsonb not null,
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);
alter table public.vibe_portal_data enable row level security;

-- 2. 비밀번호 보관 표 (정책이 없으므로 밖에서는 아무도 못 읽음)
create table if not exists public.vibe_portal_secret (
  id text primary key,
  pw_hash text not null
);
alter table public.vibe_portal_secret enable row level security;
revoke all on public.vibe_portal_secret from anon, authenticated;

-- 지금 쓰는 비밀번호를 그대로 옮겨 담기 (없으면 처음 비밀번호는 1234)
insert into public.vibe_portal_secret (id, pw_hash)
select 'global', extensions.crypt(
  coalesce(nullif(trim((select config->>'adminPassword' from public.vibe_portal_data where id = 'global')), ''), '1234'),
  extensions.gen_salt('bf'))
on conflict (id) do nothing;

-- 3. 비밀번호 확인 기능
create or replace function public.portal_check_password(pw text)
returns boolean
language sql
security definer
set search_path = public, extensions
stable
as $$
  select exists (
    select 1 from public.vibe_portal_secret
    where id = 'global' and pw_hash = extensions.crypt(trim(coalesce(pw, '')), pw_hash)
  );
$$;

-- 4. 저장 기능 (비밀번호가 맞을 때만 저장, 원하면 새 비밀번호로 바꿈)
create or replace function public.portal_save(pw text, new_config jsonb, new_apps jsonb, new_pw text default null)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if not public.portal_check_password(pw) then
    raise exception '관리자 비밀번호가 맞지 않습니다' using errcode = '28P01';
  end if;

  insert into public.vibe_portal_data (id, config, apps, updated_at)
  values ('global', new_config - 'adminPassword', new_apps, now())
  on conflict (id) do update
    set config = excluded.config, apps = excluded.apps, updated_at = excluded.updated_at;

  if new_pw is not null and length(trim(new_pw)) >= 4 then
    update public.vibe_portal_secret
      set pw_hash = extensions.crypt(trim(new_pw), extensions.gen_salt('bf'))
      where id = 'global';
  end if;

  return true;
end;
$$;

revoke all on function public.portal_check_password(text) from public;
revoke all on function public.portal_save(text, jsonb, jsonb, text) from public;
grant execute on function public.portal_check_password(text) to anon, authenticated;
grant execute on function public.portal_save(text, jsonb, jsonb, text) to anon, authenticated;

-- 5. 포털 표의 예전 규칙(누구나 쓰기)을 모두 지우고 "누구나 읽기만" 규칙 하나만 둠
do $$
declare r record;
begin
  for r in select policyname from pg_policies
           where schemaname = 'public' and tablename = 'vibe_portal_data' loop
    execute format('drop policy %I on public.vibe_portal_data', r.policyname);
  end loop;
end $$;
create policy "portal public read" on public.vibe_portal_data for select using (true);
revoke insert, update, delete, truncate on public.vibe_portal_data from anon, authenticated;

-- 6. 읽을 수 있는 데이터에서 비밀번호 지우기
update public.vibe_portal_data set config = config - 'adminPassword' where id = 'global';

-- 7. 여러 기기 실시간 동기화
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'vibe_portal_data'
  ) then
    alter publication supabase_realtime add table public.vibe_portal_data;
  end if;
end $$;

-- 8. 썸네일 그림 보관함 (새 그림 올리기만 가능, 덮어쓰기·지우기는 불가)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('portal-thumbs', 'portal-thumbs', true, 5242880, array['image/webp','image/jpeg','image/png'])
on conflict (id) do nothing;

drop policy if exists "portal thumbs upload" on storage.objects;
create policy "portal thumbs upload" on storage.objects
for insert to anon, authenticated
with check (bucket_id = 'portal-thumbs');

-- 9. 클로드 편집 허용 (관리자가 설정창에서 정한 시간 동안만, 클로드 전용 열쇠로 저장 가능)
alter table public.vibe_portal_secret add column if not exists helper_key_hash text;
alter table public.vibe_portal_secret add column if not exists helper_open_until timestamptz;

create or replace function public.portal_helper_status()
returns timestamptz
language sql
security definer
set search_path = public
stable
as $$
  select case when helper_open_until > now() then helper_open_until else null end
  from public.vibe_portal_secret where id = 'global';
$$;

create or replace function public.portal_helper_open(pw text, minutes integer)
returns timestamptz
language plpgsql
security definer
set search_path = public, extensions
as $$
declare result timestamptz;
begin
  if not public.portal_check_password(pw) then
    raise exception '관리자 비밀번호가 맞지 않습니다' using errcode = '28P01';
  end if;
  update public.vibe_portal_secret
    set helper_open_until = case when minutes > 0
      then now() + make_interval(mins => least(minutes, 1440)) else null end
    where id = 'global'
    returning helper_open_until into result;
  return result;
end;
$$;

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
  update public.vibe_portal_data
    set config = new_config - 'adminPassword', apps = new_apps, updated_at = now()
    where id = 'global';
  return true;
end;
$$;

revoke all on function public.portal_helper_status() from public;
revoke all on function public.portal_helper_open(text, integer) from public;
revoke all on function public.portal_helper_save(text, jsonb, jsonb) from public;
grant execute on function public.portal_helper_status() to anon, authenticated;
grant execute on function public.portal_helper_open(text, integer) to anon, authenticated;
grant execute on function public.portal_helper_save(text, jsonb, jsonb) to anon, authenticated;

-- 확인: 아래 결과가 true 한 줄이면 성공
select not exists (
  select 1 from public.vibe_portal_data where id = 'global' and config ? 'adminPassword'
) as "비밀번호가_데이터에서_사라짐";
${VISITOR_COUNTER_SQL_SCRIPT}
${PRIVATE_LINKS_SQL}
`;
