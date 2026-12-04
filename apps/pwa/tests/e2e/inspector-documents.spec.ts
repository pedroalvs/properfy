import { test, expect, type Page, type Route } from '@playwright/test';
import { API, stubJson } from './support/api';
import { loginAsInspector } from './support/auth';

/**
 * D-#27 PWA (PR 3/3). The inspector self-service document upload on
 * `/profile/documents`: submit a file for a document type (presign → PUT → confirm,
 * online-only) and re-submit after a rejection. The PWA E2E suite is hermetic
 * (every API call is stubbed, Chromium + WebKit) so this spec stubs the inspector
 * me/documents contract and the signed PUT.
 */

const LIST_PATH = '/v1/inspectors/me/documents';
const PRESIGN_PATH = '/v1/inspectors/me/documents/presign';
const CONFIRM_PATH = '/v1/inspectors/me/documents/confirm';
const UPLOAD_URL = 'https://signed.example/inspector-doc';

const FAKE_PDF = { name: 'insurance.pdf', mimeType: 'application/pdf', buffer: Buffer.from([0x25, 0x50, 0x44, 0x46]) };

function submission(over: Record<string, unknown> = {}) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    inspectorId: '22222222-2222-4222-8222-222222222222',
    documentType: 'INSURANCE',
    status: 'IN_REVIEW',
    fileName: 'insurance.pdf',
    declaredExpiresAt: '2027-12-25',
    rejectedReason: null,
    submittedAt: '2026-12-01T10:00:00.000Z',
    reviewedAt: null,
    ...over,
  };
}

function json(route: Route, body: unknown, status = 200): Promise<void> {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

/** Stub the shared upload steps (presign → signed PUT). Confirm is per-test (it
 * flips the list GET), so it is registered by each test, not here. */
async function stubUpload(page: Page): Promise<void> {
  await stubJson(page, PRESIGN_PATH, {
    submissionId: submission().id,
    uploadUrl: UPLOAD_URL,
    storageKey: 'inspector-documents/x/insurance/doc.pdf',
    expiresAt: '2026-12-03T00:05:00.000Z',
  });
  await page.route(UPLOAD_URL, (route) => route.fulfill({ status: 200, body: '' }));
}

async function fillAndSubmit(page: Page): Promise<void> {
  await page.getByLabel('Insurance expiry date').pressSequentially('25122027');
  await page.locator('input[type="file"]').setInputFiles(FAKE_PDF);
  const submit = page.getByTestId('submit-document-submit');
  await expect(submit).toBeEnabled();
  await submit.click();
}

test.describe('Inspector documents — self-service upload (D-#27)', () => {
  test('submits a document; the card then shows "In review"', async ({ page }) => {
    await loginAsInspector(page);
    await stubUpload(page);

    // GET list: empty until a confirm POST has run, then one IN_REVIEW insurance.
    let confirmed = false;
    await page.route(
      (url) => url.origin === API && url.pathname === LIST_PATH,
      (route) =>
        json(route, { submissions: confirmed ? [submission({ status: 'IN_REVIEW' })] : [] }),
    );
    await page.route(
      (url) => url.origin === API && url.pathname === CONFIRM_PATH,
      (route) => {
        confirmed = true;
        return json(route, { submission: submission({ status: 'IN_REVIEW' }) });
      },
    );

    await page.goto('/profile/documents');
    await expect(page.getByTestId('inspector-documents-section')).toBeVisible();

    const confirmRequest = page.waitForRequest((r) => r.url().endsWith(CONFIRM_PATH) && r.method() === 'POST');

    await page.getByTestId('document-submit-INSURANCE').click();
    await fillAndSubmit(page);

    await confirmRequest;
    const card = page.getByTestId('document-card-INSURANCE');
    await expect(card.getByText('In review')).toBeVisible();
  });

  test('a rejected document shows the reason and can be re-submitted (D7)', async ({ page }) => {
    await loginAsInspector(page);
    await stubUpload(page);

    let confirmed = false;
    await page.route(
      (url) => url.origin === API && url.pathname === LIST_PATH,
      (route) =>
        json(route, {
          submissions: [
            confirmed
              ? submission({ status: 'IN_REVIEW', submittedAt: '2026-12-02T10:00:00.000Z' })
              : submission({ status: 'REJECTED', rejectedReason: 'Certificate expired' }),
          ],
        }),
    );
    await page.route(
      (url) => url.origin === API && url.pathname === CONFIRM_PATH,
      (route) => {
        confirmed = true;
        return json(route, { submission: submission({ status: 'IN_REVIEW' }) });
      },
    );

    await page.goto('/profile/documents');
    const card = page.getByTestId('document-card-INSURANCE');
    await expect(page.getByTestId('document-rejected-INSURANCE')).toHaveText(/Certificate expired/);
    await expect(page.getByTestId('document-submit-INSURANCE')).toHaveText(/Re-submit/);

    await page.getByTestId('document-submit-INSURANCE').click();
    await fillAndSubmit(page);

    await expect(card.getByText('In review')).toBeVisible();
  });
});
