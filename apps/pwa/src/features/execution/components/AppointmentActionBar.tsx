import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Phone } from 'lucide-react';
import { cn } from '@properfy/frontend-standards';
import { Button } from '@/components/ui/Button';
import { apiGet } from '@/hooks/useApiQuery';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { useIsOnline } from '@/hooks/useIsOnline';
import { useSnackbar } from '@/hooks/useSnackbar';
import { useExecutionActions } from '@/features/execution/hooks/useExecutionActions';
import { captureRequiredLocation } from '@/features/execution/lib/geolocation';
import { isPastScheduledEnd } from '@/features/execution/lib/isPastScheduledEnd';
import { SyncConfirmModal } from '@/features/execution/components/SyncConfirmModal';
import { PastTimeConfirmModal } from '@/features/execution/components/PastTimeConfirmModal';
import { CheckOutSummaryModal } from '@/features/execution/components/CheckOutSummaryModal';
import { CantDoSheet } from '@/features/field-events/components/CantDoSheet';
import { LateNoticeSheet } from '@/features/field-events/components/LateNoticeSheet';
import { formatCallLabel, type CallContact } from '@/features/day-plan/components/CallContactLink';
import { detailNavState } from '@/lib/detail-nav';
import { MoreActionsMenu } from './MoreActionsMenu';
import type { InspectorAppointmentDetailResponse } from '@/features/schedule/types';

const LOCATION_DENIED_MESSAGE =
  'Location is required to check in. Turn on location access and try again.';
const IN_PROGRESS_PHASES = ['IN_PROGRESS', 'FINISHING', 'SUBMITTING', 'ERROR'];

type Busy = 'idle' | 'locating' | 'checking-in' | 'checking-out';

function formatInstantTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-AU', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(new Date(iso));
}

/**
 * The minimum an execution target needs for the Check in/out + "More actions"
 * bar. Deliberately not the full appointment or day-plan stop: the bar derives
 * its phase from `useExecutionActions` (local IndexedDB state), never a server
 * status, so only identity, the service date/window (late-notice + past-end
 * gate) and the address (can't-do sheet) are required. `stopToActionTarget`
 * (day-plan) and `appointmentToActionTarget` (schedule) build it.
 */
export interface ExecutionActionTarget {
  id: string;
  appointmentCode: string;
  scheduledDate: string;
  propertyAddress: string;
  timeSlotStart: string;
  timeSlotEnd: string;
  publishedServiceStartAt?: string | null;
}

export function appointmentToActionTarget(appointment: {
  id: string;
  appointmentCode: string;
  scheduledDate: string;
  propertyAddress: string;
  timeSlotStart: string;
  timeSlotEnd: string;
  publishedServiceStartAt?: string | null;
}): ExecutionActionTarget {
  return {
    id: appointment.id,
    appointmentCode: appointment.appointmentCode,
    scheduledDate: appointment.scheduledDate,
    propertyAddress: appointment.propertyAddress,
    timeSlotStart: appointment.timeSlotStart,
    timeSlotEnd: appointment.timeSlotEnd,
    publishedServiceStartAt: appointment.publishedServiceStartAt,
  };
}

interface AppointmentActionBarProps {
  target: ExecutionActionTarget;
  /** Whether the target is dated today (gate for Check in / Running late). */
  isToday: boolean;
  /**
   * Optional primary contact. When it has a phone, a "Call …" item is shown in
   * the More-actions menu so the Next-inspection card stays lean (the call used
   * to be a standalone card row). Kept out of `ExecutionActionTarget`, which is
   * deliberately minimal and execution-only.
   */
  callContact?: CallContact | null;
}

/**
 * Check in / Check out primary button + "More actions" menu (Running late /
 * Can't do this job), extracted from the schedule card so the Today screen's
 * Next-inspection card reuses the exact F03-3 behaviour. Renders no wrapper
 * `<article>`/`<button>`; the host provides the row container.
 */
export function AppointmentActionBar({ target, isToday, callContact }: AppointmentActionBarProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const timeZone = useEffectiveTimezone();
  const isOnline = useIsOnline();
  const { showSuccess, showError, showInfo, showWarning } = useSnackbar();
  const actions = useExecutionActions(target.id);
  const [busy, setBusy] = useState<Busy>('idle');
  const [cantDoOpen, setCantDoOpen] = useState(false);
  const [lateOpen, setLateOpen] = useState(false);

  const phase = actions.state.phase;
  const inProgress = actions.isRestored && IN_PROGRESS_PHASES.includes(phase);
  const isDone = phase === 'DONE';
  const code = target.appointmentCode;
  const pastEnd = isPastScheduledEnd(target.scheduledDate, target.timeSlotEnd, timeZone);
  const showRunningLate = isToday && !inProgress && !isDone;

  const doCheckIn = async (location: Awaited<ReturnType<typeof captureRequiredLocation>>) => {
    try {
      const response = await actions.checkIn(location);
      if (!isOnline) {
        showInfo("You're offline. Check-in saved and will sync automatically.");
      } else if (response.outOfRadius) {
        // Persistent amber warning (stays until dismissed) so the inspector does not
        // miss that the check-in was accepted out of radius (O-16, option 1).
        showWarning(
          `You're ${Math.round(response.geolocationDistanceMeters ?? 0)} m from the property. Operations will see this check-in.`,
        );
      } else {
        showSuccess(`Checked in at ${formatInstantTime(response.startedAt, timeZone)}`);
      }
    } catch (err) {
      showError(err instanceof Error ? err.message : 'Unable to check in');
    }
  };

  const handleCheckIn = async () => {
    if (busy !== 'idle') return;
    setBusy('locating');
    let location;
    try {
      location = await captureRequiredLocation();
    } catch {
      setBusy('idle');
      showError(LOCATION_DENIED_MESSAGE);
      return;
    }
    setBusy('checking-in');
    await doCheckIn(location);
    setBusy('idle');
  };

  const handleCheckOut = async () => {
    if (busy !== 'idle') return;
    setBusy('checking-out');
    let hasSyncableApp = false;
    try {
      const detail = await queryClient.fetchQuery({
        queryKey: ['inspector', 'appointment', target.id],
        queryFn: () =>
          apiGet<{ data: InspectorAppointmentDetailResponse['data'] }>(
            `/v1/inspector/appointments/${target.id}`,
          ),
        staleTime: 30_000,
      });
      // #8 — the sync question fires when the job has an app in its "Apps" tab
      // (effective app credentials), not the agency-level inspectionAppLink.
      hasSyncableApp = (detail?.data?.apps?.length ?? 0) > 0;
    } catch {
      setBusy('idle');
      navigate(`/execution/${target.id}`);
      return;
    }
    try {
      const location = await captureRequiredLocation();
      // #15 — the card path shows a summary confirm first (a bare card check-out
      // would otherwise submit silently). The /execution wizard opts out: its
      // FinishingPanel already is the confirm screen.
      actions.requestCheckOut(
        location,
        { hasSyncableApp, isPastScheduledEnd: pastEnd },
        { confirmSummary: true },
      );
    } catch {
      showError(LOCATION_DENIED_MESSAGE);
    } finally {
      setBusy('idle');
    }
  };

  const primaryLabel =
    busy === 'locating'
      ? 'Getting your location…'
      : busy === 'checking-in'
        ? 'Checking in…'
        : busy === 'checking-out'
          ? 'Checking out…'
          : inProgress
            ? 'Check out'
            : 'Check in';

  const showPrimary = !isDone && actions.isRestored;
  // Only a genuinely FUTURE date blocks check-in. A past-date SCHEDULED job
  // (a future date is neither today nor past its end: !isToday && !pastEnd)
  // stays actionable so an overdue job can still be checked in/out — the backend
  // accepts a start/finish after the scheduled day (#13). `pastEnd` distinguishes
  // a past date from a future one, which `!isToday` alone cannot.
  const checkInDisabledFuture = !inProgress && !isToday && !pastEnd;

  // #17: a FUTURE job (before its inspection day) is view-only in the list — the
  // day-only actions (Check in, plus Running late / Can't do in the ⋮) are hidden
  // and replaced by a single "View details" affordance, in place of the old
  // action-less disabled green "Check in". A today or past-due (#13) job keeps its
  // Check in/out + menu. `checkInDisabledFuture` is true only for a future date
  // (inProgress is impossible there), so it reliably identifies this case.
  if (checkInDisabledFuture) {
    return (
      <div className="flex items-stretch gap-2 border-t border-border px-4 py-3">
        <Button
          variant="outlined"
          block
          className="min-h-touch"
          aria-label={`View details ${code}`}
          onClick={() => navigate(`/schedule/${target.id}`, { state: detailNavState('schedule') })}
          data-testid="card-view-details"
        >
          View details
        </Button>
      </div>
    );
  }

  return (
    <div className="flex items-stretch gap-2 border-t border-border px-4 py-3">
      {showPrimary && (
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Button
            variant={inProgress ? 'primary' : 'success'}
            block
            className="min-h-touch"
            disabled={busy !== 'idle'}
            loading={busy !== 'idle'}
            aria-label={`${inProgress ? 'Check out' : 'Check in'} ${code}`}
            onClick={inProgress ? handleCheckOut : handleCheckIn}
            data-testid="card-primary-action"
          >
            {primaryLabel}
          </Button>
        </div>
      )}

      <MoreActionsMenu label={code} triggerTestId="card-more-actions" triggerTourId="today-more-actions">
        {(close) => (
          <>
            {callContact?.phone && (
              <a
                role="menuitem"
                href={`tel:${callContact.phone}`}
                aria-label={formatCallLabel(callContact)}
                className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm text-foreground hover:bg-muted"
                onClick={close}
              >
                <Phone className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                {formatCallLabel(callContact)}
              </a>
            )}
            {showRunningLate && (
              <button
                type="button"
                role="menuitem"
                className="block w-full px-4 py-3 text-left text-sm text-foreground hover:bg-muted"
                onClick={() => {
                  close();
                  setLateOpen(true);
                }}
              >
                Running late
              </button>
            )}
            <button
              type="button"
              role="menuitem"
              className={cn(
                'block w-full px-4 py-3 text-left text-sm font-semibold text-destructive hover:bg-muted',
              )}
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

      {actions.confirmStep === 'SUMMARY' && (
        <CheckOutSummaryModal
          appointmentCode={code}
          propertyAddress={target.propertyAddress}
          timeSlotStart={target.timeSlotStart}
          timeSlotEnd={target.timeSlotEnd}
          onConfirm={actions.confirmSummary}
          onCancel={actions.cancelConfirm}
        />
      )}
      {actions.confirmStep === 'SYNC' && (
        <SyncConfirmModal onConfirm={actions.confirmSync} onCancel={actions.declineSync} />
      )}
      {actions.confirmStep === 'PAST_TIME' && (
        <PastTimeConfirmModal onConfirm={actions.confirmPastTime} onCancel={actions.cancelConfirm} />
      )}

      <CantDoSheet
        open={cantDoOpen}
        onOpenChange={setCantDoOpen}
        appointmentId={target.id}
        appointmentCode={code}
        propertyAddress={target.propertyAddress}
      />
      <LateNoticeSheet
        open={lateOpen}
        onOpenChange={setLateOpen}
        appointmentId={target.id}
        appointmentCode={code}
        propertyAddress={target.propertyAddress}
        timeSlotStart={target.timeSlotStart}
        timeSlotEnd={target.timeSlotEnd}
        publishedServiceStartAt={target.publishedServiceStartAt}
        tenantPhone={callContact?.phone}
      />
    </div>
  );
}
