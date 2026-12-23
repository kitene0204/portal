import React, { useEffect, useState } from 'react';
import { Bot } from 'lucide-react';
import { getHelperOpenUntil, setHelperOpen } from '../lib/supabase';

// 관리자가 정한 시간 동안만 클로드(AI 도우미)가 포털 앱 목록을 고칠 수 있게 열어 두는 칸
export default function ClaudeAccessBox() {
  const [until, setUntil] = useState<Date | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    getHelperOpenUntil().then(setUntil);
    const t = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  const isOpen = !!until && until.getTime() > now;

  // 지금 고른 칸: 닫혀 있으면 '지금 닫기', 열려 있으면 마지막으로 누른 칸(없으면 남은 시간으로 짐작)
  const CHOICE_KEY = 'vibe_portal_helper_choice';
  const selected: 60 | 1440 | 0 = (() => {
    if (!isOpen || !until) return 0;
    try {
      const saved = JSON.parse(localStorage.getItem(CHOICE_KEY) || 'null');
      if (saved && saved.until === until.toISOString() && (saved.minutes === 60 || saved.minutes === 1440)) {
        return saved.minutes;
      }
    } catch { /* 무시 */ }
    return until.getTime() - now > 61 * 60 * 1000 ? 1440 : 60;
  })();

  const btnClass = (minutes: 60 | 1440 | 0) =>
    `flex-1 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors disabled:cursor-default ${
      selected === minutes
        ? 'border-violet-400 bg-violet-500 text-white shadow-md shadow-violet-900/40'
        : 'border-neutral-700 bg-neutral-900 hover:bg-neutral-800 text-neutral-300 disabled:opacity-40'
    }`;

  const change = async (minutes: number) => {
    setBusy(true);
    setMessage(null);
    const result = await setHelperOpen(minutes);
    setBusy(false);
    if (result.error) {
      setMessage(result.error);
      return;
    }
    setUntil(result.until);
    try {
      if (result.until) localStorage.setItem(CHOICE_KEY, JSON.stringify({ minutes, until: result.until.toISOString() }));
      else localStorage.removeItem(CHOICE_KEY);
    } catch { /* 무시 */ }
    setNow(Date.now());
  };

  const fmt = (d: Date) =>
    d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });

  const leftText = (ms: number) => {
    const total = Math.max(1, Math.ceil(ms / 60000));
    const h = Math.floor(total / 60);
    const m = total % 60;
    return [h && `${h}시간`, m && `${m}분`].filter(Boolean).join(' ');
  };

  return (
    <div className="p-4 rounded-xl border border-violet-500/20 bg-violet-950/10 space-y-3">
      <div className="flex items-center gap-2">
        <div className="p-1.5 rounded-lg bg-violet-500/20 text-violet-300">
          <Bot className="w-4 h-4" />
        </div>
        <div className="flex-1">
          <h3 className="text-xs font-bold text-neutral-200">클로드 편집 허용</h3>
          <p className="text-[11px] text-neutral-400">
            열어 둔 시간 동안만 클로드가 앱 추가·수정을 대신할 수 있어요.
          </p>
        </div>
        <span
          className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
            isOpen ? 'bg-violet-500 text-white' : 'bg-neutral-800 text-neutral-400'
          }`}
        >
          {isOpen ? '열림' : '닫힘'}
        </span>
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => change(60)}
          className={btnClass(60)}
        >
          1시간 열기
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => change(1440)}
          className={btnClass(1440)}
        >
          하루 열기
        </button>
        <button
          type="button"
          disabled={busy || !isOpen}
          onClick={() => change(0)}
          className={btnClass(0)}
        >
          지금 닫기
        </button>
      </div>

      {isOpen && until && (
        <p className="text-[11px] text-amber-300 text-center">
          ⏰ {fmt(until)}에 닫혀요 ({leftText(until.getTime() - now)} 남음)
        </p>
      )}

      {message &&<p className="text-[11px] text-red-400">{message}</p>}
    </div>
  );
}
