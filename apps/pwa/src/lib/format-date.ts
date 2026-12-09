/**
 * Date/time display formatting for the inspector app.
 *
 * The formatters live in `@properfy/shared` so the inspector, the agency web app
 * and the rental tenant read identical strings for the same appointment. They
 * are re-exported here so consumers keep one import path.
 *
 * Pick the one matching the KIND of value you hold; none of them guess:
 *
 *   formatCivilDate        a calendar day (`scheduledDate`, `periodStart`,
 *                          `serviceDate`) as dd/mm/yyyy — carries no timezone
 *   formatCivilDayLabel    the same calendar day as a `Mon 21 Dec` day label —
 *                          carries no timezone (the offers day-label format)
 *   formatWallTime*        a local clock reading (`timeSlotStart`) — no timezone
 *   formatInstantDate      the day an instant falls on (`effectiveAt`) —
 *                          resolved in the platform timezone
 *   formatInstantDateTime  an instant with its time of day
 *   formatInstantTime      the time of day an instant falls on (day-plan ETAs)
 *
 * Passing an instant to `formatCivilDate` reads its UTC day, which in Sydney is
 * the PREVIOUS day for roughly ten hours out of every day.
 */
export {
  formatCivilDate,
  formatCivilDayLabel,
  formatWallTime,
  formatWallTimeRange,
  formatWallTimeWindow,
  formatInstantDate,
  formatInstantDateTime,
  formatInstantTime,
} from '@properfy/shared';
