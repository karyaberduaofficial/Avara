'use client';

import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

export type ToastTone = 'success' | 'danger' | 'info';

interface ToastRecord {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue>({
  notify: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev.slice(-3), { id, tone, message }]);
      window.setTimeout(() => dismiss(id), 4500);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="false"
        className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-full max-w-sm flex-col gap-2.5 px-4 sm:px-0"
      >
        {toasts.map((t) => {
          const styles =
            t.tone === 'success'
              ? 'border-[#ABEFC6] bg-white text-avara-ink'
              : t.tone === 'danger'
                ? 'border-[#FBCAC5] bg-white text-avara-ink'
                : 'border-avara-gold-border bg-white text-avara-ink';
          const Icon = t.tone === 'success' ? CheckCircle2 : t.tone === 'danger' ? AlertCircle : Info;
          const iconColor =
            t.tone === 'success'
              ? 'text-avara-sage'
              : t.tone === 'danger'
                ? 'text-avara-coral'
                : 'text-avara-gold';

          return (
            <div
              key={t.id}
              role="status"
              className={`avara-toast pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-elevated ${styles}`}
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} aria-hidden="true" />
              <p className="flex-1 text-xs font-medium leading-5 text-avara-ink">{t.message}</p>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Tutup notifikasi"
                className="rounded-md p-0.5 text-avara-muted transition hover:bg-avara-subtle hover:text-avara-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
