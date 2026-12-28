import * as Icons from 'lucide-react';

// Lucide에 없는 아이콘: 비스듬한 테니스 라켓과 공
const TennisRacket = Icons.createLucideIcon('tennis-racket', [
  ['ellipse', { cx: '14.5', cy: '9', rx: '7.5', ry: '5.8', transform: 'rotate(-45 14.5 9)', key: 'head' }],
  ['path', { d: 'M9.3 14.7 3 21', key: 'grip' }],
  ['path', { d: 'm11.5 6.5 5.5 5.5', key: 'string1' }],
  ['path', { d: 'm11.5 12 5.5-5.5', key: 'string2' }],
  ['circle', { cx: '18.5', cy: '19', r: '2.5', key: 'ball' }],
]);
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
