import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { classifyOfferExpiry, platformTodayDateStr } from './offer-availability';

// Pin the process clock away from Sydney: the helper must resolve the platform
// (Sydney) civil date regardless of the server timezone (#22 — the UTC bug).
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

  it('resolves today in Sydney, not UTC / the server zone', () => {
    expect(platformTodayDateStr(afterSydneyMidnight)).toBe('2026-03-21');
  });

  it('treats the Sydney civil day as today even while UTC is still yesterday', () => {
    // The offer dated for the Sydney "today" must stay OK, not read as past (the bug).
    expect(classifyOfferExpiry(new Date('2026-03-21'), afterSydneyMidnight)).toBe('OK');
    // A UTC-"today" / Sydney-"yesterday" offer is past.
    expect(classifyOfferExpiry(new Date('2026-03-20'), afterSydneyMidnight)).toBe('DATE_PAST');
  });

  it('flags a past civil date and keeps today/future open', () => {
    const now = new Date('2026-03-20T04:00:00Z'); // Sydney 2026-03-20 15:00
    expect(classifyOfferExpiry(new Date('2026-03-19'), now)).toBe('DATE_PAST');
    expect(classifyOfferExpiry(new Date('2026-03-20'), now)).toBe('OK');
    expect(classifyOfferExpiry(new Date('2026-03-25'), now)).toBe('OK');
  });
});
