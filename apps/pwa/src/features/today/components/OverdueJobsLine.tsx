import { Link } from 'react-router-dom';
import { AlertCircle, ChevronRight } from 'lucide-react';
import { useScheduleMonth } from '@/features/schedule/hooks/useScheduleMonth';

/**
 * Compact single line surfacing overdue ("past date, not DONE") jobs on the
 * Today screen (#1). The day route excludes these jobs by construction, so this
 * is purely additive. It reads the server's overdue count from
 * `useScheduleMonth().overdueAppointments` (the same source the Schedule uses),
 * renders only when the count is > 0, and links to `/schedule` where the jobs
 * are shown as full cards.
 */
export function OverdueJobsLine() {
  const { data } = useScheduleMonth();
  const count = data?.overdueAppointments.length ?? 0;
  if (count === 0) return null;

  return (
    <Link
      to="/schedule"
      data-testid="today-overdue-line"
      className="flex items-center gap-2 rounded-card border border-pill-amber-foreground/20 bg-pill-amber/40 px-4 py-3 text-sm font-semibold text-pill-amber-foreground"
    >
      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="flex-1">
        {count} overdue {count === 1 ? 'job' : 'jobs'} from previous days
      </span>
      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
    </Link>
  );
}
