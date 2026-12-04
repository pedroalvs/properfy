import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('@/config/env', () => ({ env: { apiBaseUrl: 'http://localhost:3000' } }));
vi.mock('@/services/api', () => ({
  api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() },
}));

import { api } from '@/services/api';
import { useResolveReportSync } from './useResolveReportSync';

const mockDelete = api.DELETE as ReturnType<typeof vi.fn>;

let invalidateSpy: ReturnType<typeof vi.fn>;

function makeWrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  invalidateSpy = vi.fn();
  client.invalidateQueries = invalidateSpy as never;
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  mockDelete.mockReset();
  mockDelete.mockResolvedValue({
    data: { data: { appointmentId: 'a-1', reportSyncPending: null } },
    error: undefined,
    response: { status: 200 },
  });
});

describe('useResolveReportSync', () => {
  it('DELETEs the marker for the appointment and invalidates the ops list', async () => {
    const { result } = renderHook(() => useResolveReportSync(), { wrapper: makeWrapper() });
    await act(async () => {
      await result.current.resolve('a-1');
    });
    expect(mockDelete).toHaveBeenCalledWith('/v1/report-sync-pending/{appointmentId}', {
      params: { path: { appointmentId: 'a-1' } },
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['report-sync-pending'] });
  });

  it('propagates a failure so the dialog can surface it', async () => {
    mockDelete.mockResolvedValue({
      data: undefined,
      error: { error: { code: 'BOOM', message: 'nope' } },
      response: { status: 500 },
    });
    const { result } = renderHook(() => useResolveReportSync(), { wrapper: makeWrapper() });
    await expect(result.current.resolve('a-1')).rejects.toBeTruthy();
  });
});
