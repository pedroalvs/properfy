import { useEffect, useRef } from 'react';
import { INSPECTOR_NOTICE_UUID_RE, type MyInspectorNotice } from '@properfy/shared';
import { LoadingState } from '@/components/feedback/LoadingState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { useDetailQuery } from '@/hooks/useApiQuery';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { useMarkNoticeRead } from '../hooks/useMarkNoticeRead';
import { formatFullNoticeDate } from '../lib/format-relative';

interface NoticeDetailViewProps {
  noticeId: string;
}

/**
 * A single notice, rendered inside the notices modal. Marks the notice read on open
 * (once per notice). Extracted from the retired `AnnouncementDetailPage`; the modal
 * owns the back control, so this is just the body. The id is validated as a UUID
 * before it is interpolated into the request path (CSPT guard), so a crafted
 * deep-link value short-circuits to the not-found view without hitting the API.
 */
export function NoticeDetailView({ noticeId }: NoticeDetailViewProps) {
  const timeZone = useEffectiveTimezone();
  const markRead = useMarkNoticeRead();
  const markedRef = useRef<string | null>(null);

  const validId = INSPECTOR_NOTICE_UUID_RE.test(noticeId);

  const { data, isLoading, isError, error, refetch } = useDetailQuery<MyInspectorNotice>(
    ['inspector-notices', 'detail', noticeId],
    `/v1/inspectors/me/notices/${noticeId}`,
    { enabled: validId },
  );

  const notice = data?.data;

  // Mark read exactly once per notice per mount (StrictMode double-invokes effects):
  // guard on the notice id so the POST does not fire twice.
  useEffect(() => {
    if (validId && notice && notice.readAt == null && markedRef.current !== notice.id) {
      markedRef.current = notice.id;
      markRead.mutate(notice.id);
    }
  }, [validId, notice, markRead]);

  if (validId && isLoading) {
    return <LoadingState rows={2} />;
  }

  // An invalid id (never a real notice) and a 404 both resolve to the same
  // friendly "no longer available" view — the modal's header carries the back control.
  if (!validId || (isError && error?.status === 404)) {
    return (
      <div className="flex flex-col items-center py-12 text-center">
        <p className="text-base font-semibold text-foreground">
          This announcement is no longer available.
        </p>
      </div>
    );
  }

  if (isError) {
    return (
      <ErrorState
        message="Couldn't load this announcement."
        retryLabel="Retry"
        onRetry={() => void refetch()}
      />
    );
  }

  if (!notice) return null;

  return (
    <article className="flex flex-col gap-3">
      <h1 className="text-xl font-extrabold tracking-tight text-foreground">{notice.title}</h1>
      <div className="flex items-center gap-2">
        {notice.critical && <Badge tone="red">Critical</Badge>}
        <span className="text-sm text-muted-foreground">
          {formatFullNoticeDate(notice.publishedAt, timeZone)}
        </span>
      </div>
      <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground">
        {notice.body}
      </p>
    </article>
  );
}
