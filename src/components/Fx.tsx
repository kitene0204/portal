import React, { useEffect, useState } from 'react';

// 한울림 대시보드에서 쓰던 움직임을 포털에 맞게 옮긴 것.
// 기기에서 '움직임 줄이기'를 켜 두면 모두 멈춘 채로 보인다.
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// 숫자가 0에서부터 차르륵 올라감
export function Count({ to }: { to: number }) {
  const [n, setN] = useState(() => (still() ? to : 0));
  const from = React.useRef(0);
  useEffect(() => {
    if (still() || document.hidden) { setN(to); from.current = to; return; }
    const start = from.current;
    const t0 = performance.now();
    let id = 0;
    const step = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 900));
      const v = Math.round(start + (to - start) * (1 - (1 - k) ** 4));
      from.current = v;
      setN(v);
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [to]);
  return <><span aria-hidden>{n.toLocaleString('ko-KR')}</span><span className="sr-only">{to.toLocaleString('ko-KR')}</span></>;
}

// 제목을 한 글자씩 씀 (처음 한 번만)
let typed = false;
export function Type({ text }: { text: string }) {
  const [n, setN] = useState(() => (typed || still() || document.hidden ? text.length : 0));
  useEffect(() => {
    if (n >= text.length) { typed = true; return; }
    const t = window.setTimeout(() => setN(n + 1), n ? 110 : 550);
    return () => window.clearTimeout(t);
  }, [n, text]);
  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {text.slice(0, n)}{n < text.length && <i className="fx-caret" />}
        <span className="invisible">{text.slice(n)}</span>
      </span>
    </>
  );
}

// 전체 가운데 이만큼: 둥근 막대가 차오름
export function Ring({ value, max, children }: { value: number; max: number; children: React.ReactNode }) {
  const [on, setOn] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setOn(true), 500); return () => window.clearTimeout(t); }, []);
  const k = max ? Math.min(1, value / max) : 0;
  return (
    <span className="fx-ring">
      <svg viewBox="0 0 48 48" aria-hidden>
        <circle cx="24" cy="24" r="20" />
        <circle className="fill" cx="24" cy="24" r="20" pathLength={100} style={{ strokeDashoffset: on ? 100 - k * 100 : 100, opacity: k ? 1 : 0 }} />
      </svg>
      <span className="fx-ring-in">{children}</span>
    </span>
  );
}

// 처음 불러오는 동안 보이는 빈 화면 모양
export function PortalSkeleton({ dark }: { dark: boolean }) {
  return (
    <div className={`fx-skel min-h-screen ${dark ? 'is-dark bg-[#0B132B]' : 'bg-[#FBF8F3]'}`} role="status">
      <span className="sr-only">포털을 불러오는 중이에요</span>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="h-16 flex items-center justify-between"><i className="w-36 h-9" /><i className="w-28 h-9" /></div>
        <i className="h-80 mt-8 rounded-3xl" />
        <i className="h-14 mt-8 rounded-2xl" />
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6 mt-8">
          {[0, 1, 2].map((i) => <i key={i} className="h-96 rounded-2xl" />)}
        </div>
      </div>
    </div>
  );
}
