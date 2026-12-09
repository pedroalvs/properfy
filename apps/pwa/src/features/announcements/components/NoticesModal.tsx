import { ChevronLeft } from 'lucide-react';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/Sheet';
import { useNoticesModal } from '../context/NoticesModalProvider';
import { NoticesListView } from './NoticesListView';
import { NoticeDetailView } from './NoticeDetailView';

/**
 * The app-wide notifications inbox, rendered once in `PwaLayout`. A bottom sheet
 * (the app's standard modal, like the Can't-do / Report-issue sheets) that shows the
 * notices list and, on selecting one, its detail — with a back control in the header,
 * never a route change. Opened by the header `NoticesBell`, the More-hub tile, a push
 * deep-link, and auto-opened once per launch when there are unread notices.
 */
export function NoticesModal() {
  const { isOpen, selectedNoticeId, closeNotices, selectNotice } = useNoticesModal();
  const inDetail = selectedNoticeId != null;

  return (
    <Sheet
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) closeNotices();
      }}
    >
      {/* No description: the list/detail body is self-describing (silences Radix's warning). */}
      <SheetContent className="flex flex-col" data-testid="notices-modal" aria-describedby={undefined}>
        <div className="flex shrink-0 items-center gap-2">
          {inDetail && (
            <button
              type="button"
              onClick={() => selectNotice(null)}
              aria-label="Back to notifications"
              data-testid="notices-back"
              className="-ml-2 flex min-h-touch min-w-touch items-center justify-center text-foreground transition-opacity active:opacity-60"
            >
              <ChevronLeft size={28} aria-hidden="true" />
            </button>
          )}
          <SheetTitle>{inDetail ? 'Announcement' : 'Notifications'}</SheetTitle>
        </div>

        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {inDetail ? (
            <NoticeDetailView noticeId={selectedNoticeId} />
          ) : (
            <NoticesListView onSelect={selectNotice} />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
