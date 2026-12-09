import { test, expect, type Page } from '@playwright/test';
import { stubJson } from './support/api';
import { loginAsInspector } from './support/auth';
import { INSPECTOR_ME, INSPECTOR_PROFILE_TOUR_DONE } from './support/fixtures';

/**
 * Notifications-as-a-modal feature. The Announcements inbox is no longer a page — a
 * bell in every header opens an app-wide modal, and when there are unread notices the
 * app auto-opens it once on launch. Covered end-to-end here; the component/state logic
 * is unit-tested in `features/announcements`.
 */

// Valid UUIDs — NoticeDetailView validates the id before querying (CSPT guard).
const N1_ID = '11111111-1111-4111-8111-111111111111';
const N2_ID = '22222222-2222-4222-8222-222222222222';

const N1 = {
  id: N1_ID,
  title: 'Road closure',
  body: 'Pacific Hwy closed northbound until Friday.',
  critical: true,
  publishedAt: '2026-11-09T22:30:00.000Z',
  readAt: null as string | null,
};
const N2 = {
  id: N2_ID,
  title: 'New payout schedule',
  body: 'Payouts now run weekly.',
  critical: false,
  publishedAt: '2026-11-08T22:30:00.000Z',
  readAt: '2026-11-09T00:00:00.000Z',
};

const NOTICES_PAGE = {
  data: [N1, N2],
  pagination: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
};

async function stubNotices(page: Page, unreadCount: number): Promise<void> {
  await stubJson(page, '/v1/inspectors/me/notices', NOTICES_PAGE);
  await stubJson(page, `/v1/inspectors/me/notices/${N1_ID}`, { data: N1 });
  await stubJson(page, '/v1/inspectors/me/notices/unread-count', { data: { count: unreadCount } });
  // Opening N1 marks it read; stub so the POST never hits the 501 catch-all.
  await stubJson(page, `/v1/inspectors/me/notices/${N1_ID}/read`, {
    data: { noticeId: N1_ID, readAt: '2026-11-10T00:00:00.000Z' },
  });
}

test.describe('Notifications modal', () => {
  test('the header bell opens the modal and navigates list → detail → back', async ({ page }) => {
    await loginAsInspector(page, { me: INSPECTOR_ME });
    // Baseline /v1/inspectors/me has no onboardingCompletedAt → auto-open stays off,
    // so the modal only opens when we tap the bell.
    await stubNotices(page, 2);

    // Jobs screen uses the shared TopBar (so the bell is there) and has no first-run tour.
    await page.goto('/schedule');

    const bell = page.getByTestId('notices-bell');
    await expect(bell).toBeVisible();
    await expect(bell).toHaveAccessibleName('Notifications, 2 unread');

    await bell.click();

    const modal = page.getByTestId('notices-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByText('Road closure')).toBeVisible();
    await expect(modal.getByText('New payout schedule')).toBeVisible();

    // Open the first notice → detail view inside the same modal.
    await modal.getByRole('button', { name: 'Road closure, unread' }).click();
    await expect(modal.getByRole('heading', { name: 'Road closure' })).toBeVisible();
    await expect(modal.getByText('Pacific Hwy closed northbound until Friday.')).toBeVisible();

    // Back returns to the list without closing the modal.
    await modal.getByTestId('notices-back').click();
    await expect(modal.getByText('New payout schedule')).toBeVisible();
  });

  test('auto-opens on launch when there are unread notices', async ({ page }) => {
    await loginAsInspector(page, { me: INSPECTOR_ME });
    // Onboarding complete (no first-run tour) + unread > 0 → the modal auto-opens once.
    await stubJson(page, '/v1/inspectors/me', { data: INSPECTOR_PROFILE_TOUR_DONE });
    await stubNotices(page, 1);

    await page.goto('/today');

    const modal = page.getByTestId('notices-modal');
    await expect(modal).toBeVisible();
    await expect(modal.getByText('Road closure')).toBeVisible();
  });
});
