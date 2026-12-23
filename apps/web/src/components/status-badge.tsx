import type { ReactNode } from 'react';

export type BadgeTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral' | 'gold';

const TONE_CLASSES: Record<BadgeTone, { wrap: string; dot: string }> = {
  success: { wrap: 'bg-[#ECFDF3] text-[#0E7454] border-[#ABEFC6]', dot: 'bg-[#0E7454]' },
  info: { wrap: 'bg-[#EFF5FC] text-[#1D4E89] border-[#C2D9F5]', dot: 'bg-[#1D4E89]' },
  warning: { wrap: 'bg-[#FFF9EB] text-[#A84E08] border-[#FDE09B]', dot: 'bg-[#A84E08]' },
  danger: { wrap: 'bg-[#FEF3F2] text-[#B93228] border-[#FBCAC5]', dot: 'bg-[#B93228]' },
  neutral: { wrap: 'bg-[#F3F1ED] text-[#3E4652] border-[#DDD7CC]', dot: 'bg-[#6C7687]' },
  gold: { wrap: 'bg-[#F7F1E4] text-[#8A692E] border-[#E7D8BC]', dot: 'bg-[#9A7839]' },
};

export function StatusBadge({
  label,
  tone = 'neutral',
  className = '',
}: {
  label: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  const cls = TONE_CLASSES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide ${cls.wrap} ${className}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${cls.dot}`} aria-hidden="true" />
      {label}
    </span>
  );
}
