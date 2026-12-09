import { test, expect } from '@playwright/test';
import type { Page, Route } from '@playwright/test';
import { setupAuth, mockMeEndpoint, AM_USER } from './helpers';

/**
 * D-#27 web (PR 2/3). The AM/OP inspector-document review surface: queue →
 * detail → approve / reject. The web E2E suite is hermetic (every API call is
 * stubbed — the CI `test-web-e2e` gate), so this spec stubs the review contract
 * rather than seeding a backend. A CL_ADMIN is denied the route (AM/OP only).
 */

const CL_ADMIN_USER = {
  id: 'user-cl-1',
  name: 'Agency Admin',
  email: 'cl@acme.test',
  role: 'CL_ADMIN',
  tenantId: 'tenant-1',
};

const SUB_PENDING = {
  id: '11111111-1111-4111-8111-111111111111',
  inspectorId: 'insp-1',
  inspectorName: 'Jane Doe',
  documentType: 'POLICE_CHECK',
  status: 'IN_REVIEW',
  fileName: 'police-check.pdf',
  declaredExpiresAt: '2027-03-01',
  rejectedReason: null,
  submittedAt: '2026-12-01T22:30:00.000Z',
  reviewedAt: null,
  reviewedByUserId: null,
};

async function json(route: Route, data: unknown, status = 200) {
  await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
}

async function mockDocuments(page: Page) {
  let status: 'IN_REVIEW' | 'APPROVED' | 'REJECTED' = 'IN_REVIEW';
  let rejectedReason: string | null = null;

  const current = () => ({ ...SUB_PENDING, status, rejectedReason });

  // One handler for the whole contract, branching on the path so the queue,
  // detail and action routes never collide in glob precedence.
  await page.route('**/v1/inspector-documents**', async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname.endsWith('/approve')) {
      status = 'APPROVED';
      return json(route, { submission: current() });
    }
    if (pathname.endsWith('/reject')) {
      status = 'REJECTED';
      rejectedReason = 'Expired certificate';
      return json(route, { submission: current() });
    }
    if (pathname === '/v1/inspector-documents') {
      return json(route, {
        data: [current()],
        pagination: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
      });
    }
    // GET one submission with its signed download URL.
    return json(route, { submission: current(), downloadUrl: 'https://signed.example/police-check.pdf' });
  });
}

test.describe('Inspector documents — AM/OP review (D-#27)', () => {
  test('AM reviews the queue, opens a submission and approves it', async ({ page }) => {
    await setupAuth(page);
    await mockMeEndpoint(page, AM_USER);
    await mockDocuments(page);

    await page.goto('/inspector-documents');
    await expect(page.getByRole('heading', { name: 'Inspector documents' })).toBeVisible();
    // Human labels, never raw enums.
    await expect(page.getByText('Police check').first()).toBeVisible();
    await expect(page.getByText('POLICE_CHECK')).toHaveCount(0);

    // Open the detail.
    await page.getByText('Jane Doe').first().click();
    await expect(page.getByRole('heading', { name: 'Police check — Jane Doe' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Open document/ })).toHaveAttribute(
      'href',
      'https://signed.example/police-check.pdf',
    );

    // Approve (declared expiry prefilled; accept as-is).
    await page.getByRole('button', { name: 'Approve' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Approve' }).click();

    // After the decision the actions disappear (re-fetched as APPROVED).
    await expect(page.getByText('Approved').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve' })).toHaveCount(0);
  });

  test('rejecting requires a reason (D9)', async ({ page }) => {
    await setupAuth(page);
    await mockMeEndpoint(page, AM_USER);
    await mockDocuments(page);

    await page.goto('/inspector-documents/11111111-1111-4111-8111-111111111111');
    await page.getByRole('button', { name: 'Reject' }).click();

    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', { name: 'Reject' });
    await expect(confirm).toBeDisabled();

    await dialog.getByLabel('Reason for rejection').fill('Expired certificate');
    await expect(confirm).toBeEnabled();
    await confirm.click();

    await expect(page.getByText('Rejected: Expired certificate')).toBeVisible();
  });

  test('CL_ADMIN is denied the route', async ({ page }) => {
    await setupAuth(page);
    await mockMeEndpoint(page, CL_ADMIN_USER);
    await mockDocuments(page);

    await page.goto('/inspector-documents');
    await expect(page).toHaveURL(/\/dashboard/);
  });
});
