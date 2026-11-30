import { formatDate, startOfPlatformToday } from '../../../shared/domain/timezone-date';

/**
 * Whether a published marketplace offer's scheduled date has passed, evaluated in
 * the **platform timezone** (Sydney) — never the DB server clock / UTC.
 *
 * `OK` = today or later; `DATE_PAST` = a previous civil date.
 *
 * (Scope note, #22: this intentionally does NOT flag a *today* offer whose time
 * window has already ended — a same-day offer stays acceptable all day, matching
 * the current list behaviour and the early-access tests. A same-day end-of-window
 * cut-off is a deferred product decision.)
 */
export type OfferExpiry = 'OK' | 'DATE_PAST';

/** Today's civil date (YYYY-MM-DD) in the platform timezone, as the SQL `::date` bind. */
export function platformTodayDateStr(now: Date = new Date()): string {
  return formatDate(startOfPlatformToday(now));
}

/**
 * Classifies an offer's date availability. `scheduledDate` is a Prisma `@db.Date`
 * (UTC-midnight of the Sydney civil date), so `formatDate` reads its civil day and
 * the comparison is a civil-date string compare against Sydney's "today".
 */
export function classifyOfferExpiry(scheduledDate: Date, now: Date = new Date()): OfferExpiry {
  return formatDate(scheduledDate) < platformTodayDateStr(now) ? 'DATE_PAST' : 'OK';
}
