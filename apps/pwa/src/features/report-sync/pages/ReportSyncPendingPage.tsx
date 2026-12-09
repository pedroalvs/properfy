import { Link } from 'react-router-dom';
import { ChevronRight, RefreshCw } from 'lucide-react';
import { TopBar } from '@/components/shell/TopBar';
import { Card } from '@/components/ui/Card';
import { LoadingState } from '@/components/feedback/LoadingState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { useIsOnline } from '@/hooks/useIsOnline';
import { getErrorMessage } from '@/lib/api-error';
import { useInspectorReportSyncPending } from '../hooks/useReportSync';

/** "{date} {time}" in the inspector's effective timezone. */
function formatDeclaredAt(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-AU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(new Date(iso));
}

/**
 * Minimal list of the inspector's own "awaiting sync" jobs (#8 Onda D, US3). The
 * Today line (`ReportSyncPendingLine`) links here. Each item opens its appointment
 * detail, where "Mark as synced" lives (`ReportSyncPendingBanner`). Online-only
 * read (no SW cache); the data is only reachable with a connection.
 */
export function ReportSyncPendingPage() {
  const { data, isLoading, isError, error, refetch } = useInspectorReportSyncPending();
  const timeZone = useEffectiveTimezone();
  const isOnline = useIsOnline();

  const items = data?.data.items ?? [];

  return (
    <div className="w-full">
      <TopBar title="Awaiting sync" showBack backTo="/today" />
      <div className="flex flex-col gap-3 px-page-x py-4">
        {isLoading ? (
          <LoadingState rows={4} variant="card" />
        ) : isError ? (
          <ErrorState
            message={
              isOnline ? 'Couldn’t load your awaiting-sync jobs' : "You're offline. Connect to load this list."
            }
            detail={isOnline && error ? getErrorMessage(error) : undefined}
            onRetry={refetch}
            retryLabel="Retry"
          />
        ) : items.length === 0 ? (
          <EmptyState title="No reports awaiting sync" />
        ) : (
          <>
            <p className="text-sm text-muted-foreground" data-testid="report-sync-count">
              {items.length} {items.length === 1 ? 'report' : 'reports'} awaiting sync
            </p>
            {items.map((item) => (
              <Link
                key={item.appointmentId}
                to={`/schedule/${item.appointmentId}`}
                data-testid={`report-sync-item-${item.appointmentId}`}
                className="block"
              >
                <Card className="flex items-center gap-3">
                  <RefreshCw className="h-5 w-5 shrink-0 text-pill-amber-foreground" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                      {item.appointmentCode}
                    </p>
                    <p className="mt-0.5 break-words text-sm font-semibold text-foreground">
                      {item.propertyAddress ?? 'Property'}
                      {item.suburb ? `, ${item.suburb}` : ''}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Awaiting sync since {formatDeclaredAt(item.declaredAt, timeZone)}
                    </p>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </Card>
              </Link>
            ))}
          </>
        )}
      </div>
    </div>
  );
}
