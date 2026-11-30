import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  classifyOfferExpiry,
  platformTodayDateStr,
  platformNowTimeHHmm,
} from './offer-availability';

// Pin the process clock away from Sydney: the helpers must resolve the platform
// (Sydney) civil date/time regardless of the server timezone (#22 — the UTC bug).
const originalTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'America/Los_Angeles';
});
afterAll(() => {
  process.env.TZ = originalTz;
});

describe('offer-availability (platform timezone)', () => {
  // 2026-03-20 is AEDT (UTC+11) in Sydney.
  // 20:00Z = 2026-03-21 07:00 Sydney (Sydney has rolled over, UTC has not).
  const afterSydneyMidnight = new Date('2026-03-20T20:00:00Z');
  // 04:00Z = 2026-03-20 15:00 Sydney (same civil day both zones, afternoon in Sydney).
  const sydneyAfternoon = new Date('2026-03-20T04:00:00Z');

  it('resolves today and now in Sydney, not UTC / the server zone', () => {
    expect(platformTodayDateStr(afterSydneyMidnight)).toBe('2026-03-21');
    expect(platformNowTimeHHmm(sydneyAfternoon)).toBe('15:00');
  });

  it('treats the Sydney civil day as today even while UTC is still yesterday', () => {
    expect(classifyOfferExpiry(new Date('2026-03-21'), '08:00-12:00', afterSydneyMidnight)).not.toBe('DATE_PAST');
    expect(classifyOfferExpiry(new Date('2026-03-20'), '08:00-12:00', afterSydneyMidnight)).toBe('DATE_PAST');
  });

  it('flags a past civil date', () => {
    expect(classifyOfferExpiry(new Date('2026-03-19'), '08:00-12:00', sydneyAfternoon)).toBe('DATE_PAST');
  });

  it('keeps a future civil date open', () => {
    expect(classifyOfferExpiry(new Date('2026-03-25'), '08:00-12:00', sydneyAfternoon)).toBe('OK');
  });

  it("flags today's offer once its window end has passed in Sydney", () => {
    // 15:00 Sydney now; window ends 12:00 → passed.
    expect(classifyOfferExpiry(new Date('2026-03-20'), '08:00-12:00', sydneyAfternoon)).toBe('WINDOW_PAST');
  });

  it("keeps today's offer open while its window end is still ahead", () => {
    // 15:00 Sydney now; window ends 18:00 → ahead.
    expect(classifyOfferExpiry(new Date('2026-03-20'), '16:00-18:00', sydneyAfternoon)).toBe('OK');
  });

  it('compares the full HH:mm end, not just the hour (minutes matter)', () => {
    const sydney1710 = new Date('2026-03-20T06:10:00Z'); // Sydney 17:10 (AEDT)
    // Ends 17:30, now 17:10 → still open (would wrongly read WINDOW_PAST if only the hour compared).
    expect(classifyOfferExpiry(new Date('2026-03-20'), '08:00-17:30', sydney1710)).toBe('OK');
    // Ends 17:00, now 17:10 → passed.
    expect(classifyOfferExpiry(new Date('2026-03-20'), '08:00-17:00', sydney1710)).toBe('WINDOW_PAST');
  });

  it('fails open on a malformed time window (never hides on bad data)', () => {
    expect(classifyOfferExpiry(new Date('2026-03-20'), 'all day', sydneyAfternoon)).toBe('OK');
    expect(classifyOfferExpiry(new Date('2026-03-20'), '', sydneyAfternoon)).toBe('OK');
  });
});
