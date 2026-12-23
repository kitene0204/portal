import React, { useState } from 'react';
import { X, ExternalLink, Copy, Check } from 'lucide-react';

// 앱 메모(비밀번호 등)는 이 기기의 브라우저에만 저장한다. 서버·GitHub에는 올라가지 않는다.
const KEY = 'vibe_portal_memo:';

const hostOf = (link: string) => {
  try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return ''; }
};

// 메모 팝업을 쓰는 사이트
const MEMO_HOSTS = ['moonsunezip.com'];

export const shouldOpenMemo = (link: string, isAdmin: boolean) => {
  const host = hostOf(link);
  return MEMO_HOSTS.includes(host) && (isAdmin || !!localStorage.getItem(KEY + host));
};

export default function MemoModal({ link, onClose }: { link: string; onClose: () => void }) {
  const host = hostOf(link);
  const [memo, setMemo] = useState(() => localStorage.getItem(KEY + host) || '');
  const [editing, setEditing] = useState(!memo);
  const [draft, setDraft] = useState(memo);
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(-1);

  const save = () => {
    const value = draft.trim();
    if (value) localStorage.setItem(KEY + host, value);
    else localStorage.removeItem(KEY + host);
    setMemo(value);
    setEditing(!value);
  };

  // "이름 : 비밀번호" 줄은 마지막 ':' 기준으로 나눠 비밀번호만 복사한다
  const rows = memo.split('\n').map((line, i) => {
    const at = line.lastIndexOf(':');
    return { i, name: at < 0 ? line : line.slice(0, at).trim(), value: at < 0 ? '' : line.slice(at + 1).trim() };
  }).filter((r) => (r.name || r.value) && r.name.replace(/\s/g, '').toLowerCase().includes(query.replace(/\s/g, '').toLowerCase()));

  const copy = async (i: number, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(i);
    setTimeout(() => setCopied(-1), 1200);
  };

  const field = 'w-full rounded-xl bg-neutral-800 border border-neutral-700 px-3 py-2 text-sm text-white placeholder-neutral-500 outline-none focus:border-sky-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="w-full max-w-md max-h-[85vh] flex flex-col rounded-2xl border border-neutral-700 bg-neutral-900 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 pb-2">
          <h2 className="text-base font-bold">📝 메모</h2>
          <button type="button" onClick={onClose} aria-label="닫기" className="p-1.5 rounded-lg text-neutral-400 hover:text-white cursor-pointer"><X className="w-5 h-5" /></button>
        </div>

        <div className="px-4 pb-3">
          <a href={link} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-sky-600 hover:bg-sky-500 py-3 text-sm font-bold">
            사이트 열기 <ExternalLink className="w-4 h-4" />
          </a>
        </div>

        {editing ? (
          <div className="px-4 pb-4 flex flex-col gap-2 overflow-y-auto">
            <p className="text-xs text-neutral-400">한 줄에 하나씩 "이름 : 비밀번호" 로 붙여넣으세요. 이 기기에만 저장됩니다.</p>
            <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={12} className={field} />
            <button type="button" onClick={save} className="rounded-xl bg-emerald-600 hover:bg-emerald-500 py-2.5 text-sm font-bold cursor-pointer">저장</button>
          </div>
        ) : (
          <>
            <div className="px-4 pb-2">
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="앱 이름 검색" className={field} />
            </div>
            <ul className="px-4 overflow-y-auto min-h-0">
              {rows.map((r) => (
                <li key={r.i}>
                  <button type="button" onClick={() => copy(r.i, r.value || r.name)} className="w-full flex items-center justify-between gap-3 py-2 text-left border-b border-neutral-800 cursor-pointer">
                    <span className="min-w-0">
                      <span className="block text-xs text-neutral-400">{r.name}</span>
                      {r.value && <span className="block text-sm font-semibold">{r.value}</span>}
                    </span>
                    {copied === r.i ? <Check className="w-4 h-4 shrink-0 text-emerald-400" /> : <Copy className="w-4 h-4 shrink-0 text-neutral-500" />}
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => { setDraft(memo); setEditing(true); }} className="m-3 text-xs text-neutral-400 hover:text-white cursor-pointer">메모 고치기</button>
          </>
        )}
      </div>
    </div>
  );
}
