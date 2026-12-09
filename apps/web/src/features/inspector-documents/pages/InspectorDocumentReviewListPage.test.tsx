import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

vi.mock('@/config/env', () => ({ env: { apiBaseUrl: 'http://localhost:3000' } }));
vi.mock('@/services/api', () => ({ api: { GET: vi.fn(), POST: vi.fn() } }));

import { api } from '@/services/api';
import { InspectorDocumentReviewListPage } from './InspectorDocumentReviewListPage';

const mockGet = api.GET as ReturnType<typeof vi.fn>;

function row(overrides: Record<string, unknown> = {}) {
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

function listResponse(data: unknown[]) {
  return { data: { data, pagination: { page: 1, pageSize: 20, total: data.length, totalPages: 1 } } };
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <MemoryRouter initialEntries={['/inspector-documents']}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/inspector-documents" element={<InspectorDocumentReviewListPage />} />
          <Route path="/inspector-documents/:submissionId" element={<div>DETAIL PAGE</div>} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockGet.mockReset();
});

describe('InspectorDocumentReviewListPage', () => {
  it('defaults to the IN_REVIEW queue and renders human labels (never raw enums)', async () => {
    mockGet.mockResolvedValue(listResponse([row()]));
    renderPage();
    await screen.findByText('Jane Doe');
    // Scope to the desktop table — DataTable also renders a mobile card variant.
    const table = within(screen.getByRole('table'));
    expect(table.getByText('Jane Doe')).toBeInTheDocument();
    expect(table.getByText('Police check')).toBeInTheDocument();
    expect(table.getByText('In review')).toBeInTheDocument();
    expect(table.queryByText('POLICE_CHECK')).not.toBeInTheDocument();
    // Declared expiry rendered dd/mm/yyyy (shared civil helper, not browser locale).
    expect(table.getByText('01/03/2027')).toBeInTheDocument();
    await waitFor(() =>
      expect(mockGet).toHaveBeenCalledWith('/v1/inspector-documents', {
        params: { query: expect.objectContaining({ status: 'IN_REVIEW', page: '1' }) },
      }),
    );
  });

  it('filters by document type', async () => {
    mockGet.mockResolvedValue(listResponse([row()]));
    renderPage();
    await screen.findByText('Jane Doe');
    mockGet.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Document type' }));
    fireEvent.click(screen.getByRole('option', { name: 'Insurance' }));
    await waitFor(() =>
      expect(mockGet).toHaveBeenCalledWith('/v1/inspector-documents', {
        params: { query: expect.objectContaining({ documentType: 'INSURANCE', page: '1' }) },
      }),
    );
  });

  it('opens the detail when a row is clicked', async () => {
    mockGet.mockResolvedValue(listResponse([row()]));
    renderPage();
    fireEvent.click(await screen.findByText('Jane Doe'));
    expect(await screen.findByText('DETAIL PAGE')).toBeInTheDocument();
  });

  it('shows the "nothing to review" empty state for the default queue', async () => {
    mockGet.mockResolvedValue(listResponse([]));
    renderPage();
    expect(await screen.findByText('Nothing to review')).toBeInTheDocument();
  });
});
