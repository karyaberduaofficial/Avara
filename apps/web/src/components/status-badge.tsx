import type { ReactNode } from 'react';

export type BadgeTone = 'success' | 'info' | 'warning' | 'danger' | 'neutral' | 'gold';

const TONE_CLASSES: Record<BadgeTone, { wrap: string; dot: string }> = {
  success: { wrap: 'bg-[#ECFDF3] text-[#067647] border-[#ABEFC6]', dot: 'bg-[#067647]' },
  info: { wrap: 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]', dot: 'bg-[#1D4ED8]' },
  warning: { wrap: 'bg-[#FFFAEB] text-[#B54708] border-[#FEDF89]', dot: 'bg-[#B54708]' },
  danger: { wrap: 'bg-[#FEF3F2] text-[#B42318] border-[#FECDCA]', dot: 'bg-[#B42318]' },
  neutral: { wrap: 'bg-[#F3F4F6] text-[#374151] border-[#D1D5DB]', dot: 'bg-[#374151]' },
  gold: { wrap: 'bg-[#F6F0E4] text-[#9A7839] border-[#E6D6B3]', dot: 'bg-[#9A7839]' },
};

export function StatusBadge({
  label,
  tone = 'neutral',
}: {
  label: ReactNode;
  tone?: BadgeTone;
}) {
  const cls = TONE_CLASSES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cls.wrap}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cls.dot}`} aria-hidden="true" />
      {label}
    </span>
  );
}
