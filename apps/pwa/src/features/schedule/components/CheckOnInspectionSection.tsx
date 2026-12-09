import { ClipboardCheck } from 'lucide-react';
import { useIsOnline } from '@/hooks/useIsOnline';
import { LoadingState } from '@/components/feedback/LoadingState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { IssueCard, usePropertyIssues } from '@/features/property-files';
import type { AppointmentRestrictionDetail } from '../types';
import { KeyDetailsSection } from './KeyDetailsSection';
import { RestrictionsSection } from './RestrictionsSection';

interface CheckOnInspectionSectionProps {
  appointmentId: string;
  keyRequired: boolean;
  meetingLocation: string | null;
  restrictions: AppointmentRestrictionDetail[];
  /** Legacy flattened restrictions string — fallback when no structured data exists. */
  restrictionsSummary: string | null;
}

/**
 * "Check on this inspection" — surfaces the existing maintenance issues, keys and
 * restrictions at the TOP of the job detail (Onda D · D-#9), so the inspector sees
 * them before scrolling (today the issues only appear at the bottom Files section).
 *
 * Reorder / surface ONLY: there is no "Verified" concept and no check-out gating —
 * this block reads and shows, it never blocks finishing a job. Keys and restrictions
 * are composed here and are no longer rendered mid-page (no double-render).
 *
 * The maintenance issues reuse the F10 property-files read contract and are
 * ONLINE-ONLY (never cached): offline shows a "connect to load" line instead of
 * stale data. The whole block renders nothing when, online, there are no issues,
 * keys or restrictions to show.
 */
export function CheckOnInspectionSection({
  appointmentId,
  keyRequired,
  meetingLocation,
  restrictions,
  restrictionsSummary,
}: CheckOnInspectionSectionProps) {
  const isOnline = useIsOnline();
  const issuesQuery = usePropertyIssues(appointmentId);

  const hasKeysOrRestrictions =
    keyRequired || Boolean(meetingLocation) || restrictions.length > 0 || Boolean(restrictionsSummary);

  // The issues sub-part shows only when there is something to say: offline (so the
  // inspector knows issues may exist once connected), loading, error, or at least
  // one issue. Online with zero issues stays silent — the bottom Files tab owns the
  // "no issues" empty state, so the top block does not repeat it.
  const issuesVisible =
    !isOnline || issuesQuery.isLoading || issuesQuery.isError || issuesQuery.issues.length > 0;

  if (!hasKeysOrRestrictions && !issuesVisible) return null;

  function renderIssues() {
    if (!issuesVisible) return null;
    if (!isOnline) {
      return (
        <p className="text-sm text-muted-foreground" data-testid="check-issues-offline">
          You&apos;re offline. Connect to load maintenance issues.
        </p>
      );
    }
    if (issuesQuery.isLoading) {
      return <LoadingState rows={2} variant="card" />;
    }
    if (issuesQuery.isError) {
      return (
        <ErrorState
          message="Failed to load maintenance issues"
          onRetry={() => void issuesQuery.refetch()}
        />
      );
    }
    return (
      <div className="flex flex-col gap-3">
        {issuesQuery.issues.map((issue) => (
          <IssueCard key={issue.id} issue={issue} />
        ))}
      </div>
    );
  }

  return (
    <section
      id="check-on-inspection"
      className="scroll-mt-16 flex flex-col gap-3"
      data-testid="check-on-inspection"
    >
      <div className="flex items-center gap-2">
        <ClipboardCheck className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
        <h2 className="text-sm font-bold text-foreground">Check on this inspection</h2>
      </div>

      {renderIssues()}

      {/* Keys + on-site details — moved up from mid-page (restrictions get their own section). */}
      <KeyDetailsSection keyRequired={keyRequired} meetingLocation={meetingLocation} restrictions={null} />

      {/* Scheduling restrictions — moved up from mid-page. */}
      <RestrictionsSection restrictions={restrictions} summary={restrictionsSummary} />
    </section>
  );
}
