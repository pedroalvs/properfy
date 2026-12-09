import { useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useInspectorMe } from '@/features/profile/hooks/useInspectorMe';
import { useNoticesModal } from '../context/NoticesModalProvider';

/**
 * Deep-link trampoline for push notifications. The service worker still targets
 * `/profile/announcements[/:noticeId]` (the shared `INSPECTOR_NOTICE_TARGET_PATTERNS`
 * allowlist and `INBOX_URL` are unchanged), but the inbox is a modal now, not a page.
 * This route opens the app-wide notices modal — selecting the notice when the path
 * carries one — then redirects to `/today`, so the modal rests over the home screen.
 *
 * Opening is gated on completed onboarding, matching `useAutoOpenNoticesOnUnread`: a
 * brand-new inspector mid first-run tour (which `inert`s `#root`) never gets the modal
 * stacked over the tour. It always redirects regardless, and waits for the inspector
 * record to load so the onboarding state is known before deciding (fail-closed: if it
 * errors, just redirect without opening — the notice stays in the inbox).
 *
 * Selecting the notice marks it read on open, matching the old page's behaviour; the
 * separate `?fromNotice=<id>` read path (`useNoticeOpenedFromPush`) is unaffected.
 */
export function AnnouncementsTrampoline() {
  const { noticeId } = useParams();
  const navigate = useNavigate();
  const { openNotices, selectNotice } = useNoticesModal();
  const { data: me, isLoading } = useInspectorMe();
  const handledRef = useRef(false);

  useEffect(() => {
    if (handledRef.current || isLoading) return;
    handledRef.current = true;

    const onboardingComplete = me?.data.onboardingCompletedAt != null;
    if (onboardingComplete) {
      if (noticeId) {
        selectNotice(noticeId);
      } else {
        openNotices();
      }
    }
    navigate('/today', { replace: true });
  }, [isLoading, me, noticeId, openNotices, selectNotice, navigate]);

  return null;
}
