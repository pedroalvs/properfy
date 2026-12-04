import { RefreshCw } from 'lucide-react';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { useIsOnline } from '@/hooks/useIsOnline';
import { useSnackbar } from '@/hooks/useSnackbar';
import { useClearReportSyncPending } from '../hooks/useReportSync';

interface ReportSyncPendingBannerProps {
  appointmentId: string;
  /** UTC instant the flag was declared. */
  declaredAt: string;
}

const OFFLINE_MESSAGE = "You're offline. Connect to mark this as synced.";

/** "Awaiting sync since {date} {time}" in the inspector's effective timezone. */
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
 * Appointment-detail indicator for the external report "awaiting sync" state
 * (#8 Onda D, US1/FR-003). Shown only when the detail carries `reportSyncPending`.
 * "Mark as synced" clears the flag via the DELETE route and lets the detail query
 * refetch (the hook invalidates it), after which this banner disappears.
 * Online-only: the action is disabled offline with a clear hint.
 */
export function ReportSyncPendingBanner({ appointmentId, declaredAt }: ReportSyncPendingBannerProps) {
  const timeZone = useEffectiveTimezone();
  const isOnline = useIsOnline();
  const { showSuccess, showError } = useSnackbar();
  const clear = useClearReportSyncPending();

  const handleMarkSynced = () => {
    if (!isOnline || clear.isPending) return;
    clear.mutate(appointmentId, {
      onSuccess: () => showSuccess('Report marked as synced.'),
      onError: (err) => showError(err instanceof Error ? err.message : 'Unable to mark as synced'),
    });
  };

  return (
    <Alert tone="warning" data-testid="report-sync-pending-banner">
      <RefreshCw className="h-5 w-5" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div>
          <p className="text-sm font-semibold">Report awaiting sync</p>
          <p className="text-[13px] opacity-90">
            This job is complete, but you marked its report as not yet synced to the Inspection App on{' '}
            {formatDeclaredAt(declaredAt, timeZone)}.
          </p>
        </div>
        <div>
          <Button
            variant="success"
            loading={clear.isPending}
            disabled={!isOnline}
            onClick={handleMarkSynced}
            data-testid="report-sync-mark-synced"
            className="min-h-touch w-full sm:w-auto"
          >
            Mark as synced
          </Button>
          {!isOnline && (
            <p className="mt-1 text-[13px] opacity-90" data-testid="report-sync-offline-note">
              {OFFLINE_MESSAGE}
            </p>
          )}
        </div>
      </div>
    </Alert>
  );
}
