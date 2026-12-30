import { useCallback, useEffect, useState } from 'react';
import { getSupabase, getOrCreateAnonymousVisitorToken, sha256Hex } from './supabase';

// 최근 30일 링크별 클릭 수. null = 아직 못 읽음(SQL 미실행·로컬 모드) → 막대를 숨깁니다.
export type ClickCounts = Record<string, number> | null;

export function useClickCounts() {
  const [counts, setCounts] = useState<ClickCounts>(null);

  const load = useCallback(async () => {
    const supabase = getSupabase();
    if (!supabase) return;
    const { data, error } = await supabase.rpc('portal_click_counts');
    if (error || !Array.isArray(data)) return;
    setCounts(Object.fromEntries(data.map((r: { link: string; clicks: number }) => [r.link, Number(r.clicks)])));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const recordClick = useCallback(
    async (link: string) => {
      const supabase = getSupabase();
      if (!supabase || !link) return;
      try {
        const visitor = await sha256Hex(getOrCreateAnonymousVisitorToken());
        const { error } = await supabase.rpc('portal_click', { p_link: link, p_visitor: visitor });
        if (!error) await load();
      } catch {
        // 집계 실패는 앱 열기에 영향을 주지 않습니다.
      }
    },
    [load],
  );

  return { counts, recordClick };
}
