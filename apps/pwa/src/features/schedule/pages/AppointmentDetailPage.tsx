import { useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { ClockAlert, Info } from 'lucide-react';
import { AppointmentStatus, FIELD_ISSUE_REASON_LABELS, todayInTzDateString, type FieldIssueReason } from '@properfy/shared';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { useAuth } from '@/hooks/useAuth';
import { MoreActionsMenu } from '@/features/execution/components/MoreActionsMenu';
import { CantDoSheet } from '@/features/field-events/components/CantDoSheet';
import { LateNoticeSheet } from '@/features/field-events/components/LateNoticeSheet';
import { TopBar } from '@/components/shell/TopBar';
import { LoadingState } from '@/components/feedback/LoadingState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { StatusChip } from '@/components/ui/StatusChip';
import { Card } from '@/components/ui/Card';
import { Alert } from '@/components/ui/Alert';
import { RentalTenantConfirmationBanner } from '../components/RentalTenantConfirmationBanner';
import { PropertyAddressSection } from '../components/PropertyAddressSection';
import { ContactsSection } from '../components/ContactsSection';
import { CheckOnInspectionSection } from '../components/CheckOnInspectionSection';
import { AppsSection } from '../components/AppsSection';
import { JobDetailsSection } from '../components/JobDetailsSection';
import { StartInspectionButton } from '../components/StartInspectionButton';
import { PropertyFilesSection } from '@/features/property-files';
import { ReportSyncPendingBanner } from '@/features/report-sync';
import { useInspectorAppointment } from '../hooks/useInspectorAppointment';
import { useLocalExecutionState } from '@/features/execution/hooks/useLocalExecutionState';
import { getErrorMessage } from '@/lib/api-error';
import { readDetailOrigin, originToPath } from '@/lib/detail-nav';
import { cn } from '@properfy/frontend-standards';
import { FLOW_TYPE_MAP, PILL_TONE_CLASS } from '@/lib/status-colors';
import { formatScheduleDate, formatTimeWindow } from '../lib/time-slot';

export function AppointmentDetailPage() {
  const { appointmentId } = useParams<{ appointmentId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  // Tab-aware back fallback (C4 #19): on a cold/deep-link load useGoBack cannot
  // pop history, so it falls back to the tab the detail was opened from (passed in
  // nav state); absent state (a true deep link) keeps the /schedule default.
  const origin = readDetailOrigin(location.state);
  const backTo = origin ? originToPath(origin) : '/schedule';
  const { data, isLoading, isError, error, refetch, jobDetails } = useInspectorAppointment(appointmentId!);
  const { state: localExecutionState, isRestored } = useLocalExecutionState(appointmentId!);
  const timeZone = useEffectiveTimezone();
  const { user } = useAuth();
  // Same first-name derivation the Today greeting / ContactsSection use, to sign
  // the pre-filled running-late SMS.
  const inspectorFirstName = (user?.name ?? '').trim().split(/\s+/)[0] || undefined;
  const [cantDoOpen, setCantDoOpen] = useState(false);
  const [lateOpen, setLateOpen] = useState(false);

  if (isLoading) {
    return (
      <div>
        <TopBar title="Appointment" showBack backTo={backTo} backHideOnWide />
        <div className="px-page-x py-4">
          <LoadingState rows={6} variant="card" />
        </div>
      </div>
    );
  }

  if (isError || !data?.data) {
    return (
      <div>
        <TopBar title="Appointment" showBack backTo={backTo} backHideOnWide />
        <ErrorState
          message="Failed to load appointment"
          detail={error ? getErrorMessage(error) : undefined}
          onRetry={refetch}
        />
      </div>
    );
  }

  const apt = data.data;
  // Rental-tenant phone to offer the pre-filled running-late SMS to. Prefer a
  // RENTAL_TENANT contact that has a phone, then any contact with a phone, then
  // the flat legacy field. Null when there is no number to text.
  const tenantContacts = jobDetails?.tenantContacts ?? [];
  const tenantSmsPhone =
    tenantContacts.find((c) => c.role === 'RENTAL_TENANT' && c.phone)?.phone ??
    tenantContacts.find((c) => c.phone)?.phone ??
    apt.rentalTenantPhone ??
    null;
  const hasResumableExecution =
    isRestored &&
    ['IN_PROGRESS', 'FINISHING', 'SUBMITTING', 'ERROR'].includes(localExecutionState.phase);

  // #17: a future job (before its inspection day) is view-only — the day-only
  // actions (Check in + the ⋮ Running late / Can't do) are hidden until the day.
  // A today or past-due (#13) job keeps them; a resumable local execution (never
  // possible for a future date) still wins defensively.
  const isFutureDay = apt.scheduledDate.slice(0, 10) > todayInTzDateString(timeZone);
  const showCTA =
    hasResumableExecution || (apt.status === AppointmentStatus.SCHEDULED && !isFutureDay);
  const flowStyle = FLOW_TYPE_MAP[apt.flowType];

  const lastFieldIssue = apt.lastFieldIssue;
  const lastFieldIssueReasonLabel = lastFieldIssue
    ? (FIELD_ISSUE_REASON_LABELS[lastFieldIssue.reason as FieldIssueReason] ?? lastFieldIssue.reason)
    : null;
  const lastFieldIssueDate = lastFieldIssue
    ? new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone,
      }).format(new Date(lastFieldIssue.occurredAt))
    : null;

  return (
    // `pb-28 md:pb-0`: on phone the action bar is `fixed` above the nav (out of
    // flow), so the page reserves bottom space here; on tablet the bar is sticky
    // in-flow and needs none (C2 #7).
    <div className="w-full pb-28 md:pb-0" data-testid="appointment-detail-page">
      <TopBar title={apt.serviceTypeName} showBack backTo={backTo} backHideOnWide />

      <div className="flex flex-col gap-3 px-page-x py-4">
        {/* "You reported…" — the inspector's own last "Can't do this job" on a job
            that was offered again (F03, L-F03-09). Informational, shown only when
            the latest CANT_DO on this appointment was made by this inspector. */}
        {lastFieldIssue && (
          <Alert tone="info" data-testid="last-field-issue-alert">
            <Info className="h-5 w-5" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <p className="text-sm">
                You reported &lsquo;{lastFieldIssueReasonLabel}&rsquo; on {lastFieldIssueDate}. This job
                was offered again.
              </p>
              {lastFieldIssue.note && (
                <p className="whitespace-pre-line break-words text-sm text-muted-foreground">
                  {lastFieldIssue.note}
                </p>
              )}
            </div>
          </Alert>
        )}

        {/* Past-date banner — critical, shown first. Same flag as the schedule card:
            the inspection day has passed, NOT the platform's 45-day age rule. A past
            date no longer blocks the start by itself, though the backend still refuses
            a routine inspection the tenant never confirmed. */}
        {apt.isOverdue && (
          <Alert tone="destructive" data-testid="overdue-banner">
            <ClockAlert className="h-5 w-5" aria-hidden="true" />
            <p className="text-sm font-semibold">
              Past date — the scheduled date has passed. Attend to this first.
            </p>
          </Alert>
        )}

        {/* Header: date, time, status */}
        <Card className="bg-muted">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p
                className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground"
                data-testid="appointment-code"
              >
                {apt.appointmentCode}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <p className="min-w-0 break-words text-lg font-bold text-foreground">{apt.serviceTypeName}</p>
                <span
                  className={cn(
                    'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold',
                    PILL_TONE_CLASS[flowStyle.tone],
                  )}
                >
                  {flowStyle.label}
                </span>
              </div>
              {apt.agencyName && (
                <p className="mt-0.5 break-words text-xs text-muted-foreground">{apt.agencyName}</p>
              )}
              <p className="mt-2 text-sm font-semibold text-foreground">
                {formatScheduleDate(apt.scheduledDate)}
              </p>
              <p className="mt-0.5 text-base font-bold text-foreground">
                {formatTimeWindow(apt.timeSlotStart, apt.timeSlotEnd)}
              </p>
            </div>
            <span className="shrink-0">
              <StatusChip status={apt.status} />
            </span>
          </div>
        </Card>

        {/* External report "awaiting sync" (#8 Onda D) — shown when the job finished
            with its Inspection-App report not yet synced. "Mark as synced" clears it
            (online-only); the banner disappears once the detail refetches. */}
        {apt.reportSyncPending && (
          <ReportSyncPendingBanner
            appointmentId={apt.id}
            declaredAt={apt.reportSyncPending.declaredAt}
          />
        )}

        {/* "Check on this inspection" (D-#9) — surfaces maintenance issues, keys and
            restrictions at the top so the inspector sees them before scrolling. Reorder
            only: no "verified" concept, no check-out gating. Keys/restrictions live here
            now and are no longer rendered mid-page. Issues are online-only (never cached). */}
        <CheckOnInspectionSection
          appointmentId={apt.id}
          keyRequired={apt.keyRequired}
          meetingLocation={apt.meetingLocation}
          restrictions={apt.restrictionDetails ?? []}
          restrictionsSummary={apt.restrictions}
        />

        {/* Property location */}
        <PropertyAddressSection
          address={apt.propertyAddress}
          addressLine2={apt.propertyAddressLine2}
          suburb={apt.suburb}
          latitude={apt.propertyLatitude}
          longitude={apt.propertyLongitude}
          propertyType={apt.propertyType}
          privateAreaM2={apt.propertyPrivateAreaM2}
          totalAreaM2={apt.propertyTotalAreaM2}
          furnished={apt.propertyFurnished}
          linenProvided={apt.propertyLinenProvided}
        />

        {/* Tenant confirmation status */}
        <RentalTenantConfirmationBanner status={apt.rentalTenantConfirmation} />

        {/* All appointment contacts (roles, primary badge, extra channels).
            Falls back to the flat single-tenant fields on legacy/cached payloads. */}
        <ContactsSection
          contacts={
            jobDetails?.tenantContacts?.length
              ? jobDetails.tenantContacts
              : apt.rentalTenantName.trim()
                ? [{
                    name: apt.rentalTenantName,
                    phone: apt.rentalTenantPhone,
                    email: apt.rentalTenantEmail,
                    role: 'RENTAL_TENANT',
                    isPrimary: true,
                  }]
                : []
          }
        />

        {/* Linked apps (credentials the inspector needs on site) */}
        <AppsSection apps={apt.apps} />

        {/* Tenant note (left by the rental tenant via the portal) */}
        {apt.rentalTenantNote && (
          <Card>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Tenant Note</p>
            <p className="mt-1 whitespace-pre-line break-words text-sm text-foreground">{apt.rentalTenantNote}</p>
          </Card>
        )}

        {/* Notes */}
        {apt.notes && (
          <Card>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Notes</p>
            <p className="mt-1 whitespace-pre-line break-words text-sm text-foreground">{apt.notes}</p>
          </Card>
        )}

        {/* Observation */}
        {apt.observation && (
          <Card>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Observation</p>
            <p className="mt-1 text-sm text-foreground">{apt.observation}</p>
          </Card>
        )}

        {/* Custom Fields (read-only) */}
        {apt.customFields.length > 0 && (
          <Card>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Custom Fields</p>
            <dl className="mt-2 space-y-2">
              {apt.customFields.map((field, idx) => (
                <div key={idx}>
                  <dt className="text-xs font-semibold text-muted-foreground">{field.label}</dt>
                  <dd className="text-sm text-foreground">{field.value}</dd>
                </div>
              ))}
            </dl>
          </Card>
        )}

        {/* Job Details */}
        {jobDetails && <JobDetailsSection jobDetails={jobDetails} />}

        {/* Property files & issues (F10-3) — read-only files + "Report issue",
            online-only (not cached offline). The detail payload always carries
            propertyId; guarded because the shared type marks it optional. */}
        {apt.propertyId && (
          <PropertyFilesSection
            appointmentId={apt.id}
            propertyId={apt.propertyId}
            propertyAddress={apt.propertyAddress}
          />
        )}

        {/* Bottom action bar (C2 #7). Phone: `fixed` just above the bottom nav
            (`bottom-nav-clear` carries the safe-area inset) so the primary action
            stays reachable on a long page — the page root reserves `pb-28` so
            content is never covered. Tablet: reverts to `md:sticky` within the
            detail pane, which owns its own scroll; the negative page margin lets
            the opaque bar span the full pane width. Secondary field events (Running
            late / Can't do) now live in the ⋮ overflow menu, reusing the shared
            `MoreActionsMenu` from the schedule/Today card bar. */}
        {showCTA && (
          <div
            data-testid="detail-action-bar"
            className="fixed inset-x-0 bottom-nav-clear z-40 border-t border-border bg-background md:sticky md:inset-x-auto md:bottom-0 md:z-10 md:-mx-page-x"
          >
            <div className="mx-auto flex w-full max-w-screen-sm items-stretch gap-2 px-page-x py-3 md:max-w-none md:pb-4 md:pt-3">
              <div className="min-w-0 flex-1">
                <StartInspectionButton
                  appointmentId={apt.id}
                  scheduledDate={apt.scheduledDate}
                  resume={hasResumableExecution}
                />
              </div>

              {apt.status === AppointmentStatus.SCHEDULED && (
                <MoreActionsMenu label={apt.appointmentCode} triggerTestId="detail-more-actions">
                  {(close) => (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="detail-running-late"
                        className="block w-full px-4 py-3 text-left text-sm text-foreground hover:bg-muted"
                        onClick={() => {
                          close();
                          setLateOpen(true);
                        }}
                      >
                        Running late
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="detail-cant-do"
                        className="block w-full px-4 py-3 text-left text-sm font-semibold text-destructive hover:bg-muted"
                        onClick={() => {
                          close();
                          setCantDoOpen(true);
                        }}
                      >
                        Can&apos;t do this job
                      </button>
                    </>
                  )}
                </MoreActionsMenu>
              )}
            </div>
          </div>
        )}
      </div>

      <CantDoSheet
        open={cantDoOpen}
        onOpenChange={setCantDoOpen}
        appointmentId={apt.id}
        appointmentCode={apt.appointmentCode}
        propertyAddress={apt.propertyAddress}
        propertyId={apt.propertyId}
        onReported={() => navigate('/schedule', { replace: true })}
      />
      <LateNoticeSheet
        open={lateOpen}
        onOpenChange={setLateOpen}
        appointmentId={apt.id}
        appointmentCode={apt.appointmentCode}
        propertyAddress={apt.propertyAddress}
        timeSlotStart={apt.timeSlotStart}
        timeSlotEnd={apt.timeSlotEnd}
        publishedServiceStartAt={apt.publishedServiceStartAt}
        tenantPhone={tenantSmsPhone}
        inspectorFirstName={inspectorFirstName}
      />
    </div>
  );
}
