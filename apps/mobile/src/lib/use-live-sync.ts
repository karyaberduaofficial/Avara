import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, type AppStateStatus } from 'react-native';

export const LIVE_SYNC_INTERVAL_MS = 5_000;

interface WebDocLike {
  hidden?: boolean;
  addEventListener?: (event: string, cb: () => void) => void;
  removeEventListener?: (event: string, cb: () => void) => void;
}

function isDocumentVisible(): boolean {
  if (Platform.OS !== 'web') return true;
  const g = globalThis as unknown as { document?: WebDocLike };
  return g.document ? !g.document.hidden : true;
}

/**
 * Tracks whether the current Expo Router tab is focused AND the app/browser tab is active.
 * Keeps live polling completely paused in background tabs or minimized apps to save battery
 * and serverless invocations, then triggers an immediate sync when returning to the screen.
 */
export function useScreenLiveSync(onWake?: () => void): {
  isActive: boolean;
  refetchInterval: number | false;
} {
  const [tabFocused, setTabFocused] = useState(true);
  const [appForeground, setAppForeground] = useState<boolean>(() =>
    Platform.OS === 'web' ? isDocumentVisible() : AppState.currentState === 'active',
  );
  const wakeRef = useRef(onWake);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    wakeRef.current = onWake;
  }, [onWake]);

  useFocusEffect(
    useCallback(() => {
      setTabFocused(true);
      if (hasMountedRef.current) {
        wakeRef.current?.();
      } else {
        hasMountedRef.current = true;
      }
      return () => setTabFocused(false);
    }, []),
  );

  useEffect(() => {
    if (Platform.OS === 'web') {
      const g = globalThis as unknown as { document?: WebDocLike };
      const doc = g.document;
      if (!doc?.addEventListener || !doc.removeEventListener) return;
      const onVisibility = () => {
        const visible = !doc.hidden;
        setAppForeground(visible);
        if (visible) wakeRef.current?.();
      };
      doc.addEventListener('visibilitychange', onVisibility);
      return () => doc.removeEventListener?.('visibilitychange', onVisibility);
    }

    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const active = nextState === 'active';
      setAppForeground(active);
      if (active) wakeRef.current?.();
    });
    return () => sub.remove();
  }, []);

  const isActive = tabFocused && appForeground;
  return {
    isActive,
    refetchInterval: isActive ? LIVE_SYNC_INTERVAL_MS : false,
  };
}
