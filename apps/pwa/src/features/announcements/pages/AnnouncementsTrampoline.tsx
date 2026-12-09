import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useNoticesModal } from '../context/NoticesModalProvider';

/**
 * Deep-link trampoline for push notifications. The service worker still targets
 * `/profile/announcements[/:noticeId]` (the shared `INSPECTOR_NOTICE_TARGET_PATTERNS`
 * allowlist and `INBOX_URL` are unchanged), but the inbox is a modal now, not a page.
 * This route opens the app-wide notices modal — selecting the notice when the path
 * carries one — then redirects to `/today`, so the modal rests over the home screen.
 *
 * Selecting the notice marks it read on open, matching the old page's behaviour; the
 * separate `?fromNotice=<id>` read path (`useNoticeOpenedFromPush`) is unaffected.
 */
export function AnnouncementsTrampoline() {
  const { noticeId } = useParams();
  const navigate = useNavigate();
  const { openNotices, selectNotice } = useNoticesModal();

  useEffect(() => {
    if (noticeId) {
      selectNotice(noticeId);
    } else {
      openNotices();
    }
    navigate('/today', { replace: true });
  }, [noticeId, openNotices, selectNotice, navigate]);

  return null;
}
