import { useCallback, useState } from 'react';

const PREFIX = 'lrs.notice.';

/**
 * Dismiss state for informational notice banners.
 * Remembered for the browser session (sessionStorage), so a closed notice
 * stays closed while navigating but a fresh session shows notices again.
 */
export function useDismissible(key: string): [dismissed: boolean, dismiss: () => void] {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(PREFIX + key) === '1';
    } catch {
      return false;
    }
  });
  const dismiss = useCallback(() => {
    setDismissed(true);
    try {
      sessionStorage.setItem(PREFIX + key, '1');
    } catch {
      // session-only dismissal still applies
    }
  }, [key]);
  return [dismissed, dismiss];
}
