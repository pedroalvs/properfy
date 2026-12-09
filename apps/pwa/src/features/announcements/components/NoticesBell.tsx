import { useContext } from 'react';
import { Bell } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useUnreadNoticeCount } from '../hooks/useUnreadNoticeCount';
import { NoticesModalContext } from '../context/NoticesModalProvider';

/**
 * The notifications entry point shown in every main-screen header (`TopBar` and the
 * Today `TodayHeader`). It carries the unread badge — the single source now that the
 * bottom-nav "More" tab no longer does — and opens the app-wide notices modal.
 *
 * Reads the modal context tolerantly (like `PushStatusIndicator` reads push): a page
 * unit-test that renders a header without the provider still renders the bell; the
 * click is simply a no-op there.
 */
export function NoticesBell() {
  const { count } = useUnreadNoticeCount();
  const modal = useContext(NoticesModalContext);
  const hasUnread = count > 0;
  const badgeLabel = count > 9 ? '9+' : String(count);

  return (
    <Button
      variant="icon"
      onClick={() => modal?.openNotices()}
      aria-label={hasUnread ? `Notifications, ${count} unread` : 'Notifications'}
      data-testid="notices-bell"
      className="relative h-9 w-9 min-h-0 min-w-0 text-muted-foreground"
    >
      <Bell className="h-5 w-5" aria-hidden="true" />
      {hasUnread && (
        <span
          aria-hidden="true"
          className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-destructive-foreground"
        >
          {badgeLabel}
        </span>
      )}
    </Button>
  );
}
