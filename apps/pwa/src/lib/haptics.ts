/**
 * A short haptic tap to confirm a field action (check-in / check-out), #34.
 *
 * Progressive enhancement: `navigator.vibrate` is Android/Chromium-only — iOS
 * Safari has no Vibration API — so this is a no-op there and anywhere the API is
 * absent. Never throws; callers fire it and ignore the result.
 */
export function vibrateTap(): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(30);
    } catch {
      // Some engines throw if called outside a user gesture; feedback is
      // optional, so swallow it.
    }
  }
}
