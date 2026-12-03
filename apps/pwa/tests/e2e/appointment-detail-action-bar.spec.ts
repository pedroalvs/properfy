import { test, expect, type Page } from '@playwright/test';
import { stubJson } from './support/api';
import { loginAsInspector } from './support/auth';
import { skipOnWide } from './support/projects';
import {
  APPOINTMENT_DETAIL,
  APPOINTMENT_ID,
  PROPERTY_FILES_EMPTY,
  PROPERTY_ISSUES_EMPTY,
} from './support/fixtures';

const FILES_PATH = '/v1/property-files';
const ISSUES_PATH = '/v1/property-issues';

// A notched phone: the home-indicator inset the fixed bar and the page reserve must
// both account for. tokens.css documents this exact override as the emulation hook.
const SAFE_AREA_BOTTOM_PX = 34;

// The bar is TALLEST with the "Available on inspection day" sublabel (future date,
// button disabled) — the worst case the bottom reserve has to clear. A real past
// date would hide the sublabel and make the bar shorter.
const FUTURE_SCHEDULED_DATE = '2099-01-15';

/**
 * C2 #7 — the appointment detail's primary action bar is `fixed` above the bottom
 * nav on phone, so the page must reserve enough bottom space that the LAST in-flow
 * interactive control (PropertyFilesSection's "Report issue") is fully visible and
 * tappable at maximum scroll, never hidden behind the opaque bar. jsdom cannot
 * measure layout, which is why this slipped — so this is a real-browser geometry
 * proof on the two phone projects (the tablet path uses a sticky in-flow bar).
 */
async function openDetailOnNotchedPhone(page: Page): Promise<void> {
  await loginAsInspector(page);
  await stubJson(page, `/v1/inspector/appointments/${APPOINTMENT_ID}`, {
    data: { ...APPOINTMENT_DETAIL, scheduledDate: FUTURE_SCHEDULED_DATE },
  });
  await stubJson(page, FILES_PATH, { data: PROPERTY_FILES_EMPTY });
  await stubJson(page, ISSUES_PATH, { data: PROPERTY_ISSUES_EMPTY });

  // A short viewport guarantees the page scrolls, so "at max scroll" is a real
  // condition and the assertion cannot pass vacuously on a page that never scrolls.
  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto(`/schedule/${APPOINTMENT_ID}`);
  await expect(page.getByTestId('property-files-section')).toBeVisible();
  await expect(page.getByTestId('detail-action-bar')).toBeVisible();

  // Emulate the home-indicator inset (0 on a headless desktop browser otherwise).
  await page.evaluate((inset) => {
    document.documentElement.style.setProperty('--safe-area-bottom', `${inset}px`);
  }, SAFE_AREA_BOTTOM_PX);
}

test.describe('Appointment detail — fixed action bar clearance (C2 #7)', () => {
  test('the last interactive control clears the fixed bar at maximum scroll', async ({ page }) => {
    skipOnWide('the fixed bottom action bar is phone-only; the tablet path uses a sticky in-flow bar');

    await openDetailOnNotchedPhone(page);

    // Scroll to the very bottom, then settle a frame so layout is final.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));

    const geom = await page.evaluate(() => {
      const bar = document.querySelector('[data-testid="detail-action-bar"]')!.getBoundingClientRect();
      const btn = document.querySelector('[data-testid="report-issue-button"]')!.getBoundingClientRect();
      const cx = btn.left + btn.width / 2;
      const cy = btn.top + btn.height / 2;
      const hit = document.elementFromPoint(cx, cy) as HTMLElement | null;
      return {
        innerHeight: window.innerHeight,
        scrollable: document.documentElement.scrollHeight > window.innerHeight,
        barTop: bar.top,
        btnTop: btn.top,
        btnBottom: btn.bottom,
        // The testid of whatever actually sits under the button's visual centre.
        hitTestId: hit?.closest('[data-testid]')?.getAttribute('data-testid') ?? null,
      };
    });

    // Non-vacuous: the page genuinely scrolls, so max scroll is a real position.
    expect(geom.scrollable).toBe(true);
    // The control is within the viewport...
    expect(geom.btnTop).toBeGreaterThanOrEqual(0);
    expect(geom.btnBottom).toBeLessThanOrEqual(geom.innerHeight);
    // ...and fully above the opaque action bar (not hidden behind it).
    expect(geom.btnBottom).toBeLessThanOrEqual(geom.barTop + 1);
    // ...and a tap at its centre lands on the control itself, not the bar.
    expect(geom.hitTestId).toBe('report-issue-button');
  });
});
