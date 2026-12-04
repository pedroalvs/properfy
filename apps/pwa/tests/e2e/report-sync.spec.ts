import { test, expect, type Page } from '@playwright/test';
import { API, stubJson } from './support/api';
import { loginAsInspector } from './support/auth';
import {
  APPOINTMENT_DETAIL,
  APPOINTMENT_ID,
  fixtureUuid,
  SCHEDULE_MONTH_EMPTY,
} from './support/fixtures';

/**
 * External report "awaiting sync" tracked state (#8 Onda D), PWA side:
 * - the Today line (`reportSyncPendingCount` on the month payload) → the list,
 * - the appointment-detail "Awaiting sync" banner + "Mark as synced" (DELETE).
 * The check-out "No → complete + flag" behaviour is covered in execution-finish.spec.ts.
 */

const OTHER_ID = fixtureUuid(201);

/**
 * `/v1/inspectors/me` with a base address AND `onboardingCompletedAt` set, so that
 * on `/today` neither the base-address banner nor the first-visit app tour (whose
 * overlay would intercept the Today-line click) appears.
 */
const INSPECTOR_ME_ONBOARDED = {
  data: {
    id: fixtureUuid(2),
    fullName: 'E2E Inspector',
    address: { street: '1 George St', suburb: 'Sydney', city: 'Sydney', state: 'NSW', postcode: '2000', country: 'AU' },
    baseLat: -33.8688197,
    baseLng: 151.2092955,
    baseGeocodedAt: '2026-01-01T00:00:00.000Z',
    onboardingCompletedAt: '2026-10-30T00:00:00.000Z',
  },
} as const;

/** Build the inspector awaiting-sync list body (inspectorReportSyncPendingResponseSchema). */
function reportSyncList() {
  return {
    data: {
      items: [
        {
          appointmentId: APPOINTMENT_ID,
          appointmentCode: 'INS-0042',
          propertyAddress: '123 E2E St',
          suburb: 'Sydney',
          declaredAt: '2026-03-19T23:00:00.000Z',
        },
        {
          appointmentId: OTHER_ID,
          appointmentCode: 'INS-0043',
          propertyAddress: '9 Second Ave',
          suburb: 'Newtown',
          declaredAt: '2026-03-19T22:00:00.000Z',
        },
      ],
    },
  };
}

test.describe('Report sync — Today line & awaiting-sync list', () => {
  test('shows the Today line when jobs await sync and links to the list', async ({ page }) => {
    await loginAsInspector(page);
    // Suppress the first-visit app tour (its overlay would intercept the click).
    await stubJson(page, '/v1/inspectors/me', INSPECTOR_ME_ONBOARDED);
    // Override the baseline month stub (last route wins) with a non-zero count.
    await stubJson(page, '/v1/inspector/schedule/month', {
      data: { ...SCHEDULE_MONTH_EMPTY, reportSyncPendingCount: 2 },
    });
    await stubJson(page, '/v1/inspector/report-sync-pending', reportSyncList());

    await page.goto('/today');

    const line = page.getByTestId('today-report-sync-line');
    await expect(line).toBeVisible();
    await expect(line).toContainText('2 reports awaiting sync');

    await line.click();
    await expect(page).toHaveURL(/\/report-sync$/);
    await expect(page.getByTestId('report-sync-count')).toContainText('2 reports awaiting sync');
    await expect(page.getByTestId(`report-sync-item-${APPOINTMENT_ID}`)).toBeVisible();
  });

  test('hides the Today line when nothing awaits sync', async ({ page }) => {
    await loginAsInspector(page);
    // Baseline month stub already has reportSyncPendingCount: 0.
    await page.goto('/today');
    await expect(page.getByTestId('today-overdue-line')).toHaveCount(0);
    await expect(page.getByTestId('today-report-sync-line')).toHaveCount(0);
  });
});

/** Register the detail GET so `reportSyncPending` toggles off after the DELETE. */
async function stubDetailWithToggle(page: Page): Promise<{ deleteCalls: () => number }> {
  let cleared = false;
  let deleteCallCount = 0;

  await page.route(
    (url) =>
      url.origin === API && url.pathname === `/v1/inspector/appointments/${APPOINTMENT_ID}`,
    (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            ...APPOINTMENT_DETAIL,
            status: 'DONE',
            reportSyncPending: cleared ? null : { declaredAt: '2026-03-19T23:00:00.000Z' },
          },
        }),
      }),
  );

  await page.route(
    (url) =>
      url.origin === API &&
      url.pathname === `/v1/inspector/appointments/${APPOINTMENT_ID}/report-sync-pending`,
    (route) => {
      if (route.request().method() === 'DELETE') {
        deleteCallCount += 1;
        cleared = true;
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data: { appointmentId: APPOINTMENT_ID, reportSyncPending: null } }),
        });
      }
      return route.fallback();
    },
  );

  return { deleteCalls: () => deleteCallCount };
}

test.describe('Report sync — appointment detail', () => {
  test('shows the awaiting-sync banner and clears it with "Mark as synced"', async ({ page }) => {
    await loginAsInspector(page);
    const { deleteCalls } = await stubDetailWithToggle(page);

    await page.goto(`/schedule/${APPOINTMENT_ID}`);

    const banner = page.getByTestId('report-sync-pending-banner');
    await expect(banner).toBeVisible();

    await page.getByTestId('report-sync-mark-synced').click();

    // DELETE fired and, after the detail refetch, the banner is gone.
    await expect.poll(() => deleteCalls()).toBe(1);
    await expect(page.getByTestId('report-sync-pending-banner')).toHaveCount(0);
  });
});
