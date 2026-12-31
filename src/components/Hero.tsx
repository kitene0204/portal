import React, { useState } from 'react';
import { Users } from 'lucide-react';
import { CategoryTab } from '../types';
import { VisitorStats } from '../lib/supabase';
import DynamicIcon from './DynamicIcon';
import { Count, Ring, Type } from './Fx';

const TILES = ['#38BDF8', '#A78BFA', '#34D399', '#FBBF24'];

interface HeroProps {
  title: string;
  total: number;
  groups: { cat: CategoryTab; count: number }[];
  activeTab: string;
  onSelect: (id: string) => void;
  visitorStats: VisitorStats | null;
  search: React.ReactNode;
  tools: React.ReactNode;
}

export default function Hero({ title, total, groups, activeTab, onSelect, visitorStats, search, tools }: HeroProps) {
  const [hop, setHop] = useState(0);
  return (
    <section className="fx-iris mb-8 p-6 sm:p-9 lg:p-10 rounded-3xl relative overflow-hidden text-white bg-[#2DB400]">
      {/* 웹앱 칸 모양의 선이 그려짐 */}
      <svg className="fx-lines" viewBox="0 0 400 200" preserveAspectRatio="none" aria-hidden>
        <path d="M0 26H400M0 104H400M66 0V200M200 0V200M334 0V200" vectorEffect="non-scaling-stroke" />
      </svg>

      {/* 찾기 칸과 버튼들. 폰에서는 버튼이 위, 찾기 칸이 아래 */}
      <div className="relative mb-6 sm:mb-8 flex flex-wrap items-center justify-end sm:justify-between gap-3">
        <div className="relative w-full sm:w-auto sm:flex-1 sm:max-w-md order-2 sm:order-1">{search}</div>
        <div className="flex items-center gap-2 order-1 sm:order-2">{tools}</div>
      </div>

      <div className="relative grid grid-cols-[auto_1fr] items-center gap-x-4 sm:gap-x-8">
        {/* 포털 로고: 네 칸이 하나씩 튀어나오고, 누르면 통통 튐 */}
        <button type="button" onClick={() => setHop(hop + 1)} aria-label="로고 튕기기" className="fx-logo grid sm:row-span-3 cursor-pointer">
          {TILES.map((color, i) => (
            <i key={`${i}-${hop}`} className={hop ? 'fx-hop' : 'fx-pop'} style={{ background: color, '--i': i } as React.CSSProperties} />
          ))}
        </button>

        <h1 className="font-display text-[40px] sm:text-6xl lg:text-7xl leading-tight whitespace-nowrap">
            <Type text={title} />
          </h1>
          <p className="max-sm:col-span-2 mt-3 text-base sm:text-xl leading-relaxed">
            웹앱 {total}개를 <mark className="fx-marker">한곳에</mark> 모았어요.
          </p>
          <p className="max-sm:col-span-2 justify-self-start mt-4 inline-flex items-center gap-3 sm:gap-4 px-4 sm:px-5 py-2 rounded-2xl bg-[#1B6E00] text-sm sm:text-base font-bold" title="한국 시간 자정 기준, 한 브라우저를 하루에 한 번만 세요">
            <Users className="w-5 h-5 shrink-0" aria-hidden />
            {([['Today', visitorStats?.today], ['총 방문자', visitorStats?.total]] as const).map(([label, value], i) => (
              <span key={label} className={`inline-flex items-baseline gap-2 whitespace-nowrap ${i ? 'pl-3 sm:pl-4 border-l border-white/40' : ''}`}>
                {label}
                <span className="font-display text-2xl sm:text-3xl leading-none text-[#FFE27A]">{value === undefined ? '…' : <Count to={value} />}</span>
              </span>
            ))}
          </p>
      </div>

      <div className={`relative mt-7 sm:mt-9 grid grid-cols-2 sm:grid-cols-3 gap-3 ${groups.length % 3 === 0 ? "xl:grid-cols-6" : "lg:grid-cols-5"}`}>
        {groups.map(({ cat, count }, i) => {
          const on = activeTab === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelect(cat.id)}
              aria-pressed={on}
              style={{ '--i': i } as React.CSSProperties}
              className={`fx-flip max-sm:last:odd:col-span-2 p-3 sm:p-4 rounded-2xl flex items-center gap-3 text-left cursor-pointer min-w-0 transition-colors ${
                on ? 'bg-white text-[#14300A]' : 'bg-[#1B6E00] text-white hover:bg-[#145500]'
              }`}
            >
              <Ring value={count} max={total}><DynamicIcon name={cat.icon || 'Folder'} className="w-5 h-5" /></Ring>
              <span className="min-w-0">
                <span className="block text-sm sm:text-base font-bold truncate">{cat.name}</span>
                <span className="block font-display text-2xl sm:text-3xl leading-none mt-1"><Count to={count} /><span className="text-sm sm:text-base ml-0.5">개</span></span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
