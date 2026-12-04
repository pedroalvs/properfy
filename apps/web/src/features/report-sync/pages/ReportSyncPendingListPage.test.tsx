import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router-dom';

vi.mock('@/config/env', () => ({ env: { apiBaseUrl: 'http://localhost:3000' } }));
vi.mock('@/services/api', () => ({ api: { GET: vi.fn(), POST: vi.fn(), DELETE: vi.fn() } }));

const showSuccess = vi.fn();
const showError = vi.fn();
vi.mock('@/hooks/useSnackbar', () => ({
  useSnackbar: () => ({ showSuccess, showError, showInfo: vi.fn(), messages: [], dismiss: vi.fn() }),
}));

const canPerform = vi.fn();
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({ role: 'AM', hasRole: () => true, canPerform, hasClUserFlag: () => true }),
}));

import { api } from '@/services/api';
import { ReportSyncPendingListPage } from './ReportSyncPendingListPage';

const mockGet = api.GET as ReturnType<typeof vi.fn>;
const mockDelete = api.DELETE as ReturnType<typeof vi.fn>;

function row(overrides: Record<string, unknown> = {}) {
  return {
    appointmentId: 'a-1',
    appointmentCode: 'APT-1',
    agencyName: 'Acme Realty',
    inspectorId: 'i-1',
    inspectorName: 'Pat Jones',
    propertyAddress: '1 George St',
    declaredAt: '2026-12-04T00:00:00Z',
    elapsedMinutes: 130,
    ...overrides,
  };
}

function listResponse(data: unknown[]) {
  return { data: { data, pagination: { page: 1, pageSize: 20, total: data.length, totalPages: 1 } } };
}

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(
    <MemoryRouter initialEntries={['/report-sync-pending']}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/report-sync-pending" element={<ReportSyncPendingListPage />} />
          <Route path="/appointments/:id" element={<div>APPOINTMENT DETAIL</div>} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mockGet.mockReset();
  mockDelete.mockReset();
  showSuccess.mockReset();
  showError.mockReset();
  canPerform.mockReset();
  canPerform.mockReturnValue(true);
  mockDelete.mockResolvedValue({
    data: { data: { appointmentId: 'a-1', reportSyncPending: null } },
    error: undefined,
    response: { status: 200 },
  });
});

describe('ReportSyncPendingListPage', () => {
  it('lists awaiting-sync jobs with agency, inspector, code and elapsed, and no coordinate', async () => {
    mockGet.mockResolvedValue(listResponse([row()]));
    renderPage();
    await screen.findByText('Acme Realty');
    const table = within(screen.getByRole('table'));
    expect(table.getByText('Acme Realty')).toBeInTheDocument();
    expect(table.getByText('Pat Jones')).toBeInTheDocument();
    expect(table.getByText('APT-1')).toBeInTheDocument();
    expect(table.getByText('2h 10m')).toBeInTheDocument();
    // §7.9 guard: no inspector coordinate ever reaches the DOM.
    expect(screen.queryByText(/-?\d{1,3}\.\d{3,}/)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(mockGet).toHaveBeenCalledWith('/v1/report-sync-pending', {
        params: { query: expect.objectContaining({ page: '1' }) },
      }),
    );
  });

  it('opens the appointment detail from the code control', async () => {
    mockGet.mockResolvedValue(listResponse([row()]));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Open appointment APT-1' }));
    expect(await screen.findByText('APPOINTMENT DETAIL')).toBeInTheDocument();
  });

  it('resolves a row through the confirm dialog (report_sync.resolve)', async () => {
    mockGet.mockResolvedValue(listResponse([row()]));
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Mark appointment APT-1 as synced' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as synced' }));
    await waitFor(() =>
      expect(mockDelete).toHaveBeenCalledWith('/v1/report-sync-pending/{appointmentId}', {
        params: { path: { appointmentId: 'a-1' } },
      }),
    );
    await waitFor(() => expect(showSuccess).toHaveBeenCalledWith('Marked as synced.'));
  });

  it('hides the resolve action when the viewer lacks report_sync.resolve', async () => {
    canPerform.mockImplementation((action: string) => action !== 'report_sync.resolve');
    mockGet.mockResolvedValue(listResponse([row()]));
    renderPage();
    await screen.findByText('Acme Realty');
    expect(
      screen.queryByRole('button', { name: 'Mark appointment APT-1 as synced' }),
    ).not.toBeInTheDocument();
  });

  it('shows the empty state when nothing is awaiting sync', async () => {
    mockGet.mockResolvedValue(listResponse([]));
    renderPage();
    expect(await screen.findByText('No reports are awaiting sync.')).toBeInTheDocument();
  });
});
