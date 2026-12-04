import { describe, it, expect } from 'vitest';
import { formatElapsed } from './elapsed';

describe('formatElapsed', () => {
  it('shows "Just now" under a minute and clamps negatives', () => {
    expect(formatElapsed(0)).toBe('Just now');
    expect(formatElapsed(0.4)).toBe('Just now');
    expect(formatElapsed(-10)).toBe('Just now');
  });

  it('shows whole minutes under an hour', () => {
    expect(formatElapsed(1)).toBe('1m');
    expect(formatElapsed(59)).toBe('59m');
    expect(formatElapsed(45.9)).toBe('45m');
  });

  it('shows hours and minutes under a day, dropping zero minutes', () => {
    expect(formatElapsed(60)).toBe('1h');
    expect(formatElapsed(125)).toBe('2h 5m');
    expect(formatElapsed(120)).toBe('2h');
  });

  it('shows days and hours past a day, dropping zero hours', () => {
    expect(formatElapsed(1440)).toBe('1d');
    expect(formatElapsed(1440 + 60 * 3)).toBe('1d 3h');
    expect(formatElapsed(1440 * 2 + 90)).toBe('2d 1h');
  });

  it('handles non-finite input as zero', () => {
    expect(formatElapsed(Number.NaN)).toBe('Just now');
    expect(formatElapsed(Number.POSITIVE_INFINITY)).toBe('Just now');
  });
});
