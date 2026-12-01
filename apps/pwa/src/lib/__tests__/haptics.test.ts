import { vibrateTap } from '../haptics';

describe('vibrateTap', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    // Remove any stub we added to navigator.
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
  });

  it('calls navigator.vibrate when the API exists (Android/Chromium)', () => {
    const vibrate = vi.fn();
    (navigator as unknown as { vibrate: unknown }).vibrate = vibrate;
    vibrateTap();
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith(30);
  });

  it('is a no-op when the Vibration API is absent (iOS Safari)', () => {
    delete (navigator as unknown as { vibrate?: unknown }).vibrate;
    expect(() => vibrateTap()).not.toThrow();
  });

  it('swallows an engine error from navigator.vibrate', () => {
    (navigator as unknown as { vibrate: unknown }).vibrate = vi.fn(() => {
      throw new Error('not allowed outside a user gesture');
    });
    expect(() => vibrateTap()).not.toThrow();
  });
});
