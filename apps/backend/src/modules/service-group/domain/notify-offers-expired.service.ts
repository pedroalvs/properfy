/**
 * Office-facing alert for the opt-in stale-offer cleanup sweep (C8 #22/#25).
 *
 * The sweep hides marketplace offers whose Sydney date/window has elapsed
 * unaccepted. When it hides at least one, it tells the operational team through
 * this port — a digest, not one email per offer — so the office knows work fell
 * off the marketplace and can re-offer it. It never touches the appointment.
 */
export interface NotifyOffersExpiredInput {
  /** How many PUBLISHED offers this run hid (always ≥ 1 — no email is sent for zero). */
  expiredCount: number;
  /** Civil date the sweep ran on, in the platform timezone (Sydney), `YYYY-MM-DD`. */
  sweepDate: string;
}

export interface INotifyOffersExpiredService {
  notify(input: NotifyOffersExpiredInput): Promise<void>;
}
