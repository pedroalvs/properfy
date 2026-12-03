import { useEffect, useRef } from 'react';

/**
 * Hold a screen wake lock while `active` is true — e.g. between an inspection
 * check-in and check-out — so the device screen does not dim or sleep mid-job.
 *
 * Behaviour (C5 #35, front-only):
 * - Feature-detected: a graceful no-op where `navigator.wakeLock` is absent
 *   (iOS < 16.4, and browsers without the Screen Wake Lock API). Never throws.
 * - Acquires when `active` is true and the document is visible.
 * - Releases when `active` goes false, when the document becomes hidden, and on
 *   unmount; re-acquires when the document becomes visible again while still
 *   active. The platform itself auto-releases a wake lock when its tab is
 *   backgrounded, so re-acquiring on `visibilitychange` is required to restore it.
 *
 * The caller owns the domain predicate (e.g. `phase === 'IN_PROGRESS'`); this hook
 * only translates a boolean into a platform wake lock, which keeps it generic and
 * trivially testable.
 */
export function useScreenWakeLock(active: boolean): void {
  const sentinelRef = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    const wakeLock = typeof navigator !== 'undefined' ? navigator.wakeLock : undefined;
    if (!wakeLock) return; // Unsupported — no-op.

    // Guards against a request that resolves after this effect was torn down or
    // deactivated: without it we could store a sentinel no one will ever release.
    let disposed = false;

    const release = async () => {
      const sentinel = sentinelRef.current;
      sentinelRef.current = null;
      if (sentinel && !sentinel.released) {
        try {
          await sentinel.release();
        } catch {
          // Already released, or the platform rejected the release — nothing to do.
        }
      }
    };

    const acquire = async () => {
      if (disposed || !active || sentinelRef.current || document.visibilityState !== 'visible') {
        return;
      }
      try {
        const sentinel = await wakeLock.request('screen');
        if (disposed || !active) {
          try {
            await sentinel.release();
          } catch {
            /* ignore */
          }
          return;
        }
        sentinelRef.current = sentinel;
        // The platform releases the lock when the tab is hidden; drop our ref on
        // that event so a later visibilitychange re-acquires rather than assuming
        // it still holds one.
        sentinel.addEventListener('release', () => {
          if (sentinelRef.current === sentinel) sentinelRef.current = null;
        });
      } catch {
        // request() rejects when the page is not visible or a policy forbids it.
        // Best-effort: stay silent.
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void acquire();
      } else {
        void release();
      }
    };

    if (active) {
      void acquire();
      document.addEventListener('visibilitychange', handleVisibilityChange);
    } else {
      void release();
    }

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      void release();
    };
  }, [active]);
}
