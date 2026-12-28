import React, { useState } from 'react';

interface OrderBadgeProps {
  order: number;
  className: string;
  suffix?: string;
  onStart: (begin: () => void) => void; // 관리자 확인 뒤 begin 호출
  onSubmit: (position: number) => void;
}

// 카드의 순번(#9)을 눌러 바로 고치는 칸. Enter/바깥 클릭 = 저장, Esc = 취소
export default function OrderBadge({ order, className, suffix = '', onStart, onSubmit }: OrderBadgeProps) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const cancelled = React.useRef(false);

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (!editing) {
    return (
      <button
        type="button"
        title="순번 바꾸기"
        aria-label={`순번 ${order}, 눌러서 바꾸기`}
        onMouseDown={stop}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onStart(() => {
            cancelled.current = false;
            setValue(String(order));
            setEditing(true);
          });
        }}
        className={`${className} px-1 rounded cursor-pointer hover:bg-sky-500/15 hover:text-sky-500`}
      >
        #{order}{suffix}
      </button>
    );
  }

  return (
    <input
      autoFocus
      type="number"
      min={1}
      inputMode="numeric"
      aria-label="새 순번"
      value={value}
      onFocus={(e) => e.target.select()}
      onChange={(e) => setValue(e.target.value)}
      onClick={stop}
      onMouseDown={stop}
      onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      onBlur={() => {
        setEditing(false);
        const position = parseInt(value, 10);
        if (!cancelled.current && position >= 1 && position !== order) onSubmit(position);
      }}
      className="w-12 text-center font-mono text-xs font-bold rounded border border-sky-500 bg-white text-neutral-900 outline-none"
    />
  );
}
