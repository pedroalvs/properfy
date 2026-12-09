import { useEffect, useRef } from 'react';
import { useInspectorMe } from '@/features/profile/hooks/useInspectorMe';
import { useUnreadNoticeCount } from './useUnreadNoticeCount';

/**
 * Opens the notices modal ONCE per app launch when the inspector has unread
 * announcements — so "open the app on the notifications screen" (the modal) when
 * something is waiting, without ever re-popping it as the inspector navigates.
 *
 * Every guard fails closed:
 * - `isSuccess`: wait for the real `/unread-count` response. `count` defaults to 0
 *   while the query is pending, so gating on the count alone would never fire.
 * - `onboardingCompletedAt == null`: the first-run tour (F04-3b) owns the screen and
 *   `inert`s `#root`; never stack the modal on top of it. A brand-new inspector sees
 *   the tour's own notifications step instead. Undefined (loading / older API) also
 *   suppresses — we simply never auto-open until onboarding is known-complete.
 * - the `useRef` guard fires at most once per mounted provider. A full app relaunch
 *   re-evaluates the module and resets it, so this is effectively once per launch;
 *   in-app (SPA) navigation keeps the provider mounted, so it never re-pops.
 */
export function useAutoOpenNoticesOnUnread(openNotices: () => void) {
  const { count, isSuccess } = useUnreadNoticeCount();
  const { data: me } = useInspectorMe();
  const openedRef = useRef(false);

  const onboardingComplete = me?.data.onboardingCompletedAt != null;

  useEffect(() => {
    if (openedRef.current) return;
    if (!isSuccess || !onboardingComplete || count <= 0) return;
    openedRef.current = true;
    openNotices();
  }, [isSuccess, onboardingComplete, count, openNotices]);
}
