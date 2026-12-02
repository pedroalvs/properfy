/** Minutes-of-day for a wall-clock `HH:mm` string (e.g. "09:30" → 570). */
function minutesOfDay(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/**
 * True when the new ETA still falls within the booked window — i.e. the ETA's
 * wall-clock time (in the agency/effective timezone) is at or before the window
 * end. Both are compared as minutes-of-day; a running-late ETA is same-day near
 * the window, so midnight wrap-around is not a concern here.
 *
 * Drives the window-aware running-late SMS copy (C6 #12): inside → reassuring
 * ("still by {end}"), outside → apologetic ("now around {eta}").
 */
export function isEtaWithinWindow(etaIso: string, windowEnd: string, timeZone: string): boolean {
  const etaHhmm = new Intl.DateTimeFormat('en-AU', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone,
  }).format(new Date(etaIso));
  return minutesOfDay(etaHhmm) <= minutesOfDay(windowEnd);
}
