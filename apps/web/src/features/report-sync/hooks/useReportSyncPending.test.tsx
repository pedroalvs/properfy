import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('@/config/env', () => ({ env: { apiBaseUrl: 'http://localhost:3000' } }));
vi.mock('@/services/api', () => ({
  api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() },
}));

import { api } from '@/services/api';
import { useReportSyncPending } from './useReportSyncPending';

const mockGet = api.GET as ReturnType<typeof vi.fn>;

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function page(data: unknown[] = [], total = 0) {
  return {
    data: { data, pagination: { page: 1, pageSize: 20, total, totalPages: total ? 1 : 0 } },
    error: undefined,
    response: { status: 200 },
  };
}

function lastQuery(): Record<string, unknown> | undefined {
  return mockGet.mock.calls.at(-1)?.[1]?.params?.query;
}

beforeEach(() => {
  mockGet.mockReset();
  mockGet.mockResolvedValue(page());
});

describe('useReportSyncPending', () => {
  it('requests the ops list paginated at page 1', async () => {
    renderHook(() => useReportSyncPending(), { wrapper });
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    expect(mockGet.mock.calls.at(-1)?.[0]).toBe('/v1/report-sync-pending');
    expect(lastQuery()).toMatchObject({ page: '1', pageSize: '20' });
  });

  it('exposes the rows and total from the response', async () => {
    const row = {
      appointmentId: 'a-1',
      appointmentCode: 'APT-1',
      agencyName: 'Acme',
      inspectorId: 'i-1',
      inspectorName: 'Pat',
      propertyAddress: '1 St',
      declaredAt: '2026-12-04T00:00:00Z',
      elapsedMinutes: 130,
    };
    mockGet.mockResolvedValue(page([row], 1));
    const { result } = renderHook(() => useReportSyncPending(), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(result.current.data[0]).toMatchObject({ appointmentCode: 'APT-1' });
    expect(result.current.pagination.total).toBe(1);
  });

  it('drives pagination through onChange', async () => {
    const { result } = renderHook(() => useReportSyncPending(), { wrapper });
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    act(() => result.current.pagination.onChange(2, 50));
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: '2', pageSize: '50' }));
  });
});
