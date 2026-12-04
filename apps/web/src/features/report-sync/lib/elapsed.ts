const MINUTES_PER_HOUR = 60;
const MINUTES_PER_DAY = 60 * 24;

/**
 * Human label for `elapsedMinutes` — whole minutes a job has been awaiting
 * external report sync (server-computed at read time). Deterministic and
 * locale-independent: "Just now" (< 1 min), "Nm", "Xh Ym" (hours drop the
 * minutes when zero), "Xd Yh" past a day. Negative/invalid values clamp to 0.
 */
export function formatElapsed(minutes: number): string {
  const total = Number.isFinite(minutes) && minutes > 0 ? Math.floor(minutes) : 0;

  if (total < 1) return 'Just now';
  if (total < MINUTES_PER_HOUR) return `${total}m`;

  if (total < MINUTES_PER_DAY) {
    const hours = Math.floor(total / MINUTES_PER_HOUR);
    const mins = total % MINUTES_PER_HOUR;
    return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
  }

  const days = Math.floor(total / MINUTES_PER_DAY);
  const hours = Math.floor((total % MINUTES_PER_DAY) / MINUTES_PER_HOUR);
  return hours === 0 ? `${days}d` : `${days}d ${hours}h`;
}
