import { memo, useId } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ClockAlert } from 'lucide-react';
import { cn } from '@properfy/frontend-standards';
import { AppointmentStatus, todayInTzDateString } from '@properfy/shared';
import { useEffectiveTimezone } from '@/hooks/useEffectiveTimezone';
import { Badge } from '@/components/ui/Badge';
import { AlertBadges } from '@/components/ui/AlertBadges';
import { RentalTenantConfirmationBadge } from './RentalTenantConfirmationBadge';
import { AppointmentCardActions } from './AppointmentCardActions';
import { FLOW_TYPE_MAP, PILL_TONE_CLASS } from '@/lib/status-colors';
import { SyncStatusChip } from '@/features/execution/components/SyncStatusChip';
import { detailNavState } from '@/lib/detail-nav';
import type { InspectorAppointment } from '../types';
import { formatTimeWindow, isScheduleRisk } from '../lib/time-slot';

interface AppointmentCardProps {
  appointment: InspectorAppointment;
  /** Sydney civil date (YYYY-MM-DD) from the schedule payload; computed locally when absent. */
  today?: string;
}

/** The civil day after `dateStr` (YYYY-MM-DD), computed UTC-anchored so it is DST-safe. */
function nextCivilDay(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Amber "Unconfirmed" flag for a routine job the inspector has accepted but whose
 * rental tenant has not confirmed, on the inspection day (T-0) OR the day before
 * (T-1). These are exactly the jobs the daily sweep auto-rejects if still
 * unconfirmed, so the inspector must see the risk rather than find the job gone.
 */
function isT1Warning(appointment: InspectorAppointment, today: string): boolean {
  if (!isScheduleRisk(appointment)) return false;
  return appointment.scheduledDate === today || appointment.scheduledDate === nextCivilDay(today);
}

function getStatusAccent(status: AppointmentStatus): string {
  switch (status) {
    case AppointmentStatus.SCHEDULED:
      return 'border-l-primary';
    case AppointmentStatus.DONE:
      return 'border-l-text-muted';
    case AppointmentStatus.CANCELLED:
    case AppointmentStatus.REJECTED:
      return 'border-l-error';
    default:
      return 'border-l-border';
  }
}

export const AppointmentCard = memo(function AppointmentCard({ appointment, today }: AppointmentCardProps) {
  const navigate = useNavigate();
  const timeZone = useEffectiveTimezone();
  const effectiveToday = today ?? todayInTzDateString(timeZone);
  const showT1Warning = isT1Warning(appointment, effectiveToday);
  const flowStyle = FLOW_TYPE_MAP[appointment.flowType];
  const accentClass = getStatusAccent(appointment.status);
  const isDone = appointment.status === AppointmentStatus.DONE;
  const isCancelled =
    appointment.status === AppointmentStatus.CANCELLED ||
    appointment.status === AppointmentStatus.REJECTED;
  const isScheduled = appointment.status === AppointmentStatus.SCHEDULED;
  const isToday = appointment.scheduledDate === effectiveToday;
  const titleId = useId();

  const fullAddress = [appointment.propertyAddress, appointment.suburb]
    .filter(Boolean)
    .join(', ');

  return (
    // An <article> wrapper (not a <button>) so the action bar's buttons are not
    // nested inside a button. The main area stays a single navigation control.
    <article
      aria-labelledby={titleId}
      className={cn(
        'w-full overflow-hidden rounded-card border border-l-4 border-border bg-card shadow-sm transition-shadow hover:shadow-md',
        accentClass,
        (isDone || isCancelled) && 'opacity-60',
      )}
    >
      <button
        type="button"
        onClick={() => navigate(`/schedule/${appointment.id}`, { state: detailNavState('schedule') })}
        className="block w-full text-left"
        data-testid={`appointment-card-${appointment.id}`}
      >
      {/* Time + warnings header */}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-border bg-muted px-4 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="shrink-0 text-sm font-bold text-foreground">
            {formatTimeWindow(appointment.timeSlotStart, appointment.timeSlotEnd)}
          </span>
          {/*
            "Past date", not "Overdue": for the inspector this flag means the
            inspection day has passed and the job is still not done. The platform's
            "Overdue" now names a different rule (created more than OVERDUE_AGE_DAYS
            ago, regardless of date) used by the web badge and the auto-cancel sweep.
            The schedule endpoint computes this one itself — see the note on
            `inspectorScheduleMonthItemSchema` in packages/shared/src/schemas/responses.ts.
          */}
          {appointment.isOverdue && (
            <Badge tone="red" className="shrink-0" data-testid="overdue-badge">
              <ClockAlert className="h-3.5 w-3.5" aria-hidden="true" />
              Past date
            </Badge>
          )}
          {showT1Warning && !appointment.isOverdue && (
            <Badge tone="amber" className="shrink-0" data-testid="t1-warning" aria-label="Tenant not confirmed">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Unconfirmed
            </Badge>
          )}
          <SyncStatusChip appointmentId={appointment.id} className="shrink-0" />
        </div>
        <RentalTenantConfirmationBadge status={appointment.rentalTenantConfirmation} />
      </div>

      <div className="px-4 py-3">
        {/* Service type + flow */}
        <div className="flex items-center gap-2">
          <span
            className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-bold text-primary"
            data-testid="appointment-code"
          >
            {appointment.appointmentCode}
          </span>
          {/*
            Wraps to at most two lines (#18) instead of ellipsizing, so a long
            service type stays readable. The row carries a code chip and a flow
            chip, both shrink-0; min-w-0 lets the title shrink/wrap first so the
            chips are never pushed past the card's overflow-hidden edge.
          */}
          <span id={titleId} className="min-w-0 flex-1 line-clamp-2 text-sm font-bold text-foreground">
            {appointment.serviceTypeName}
          </span>
          <span
            className={cn(
              'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold',
              PILL_TONE_CLASS[flowStyle.tone],
            )}
          >
            {flowStyle.label}
          </span>
        </div>

        {/* Agency name */}
        {appointment.agencyName && (
          <p className="mt-0.5 text-xs text-muted-foreground" data-testid="agency-name">{appointment.agencyName}</p>
        )}

        {/* Address */}
        <p className="mt-1.5 text-sm leading-5 text-muted-foreground">{fullAddress}</p>

        {/* D-#2 presence-only alert badges (maintenance / key required / key location /
            restrictions), distinguishable by icon + shape + colour. Driven by the
            schedule contract's `alerts`; `keyRequired` lives here now (it mirrors the
            top-level field). Absent alerts (detail-mapped appointment) → nothing. */}
        <AlertBadges alerts={appointment.alerts ?? {}} className="mt-2" />
      </div>
      </button>

      {isScheduled && <AppointmentCardActions appointment={appointment} isToday={isToday} />}
    </article>
  );
});
