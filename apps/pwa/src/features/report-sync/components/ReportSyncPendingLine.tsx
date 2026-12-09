import { Link } from 'react-router-dom';
import { RefreshCw, ChevronRight } from 'lucide-react';
import { useScheduleMonth } from '@/features/schedule/hooks/useScheduleMonth';

/**
 * Compact single line surfacing the inspector's own "awaiting sync" jobs on the
 * Today screen (#8 Onda D, US3). Mirrors `OverdueJobsLine`: it reads the count
 * from `useScheduleMonth().reportSyncPendingCount` (the same source Today already
 * fetches), renders nothing when the count is 0, and links to the awaiting-sync
 * list. Purely additive.
 */
export function ReportSyncPendingLine() {
  const { data } = useScheduleMonth();
  const count = data?.reportSyncPendingCount ?? 0;
  if (count === 0) return null;

  return (
    <Link
      to="/report-sync"
      data-testid="today-report-sync-line"
      className="flex items-center gap-2 rounded-card border border-pill-amber-foreground/20 bg-pill-amber/40 px-4 py-3 text-sm font-semibold text-pill-amber-foreground"
    >
      <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="flex-1">
        {count} {count === 1 ? 'report' : 'reports'} awaiting sync
      </span>
      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
    </Link>
  );
}
