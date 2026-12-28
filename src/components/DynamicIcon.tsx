import * as Icons from 'lucide-react';

// Lucide에 없는 아이콘: 분홍 테니스 라켓과 연두색 공 (글자색과 상관없이 고유 색)
function TennisRacket({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 14 8.2 15.8" stroke="#db2777" strokeWidth="2" />
      <path d="M8 16 3.2 20.8" stroke="#be185d" strokeWidth="3.6" />
      <g transform="rotate(-45 14.8 9.2)">
        <ellipse cx="14.8" cy="9.2" rx="7.4" ry="5.8" fill="#fce7f3" stroke="#ec4899" strokeWidth="2.4" />
        <path d="M12.2 4.8v8.8M14.8 4.2v10M17.4 4.8v8.8M9.4 7.2h10.8M9.4 11.2h10.8" stroke="#f9a8d4" strokeWidth="0.8" />
      </g>
      <circle cx="19" cy="19" r="3" fill="#bef264" stroke="#65a30d" strokeWidth="1" />
    </svg>
  );
}
const CUSTOM: Record<string, unknown> = { TennisRacket };

interface DynamicIconProps {
  name: string;
  className?: string;
}

export default function DynamicIcon({ name, className = 'w-5 h-5' }: DynamicIconProps) {
  // Safe lookup for the icon name in Lucide-react
  const IconComponent = (CUSTOM[name] || (Icons as any)[name]) as typeof TennisRacket;

  if (!IconComponent) {
    // Return standard Globe icon as fallback
    return <Icons.Globe className={className} />;
  }

  return <IconComponent className={className} />;
}
