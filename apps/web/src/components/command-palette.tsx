'use client';

import { ArrowRight, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface CommandItem {
  id: string;
  label: string;
  category: string;
  available: boolean;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  items,
}: {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
}) {
  const [query, setQuery] = useState('');
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      setQuery('');
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const onDialogClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (!('closedBy' in HTMLDialogElement.prototype) && pressedOutside && isOutside(e)) {
        dialog.close();
      }
    };
    dialog.addEventListener('close', onDialogClose);
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('close', onDialogClose);
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, [onClose]);

  if (!open) return null;

  const filtered = items.filter((item) =>
    `${item.label} ${item.category}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <dialog
      ref={dialogRef}
      aria-label="Command Palette Navigasi Cepat"
      {...({ closedby: 'any' } as Record<string, string>)}
      className="mx-auto mt-20 w-full max-w-xl rounded-card border border-avara-border bg-white p-0 shadow-elevated"
    >
      <div className="flex items-center gap-3 border-b border-avara-border bg-avara-canvas/70 px-4 py-3.5">
        <Search className="h-4 w-4 shrink-0 text-avara-gold" aria-hidden="true" />
        <input
          autoFocus
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari modul operasional AVARA Management..."
          className="w-full bg-transparent text-sm text-avara-ink placeholder:text-avara-muted focus:outline-none"
        />
        <kbd className="hidden rounded-md border border-avara-border bg-white px-1.5 py-0.5 font-mono text-[10px] text-avara-muted sm:inline">
          ESC
        </kbd>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup Command Palette"
          className="rounded-lg p-1 text-avara-muted transition hover:bg-avara-subtle hover:text-avara-navy"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <ul className="max-h-80 divide-y divide-avara-border/50 overflow-y-auto p-2">
        {filtered.length === 0 ? (
          <li className="px-4 py-8 text-center text-sm text-avara-muted">
            Tidak ada modul yang cocok dengan &ldquo;{query}&rdquo;.
          </li>
        ) : (
          filtered.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                disabled={!item.available}
                onClick={() => {
                  item.onSelect();
                  onClose();
                }}
                className="group flex w-full items-center justify-between rounded-inner px-3.5 py-3 text-left transition hover:bg-avara-canvas disabled:cursor-not-allowed disabled:opacity-50"
              >
                <div>
                  <div className="text-sm font-semibold text-avara-navy">{item.label}</div>
                  <div className="text-xs text-avara-muted">{item.category}</div>
                </div>
                <ArrowRight
                  className="h-4 w-4 text-avara-muted opacity-0 transition group-hover:translate-x-0.5 group-hover:text-avara-gold group-hover:opacity-100"
                  aria-hidden="true"
                />
              </button>
            </li>
          ))
        )}
      </ul>
    </dialog>
  );
}
