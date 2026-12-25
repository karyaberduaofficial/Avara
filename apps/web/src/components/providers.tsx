'use client';

import { QueryClient, QueryClientProvider, type Query } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ToastProvider } from './toast-provider';

const STATIC_QUERY_KEYS = new Set(['public-app-config', 'building-current']);

function resolveWebSyncInterval(query: Query): number | false {
  const key0 = query.queryKey[0];
  if (typeof key0 === 'string' && STATIC_QUERY_KEYS.has(key0)) {
    return false;
  }
  if (key0 === 'auth-me') {
    return 30_000;
  }
  return 5_000;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
            refetchIntervalInBackground: false,
            refetchInterval: resolveWebSyncInterval,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
}
