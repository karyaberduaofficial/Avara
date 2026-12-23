'use client';

import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';

/**
 * Native <dialog> modal & slide-over drawer built on top-layer semantics
 * with showModal(), closedby="any", Esc handling, and backdrop click fallback.
 */
export function AvaraDialog({
  open,
  onClose,
  title,
  subtitle,
  variant = 'modal',
  maxWidthClass = 'max-w-lg',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  variant?: 'modal' | 'drawer';
  maxWidthClass?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };

    // Pointer fallback when browser lacks native <dialog closedby="any">
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };

    dialog.addEventListener('close', handleClose);
    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('close', handleClose);
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, [onClose]);

  if (!open) return null;

  const isDrawer = variant === 'drawer';

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, string>)}
      className={
        isDrawer
          ? `m-0 ml-auto h-[100dvh] max-h-none w-full ${maxWidthClass} rounded-none border-l border-avara-border bg-white p-0 text-avara-ink shadow-drawer`
          : `m-auto w-full ${maxWidthClass} rounded-card border border-avara-border bg-white p-0 text-avara-ink shadow-elevated`
      }
    >
      <div className={`flex ${isDrawer ? 'h-full' : 'max-h-[86dvh]'} flex-col`}>
        <div className="flex items-start justify-between gap-4 border-b border-avara-border bg-avara-canvas/60 px-6 py-4">
          <div className="min-w-0">
            <h1 id={titleId} className="truncate text-base font-bold text-avara-navy">
              {title}
            </h1>
            {subtitle && <p className="mt-0.5 text-xs text-avara-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-avara-muted transition hover:border-avara-border hover:bg-white hover:text-avara-navy"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </dialog>
  );
}
