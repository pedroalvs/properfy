import { AlertCircle, ChevronDown } from 'lucide-react';
import { AppointmentCard } from './AppointmentCard';
import type { InspectorAppointment } from '../types';

interface OverdueJobsAccordionProps {
  appointments: InspectorAppointment[];
  today: string;
}

/**
 * Overdue ("incomplete from previous days") jobs, grouped and **collapsed by
 * default** so they no longer push today's work down the screen (#16). The
 * amber header keeps the count visible; the inspector expands to see the cards.
 * Native `<details>`/`<summary>` for built-in keyboard + screen-reader toggling;
 * the default disclosure marker is hidden in favour of a chevron.
 */
export function OverdueJobsAccordion({ appointments, today }: OverdueJobsAccordionProps) {
  if (appointments.length === 0) return null;

  const count = appointments.length;

  return (
    <details
      className="group rounded-card border border-pill-amber-foreground/20 bg-pill-amber/40 p-4 [&::-webkit-details-marker]:hidden"
      data-testid="overdue-accordion"
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-pill-amber-foreground [&::-webkit-details-marker]:hidden">
        <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="flex-1">
          {count} incomplete {count === 1 ? 'job' : 'jobs'} from previous days
        </span>
        <ChevronDown
          className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="mt-3 flex flex-col gap-2">
        {appointments.map((apt) => (
          <AppointmentCard key={apt.id} appointment={apt} today={today} />
        ))}
      </div>
    </details>
  );
}
