import { useSyncExternalStore } from 'react';
import { Clock, Check } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { subscribeQueue, getQueueSnapshot } from '../hooks/useOfflineQueue';
import { useLocalExecutionState } from '../hooks/useLocalExecutionState';

type SyncStatus = 'pending' | 'synced';

interface SyncStatusChipProps {
  appointmentId: string;
  className?: string;
}

/**
 * Per-card sync indicator (C5 #32(2)). Reflects EXISTING state only — no new
 * offline machinery, no service-worker/queue-engine change:
 * - "Pending sync" (clock, amber) when this appointment has a queued action that
 *   has not FAILED in the shared offline-queue snapshot (the same source as the
 *   aggregate badge). A freshly enqueued action carries no `status` (the enqueue
 *   paths never set it; it becomes 'PENDING' only on a transient retry), so an
 *   absent status is treated as pending — otherwise the offline flow is chip-less.
 * - "Synced" (check, green) when the local execution state is DONE and not pending
 *   sync. The queue cannot express "synced" because a synced action is removed from
 *   it, so the done/synced signal is read from the local execution state instead.
 * - Hidden otherwise. Failures are intentionally NOT shown here — they stay on the
 *   aggregate FailedSyncBanner.
 *
 * Pending takes precedence over synced (a queued check-out on a DONE job is still
 * pending until it syncs).
 */
export function SyncStatusChip({ appointmentId, className }: SyncStatusChipProps) {
  const queue = useSyncExternalStore(subscribeQueue, getQueueSnapshot);
  const { state } = useLocalExecutionState(appointmentId);

  const hasPending = queue.some(
    (action) => action.appointmentId === appointmentId && action.status !== 'FAILED',
  );
  const status: SyncStatus | null = hasPending
    ? 'pending'
    : state.phase === 'DONE' && !state.pendingSync
      ? 'synced'
      : null;

  if (!status) return null;

  const isPending = status === 'pending';
  const Icon = isPending ? Clock : Check;
  return (
    <Badge
      tone={isPending ? 'amber' : 'green'}
      data-testid={`sync-chip-${appointmentId}`}
      data-sync-status={status}
      className={className}
    >
      <Icon size={13} aria-hidden="true" />
      {isPending ? 'Pending sync' : 'Synced'}
    </Badge>
  );
}
