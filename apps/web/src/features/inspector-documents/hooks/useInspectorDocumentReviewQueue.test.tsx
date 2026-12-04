import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('@/config/env', () => ({ env: { apiBaseUrl: 'http://localhost:3000' } }));
vi.mock('@/services/api', () => ({
  api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() },
}));

import { api } from '@/services/api';
import { useInspectorDocumentReviewQueue } from './useInspectorDocumentReviewQueue';

const mockGet = api.GET as ReturnType<typeof vi.fn>;

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

function emptyPage() {
  return {
    data: { data: [], pagination: { page: 1, pageSize: 20, total: 0, totalPages: 0 } },
    error: undefined,
    response: { status: 200 },
  };
}

function lastQuery(): Record<string, unknown> | undefined {
  const call = mockGet.mock.calls.at(-1);
  return call?.[1]?.params?.query;
}

beforeEach(() => {
  mockGet.mockReset();
  mockGet.mockResolvedValue(emptyPage());
});

describe('useInspectorDocumentReviewQueue', () => {
  it('defaults to the IN_REVIEW queue', async () => {
    renderHook(() => useInspectorDocumentReviewQueue(), { wrapper });
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    expect(lastQuery()).toMatchObject({ status: 'IN_REVIEW', page: '1', pageSize: '20' });
    expect(lastQuery()).not.toHaveProperty('documentType');
  });

  it('omits the status param when the filter is "all" and filters by document type', async () => {
    const { result } = renderHook(() => useInspectorDocumentReviewQueue(), { wrapper });
    await waitFor(() => expect(mockGet).toHaveBeenCalled());

    act(() => result.current.setStatus('all'));
    await waitFor(() => expect(lastQuery()).not.toHaveProperty('status'));

    act(() => result.current.setDocumentType('POLICE_CHECK'));
    await waitFor(() => expect(lastQuery()).toMatchObject({ documentType: 'POLICE_CHECK' }));
  });

  it('resets to page 1 when a filter changes', async () => {
    const { result } = renderHook(() => useInspectorDocumentReviewQueue(), { wrapper });
    await waitFor(() => expect(mockGet).toHaveBeenCalled());

    act(() => result.current.pagination.onChange(3, 20));
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: '3' }));

    act(() => result.current.setStatus('APPROVED'));
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: '1', status: 'APPROVED' }));
  });
});
