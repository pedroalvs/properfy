import { useMemo } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { EmptyState } from '@/components/feedback/EmptyState';
import { AppointmentCard } from './AppointmentCard';
import type { InspectorAppointment } from '../types';
import type { HistoryItem } from '../hooks/useScheduleHistory';
import { parseScheduleDate } from '../lib/time-slot';

interface ScheduleHistoryListProps {
  items: HistoryItem[];
  /** When the history query last resolved (React Query `dataUpdatedAt`, ms). 0/undefined hides the line. */
  lastUpdatedAt?: number;
}

/** Relative "when did this data last load" label (#31); mirrors the Offers feed. */
function formatTimeAgo(timestamp: number): string {
  const seconds = Math.round((Date.now() - timestamp) / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}

function formatDateHeader(dateStr: string): string {
  const date = parseScheduleDate(dateStr);
  return date.toLocaleDateString('en-AU', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** AppointmentCard only reads display fields; contact/detail fields are stubbed. */
function toCardAppointment(item: HistoryItem): InspectorAppointment {
  return {
    id: item.id,
    appointmentCode: item.appointmentCode,
    propertyAddress: item.propertyAddress,
    suburb: item.suburb,
    scheduledDate: item.scheduledDate,
    timeSlotStart: item.timeSlotStart,
    timeSlotEnd: item.timeSlotEnd,
    status: item.status as InspectorAppointment['status'],
    rentalTenantConfirmation:
      item.rentalTenantConfirmationStatus as InspectorAppointment['rentalTenantConfirmation'],
    serviceTypeName: item.serviceTypeName,
    flowType: item.flowType,
    rentalTenantName: '',
    rentalTenantPhone: null,
    rentalTenantEmail: null,
    keyRequired: item.keyRequired,
    meetingLocation: item.meetingLocation,
    restrictions: null,
    // #2 presence-only badge flags, carried straight from the history contract.
    alerts: item.alerts,
    propertyLatitude: null,
    propertyLongitude: null,
    notes: null,
    rentalTenantNote: null,
    observation: null,
    customFields: [],
    agencyName: item.agencyName ?? undefined,
    apps: [],
  };
}

export function ScheduleHistoryList({ items, lastUpdatedAt }: ScheduleHistoryListProps) {
  const grouped = useMemo(() => {
    const map = new Map<string, HistoryItem[]>();
    for (const item of items) {
      const existing = map.get(item.scheduledDate) ?? [];
      existing.push(item);
      map.set(item.scheduledDate, existing);
    }
    return Array.from(map.entries()).sort(([a], [b]) => b.localeCompare(a));
  }, [items]);

  if (items.length === 0) {
    return (
      <div data-testid="history-empty">
        <EmptyState
          icon={CheckCircle2}
          title="No completed inspections"
          description="Inspections you finish will show up here."
        />
      </div>
    );
  }

  return (
    <div>
      {lastUpdatedAt ? (
        <p className="px-page-x pt-1 text-xs text-muted-foreground" data-testid="history-last-updated">
          Last updated {formatTimeAgo(lastUpdatedAt)}
        </p>
      ) : null}
      {grouped.map(([date, dateItems]) => (
        <div key={date}>
          <div
            data-testid="history-date-header"
            className="sticky top-0 z-10 bg-muted px-page-x py-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            {formatDateHeader(date)}
          </div>
          <div className="flex flex-col gap-3 px-page-x py-2">
            {dateItems.map((item) => (
              <AppointmentCard key={item.id} appointment={toCardAppointment(item)} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
