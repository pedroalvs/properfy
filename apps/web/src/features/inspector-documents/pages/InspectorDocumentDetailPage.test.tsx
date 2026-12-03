import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { FILE_STORAGE_UNAVAILABLE_MESSAGE } from '@properfy/shared';
import { SnackbarProvider } from '@/hooks/useSnackbar';

vi.mock('@/config/env', () => ({ env: { apiBaseUrl: 'http://localhost:3000' } }));
vi.mock('@/services/api', () => ({ api: { GET: vi.fn(), POST: vi.fn() } }));

import { api } from '@/services/api';
import { InspectorDocumentDetailPage } from './InspectorDocumentDetailPage';

const mockGet = api.GET as ReturnType<typeof vi.fn>;
const mockPost = api.POST as ReturnType<typeof vi.fn>;

function submission(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sub-1',
    inspectorId: 'insp-1',
    inspectorName: 'Jane Doe',
    documentType: 'POLICE_CHECK',
    status: 'IN_REVIEW',
    fileName: 'check.pdf',
    declaredExpiresAt: '2027-03-01',
    rejectedReason: null,
    submittedAt: '2026-12-01T22:30:00Z',
    reviewedAt: null,
    reviewedByUserId: null,
    ...overrides,
  };
}

function detailResponse(overrides: Record<string, unknown> = {}, downloadUrl = 'https://signed/doc.pdf') {
  return { data: { submission: submission(overrides), downloadUrl }, error: undefined, response: { status: 200 } };
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <MemoryRouter initialEntries={['/inspector-documents/sub-1']}>
      <QueryClientProvider client={qc}>
        <SnackbarProvider>
          <Routes>
            <Route path="/inspector-documents/:submissionId" element={<InspectorDocumentDetailPage />} />
          </Routes>
        </SnackbarProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockPost.mockResolvedValue({ data: { submission: submission() }, error: undefined, response: { status: 200 } });
});

describe('InspectorDocumentDetailPage', () => {
  it('shows submission metadata with human labels and a PDF open link', async () => {
    mockGet.mockResolvedValue(detailResponse());
    renderPage();
    expect(await screen.findByText('Police check — Jane Doe')).toBeInTheDocument();
    expect(screen.getByText('Declared expiry: 01/03/2027')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Open document/ });
    expect(link).toHaveAttribute('href', 'https://signed/doc.pdf');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('previews an image submission inline', async () => {
    mockGet.mockResolvedValue(
      detailResponse({ fileName: 'scan.png' }, 'https://signed/scan.png'),
    );
    renderPage();
    const img = await screen.findByRole('img', { name: /Submitted Police check document/ });
    expect(img).toHaveAttribute('src', 'https://signed/scan.png');
  });

  it('approves the document (optional expiry correction defaults to the declared date)', async () => {
    mockGet.mockResolvedValue(detailResponse());
    renderPage();
    await screen.findByText('Police check — Jane Doe');

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith('/v1/inspector-documents/{submissionId}/approve', {
        params: { path: { submissionId: 'sub-1' } },
        body: {},
      }),
    );
  });

  it('requires a reason before rejecting (D9)', async () => {
    mockGet.mockResolvedValue(detailResponse());
    renderPage();
    await screen.findByText('Police check — Jane Doe');

    fireEvent.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Reject' });
    expect(confirm).toBeDisabled();

    fireEvent.change(within(dialog).getByLabelText('Reason for rejection'), {
      target: { value: 'Certificate is expired' },
    });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith('/v1/inspector-documents/{submissionId}/reject', {
        params: { path: { submissionId: 'sub-1' } },
        body: { reason: 'Certificate is expired' },
      }),
    );
  });

  it('hides approve/reject once a decision is made', async () => {
    mockGet.mockResolvedValue(detailResponse({ status: 'APPROVED', reviewedAt: '2026-12-02T01:00:00Z' }));
    renderPage();
    await screen.findByText('Police check — Jane Doe');
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  });

  it('surfaces the shared storage-unavailable message on 503', async () => {
    mockGet.mockResolvedValue({
      data: undefined,
      error: { error: { code: 'STORAGE_NOT_CONFIGURED', message: 'nope' } },
      response: { status: 503 },
    });
    renderPage();
    expect(await screen.findByText(FILE_STORAGE_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
  });

  it('shows a not-found state on 404', async () => {
    mockGet.mockResolvedValue({
      data: undefined,
      error: { error: { code: 'INSPECTOR_DOCUMENT_NOT_FOUND', message: 'gone' } },
      response: { status: 404 },
    });
    renderPage();
    expect(await screen.findByText('Document not found')).toBeInTheDocument();
  });
});
