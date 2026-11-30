import { PLATFORM_TIMEZONE } from '@properfy/shared';
import { formatDate, startOfPlatformToday } from '../../../shared/domain/timezone-date';

/**
 * Whether a published marketplace offer's date/window has passed, evaluated in
 * the **platform timezone** (Sydney) — never the DB server clock / UTC.
 *
 * `OK` = still open; `DATE_PAST` = a previous civil date; `WINDOW_PAST` = today
 * but the time window's end is already behind the current Sydney wall time (the
 * same-day end-of-window cut-off).
 */
export type OfferExpiry = 'OK' | 'DATE_PAST' | 'WINDOW_PAST';

// Strict HH:mm-HH:mm (valid hour/minute ranges), mirroring the repo's SQL guard so
// the helper and the query agree on which windows are well-formed.
const TIME_WINDOW_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]-([01][0-9]|2[0-4]):[0-5][0-9]$/;

/** Current wall-clock `HH:mm` in `timeZone` for the given instant (injectable for tests). */
export function wallTimeHHmmInTz(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour}:${minute}`;
}

/** Today's civil date (YYYY-MM-DD) in the platform timezone, as the SQL `::date` bind. */
export function platformTodayDateStr(now: Date = new Date()): string {
  return formatDate(startOfPlatformToday(now));
}

/** Current `HH:mm` in the platform timezone, as the SQL `::time` bind for the window guard. */
export function platformNowTimeHHmm(now: Date = new Date()): string {
  return wallTimeHHmmInTz(now, PLATFORM_TIMEZONE);
}

/**
 * Classifies an offer's availability. `scheduledDate` is a Prisma `@db.Date`
 * (UTC-midnight of the Sydney civil date), so `formatDate` reads its civil day.
 * A malformed `time_window` fails **open** (`OK`) so bad data never hides an
 * offer the SQL guard would also leave visible.
 */
export function classifyOfferExpiry(
  scheduledDate: Date,
  timeWindow: string,
  now: Date = new Date(),
): OfferExpiry {
  const today = platformTodayDateStr(now);
  const scheduled = formatDate(scheduledDate);

  if (scheduled < today) return 'DATE_PAST';
  if (scheduled > today) return 'OK';

  // Use the regex only as a well-formed guard, then read the FULL end `HH:mm` by
  // splitting — the strict regex's groups capture the hour alone, so reading a group
  // here would drop the minutes and disagree with the SQL's `split_part(...,'-',2)`.
  if (!TIME_WINDOW_RE.test(timeWindow)) return 'OK';
  const windowEnd = timeWindow.split('-')[1]!;
  return windowEnd < platformNowTimeHHmm(now) ? 'WINDOW_PAST' : 'OK';
}
