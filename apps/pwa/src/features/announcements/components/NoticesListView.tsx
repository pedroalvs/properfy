import { LoadingState } from '@/components/feedback/LoadingState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { EmptyState } from '@/components/feedback/EmptyState';
import { Button } from '@/components/ui/Button';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { useMyNotices } from '../hooks/useMyNotices';
import { useMarkAllNoticesRead } from '../hooks/useMarkAllNoticesRead';
import { AnnouncementListItem } from './AnnouncementListItem';

interface NoticesListViewProps {
  /** Open a notice's detail view inside the modal. */
  onSelect: (noticeId: string) => void;
}

/**
 * The inbox list, rendered inside the notices modal (D11): own, non-archived
 * notices in backend order, with "Mark all read" and "Load more". Reading is
 * marked on opening a notice (the detail view), not here. Extracted from the
 * retired `AnnouncementsPage` so the modal and any future surface share it.
 */
export function NoticesListView({ onSelect }: NoticesListViewProps) {
  const timeZone = useEffectiveTimezone();
  const {
    data,
    isLoading,
    isError,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useMyNotices();

  const markAll = useMarkAllNoticesRead();

  const notices = data?.pages.flatMap((p) => p.data) ?? [];
  const hasUnread = notices.some((n) => n.readAt == null);

  if (isLoading) return <LoadingState rows={3} />;
  if (isError) {
    return (
      <ErrorState
        message="Couldn't load announcements."
        retryLabel="Retry"
        onRetry={() => void refetch()}
      />
    );
  }
  if (notices.length === 0) {
    return (
      <EmptyState
        title="No announcements yet"
        description="Messages from the Properfy team will show up here."
      />
    );
  }

  return (
    <>
      {hasUnread && (
        <div className="mb-3 flex justify-end">
          <Button
            variant="secondary"
            className="h-11 px-4 text-sm"
            onClick={() => markAll.mutate()}
            loading={markAll.isPending}
          >
            Mark all read
          </Button>
        </div>
      )}
      <ul role="list" className="flex flex-col gap-3">
        {notices.map((notice) => (
          <AnnouncementListItem
            key={notice.id}
            notice={notice}
            timeZone={timeZone}
            onSelect={onSelect}
          />
        ))}
      </ul>
      {hasNextPage && (
        <div className="mt-4 flex justify-center">
          <Button
            variant="outlined"
            onClick={() => void fetchNextPage()}
            disabled={isFetchingNextPage}
          >
            {isFetchingNextPage ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      )}
    </>
  );
}
