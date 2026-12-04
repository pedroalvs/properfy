import type { ComponentType, SVGProps } from 'react';
import { Wrench, KeyRound, MapPin, CalendarClock } from 'lucide-react';
import { cn } from '@properfy/frontend-standards';

/**
 * Presence-only alert flags shown on the job cards (D-#2). All reuse existing data
 * (F10 issues, `key_required`, `key_location`, scheduling restrictions) — see
 * `dayPlanStopSchema.alerts`. Every field is optional so a card whose contract
 * carries only some of them (e.g. the schedule list card) can pass what it has.
 */
export interface AlertFlags {
  /** A non-deleted F10 property issue is linked to this appointment (maintenance). */
  hasOpenIssue?: boolean;
  /** The job needs keys. */
  keyRequired?: boolean;
  /** A key-location note is present (presence only — the note text is never shown). */
  hasKeyLocation?: boolean;
  /** The appointment has scheduling restrictions (presence only — text never shown). */
  hasRestrictions?: boolean;
}

/**
 * WCAG 1.4.1 (use of colour): every badge is told apart by THREE redundant
 * channels — a distinct icon, a distinct visible text label, and a distinct shape
 * (the severity "maintenance issue" badge is a filled red pill; the informational
 * badges are bordered squares) — never by colour alone. Icons are `aria-hidden`;
 * the visible label is the accessible name. Restriction / key-location detail is
 * NEVER rendered: these are presence-only signals.
 */
interface BadgeSpec {
  key: keyof AlertFlags;
  testId: string;
  label: string;
  Icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** Shape + colour: a filled pill for the severity signal, bordered squares for info. */
  className: string;
}

const BASE_BADGE =
  'inline-flex items-center gap-[5px] whitespace-nowrap px-[11px] h-[26px] text-[12.5px] font-bold';

const BADGES: readonly BadgeSpec[] = [
  {
    key: 'hasOpenIssue',
    testId: 'alert-badge-issue',
    label: 'Maintenance issue',
    Icon: Wrench,
    // Severity signal: filled pill (distinct SHAPE) + red (distinct COLOUR).
    className: 'rounded-full bg-pill-red text-pill-red-foreground',
  },
  {
    key: 'keyRequired',
    testId: 'alert-badge-key-required',
    label: 'Key required',
    Icon: KeyRound,
    // Informational: bordered square (distinct SHAPE) + amber.
    className: 'rounded-md border border-border bg-pill-amber text-pill-amber-foreground',
  },
  {
    key: 'hasKeyLocation',
    testId: 'alert-badge-key-location',
    label: 'Key location',
    Icon: MapPin,
    className: 'rounded-md border border-border bg-pill-blue text-pill-blue-foreground',
  },
  {
    key: 'hasRestrictions',
    testId: 'alert-badge-restrictions',
    label: 'Access restrictions',
    Icon: CalendarClock,
    className: 'rounded-md border border-border bg-pill-gray text-pill-gray-foreground',
  },
];

export interface AlertBadgesProps {
  alerts: AlertFlags;
  className?: string;
}

/**
 * Renders the set of on-card alert badges for the flags that are `true`, in a
 * stable order (maintenance first). Renders nothing when no flag is set, so a
 * card never shows an empty badge row.
 */
export function AlertBadges({ alerts, className }: AlertBadgesProps) {
  const active = BADGES.filter((badge) => alerts[badge.key]);
  if (active.length === 0) return null;

  return (
    <div className={cn('flex flex-wrap items-center gap-1.5', className)}>
      {active.map(({ testId, label, Icon, className: badgeClassName }) => (
        <span key={testId} data-testid={testId} className={cn(BASE_BADGE, badgeClassName)}>
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {label}
        </span>
      ))}
    </div>
  );
}
