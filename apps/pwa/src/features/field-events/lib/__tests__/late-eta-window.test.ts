import { describe, it, expect } from 'vitest';
import { isEtaWithinWindow } from '../late-eta-window';

// Pin to a non-Sydney zone label in the ISO so we prove the timeZone arg drives
// the comparison, not the host zone.
const TZ = 'Australia/Sydney';

describe('isEtaWithinWindow', () => {
  it('is inside when the ETA wall-clock time is before the window end', () => {
    // 09:40 Sydney vs window end 10:00 → inside.
    expect(isEtaWithinWindow('2026-11-03T09:40:00.000+11:00', '10:00', TZ)).toBe(true);
  });

  it('is inside when the ETA exactly equals the window end', () => {
    expect(isEtaWithinWindow('2026-11-03T10:00:00.000+11:00', '10:00', TZ)).toBe(true);
  });

  it('is outside when the ETA wall-clock time is after the window end', () => {
    // 10:20 Sydney vs window end 10:00 → outside.
    expect(isEtaWithinWindow('2026-11-03T10:20:00.000+11:00', '10:00', TZ)).toBe(false);
  });

  it('evaluates the ETA in the given timezone, not the host zone', () => {
    // The same instant is 11:30 in Sydney but 00:30 in London; window end 12:00.
    const instant = '2026-11-03T00:30:00.000Z';
    expect(isEtaWithinWindow(instant, '12:00', 'Australia/Sydney')).toBe(true);
    expect(isEtaWithinWindow(instant, '12:00', 'Europe/London')).toBe(true);
    // In Sydney it is 11:30, so a 10:00 end is already outside.
    expect(isEtaWithinWindow(instant, '10:00', 'Australia/Sydney')).toBe(false);
  });
});
