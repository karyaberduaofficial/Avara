'use client';

import { Building2 } from 'lucide-react';
import { useState } from 'react';

export function SmartImage({
  src,
  alt,
  className = '',
  fallbackLabel = 'AVARA Residence',
  priority = false,
  width = 1280,
  height = 720,
}: {
  src: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  priority?: boolean;
  width?: number;
  height?: number;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-avara-navy via-avara-navy-hover to-avara-navy-deep text-avara-gold-bg ${className}`}
        role="img"
        aria-label={alt}
      >
        <Building2 className="h-7 w-7 text-avara-gold-accent opacity-80" aria-hidden="true" />
        <span className="mt-2 text-[11px] font-semibold tracking-widest opacity-80">
          {fallbackLabel}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading={priority ? undefined : 'lazy'}
      decoding={priority ? 'sync' : 'async'}
      {...(priority ? { fetchPriority: 'high' as const } : {})}
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
