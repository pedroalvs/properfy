import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('@/config/env', () => ({ env: { apiBaseUrl: 'http://localhost:3000' } }));
vi.mock('@/services/api', () => ({
  api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() },
}));

import { api } from '@/services/api';
import { useInspectorDocumentDetail } from './useInspectorDocumentDetail';

const mockGet = api.GET as ReturnType<typeof vi.fn>;

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  mockGet.mockReset();
});

describe('useInspectorDocumentDetail', () => {
  it('reads the un-enveloped { submission, downloadUrl } body', async () => {
    mockGet.mockResolvedValue({
      data: { submission: { id: 'sub-1', inspectorName: 'Jane' }, downloadUrl: 'https://signed/doc' },
      error: undefined,
      response: { status: 200 },
    });
    const { result } = renderHook(() => useInspectorDocumentDetail('sub-1'), { wrapper });
    await waitFor(() => expect(result.current.detail).not.toBeNull());
    expect(result.current.detail?.downloadUrl).toBe('https://signed/doc');
    expect(result.current.detail?.submission.inspectorName).toBe('Jane');
    expect(mockGet).toHaveBeenCalledWith('/v1/inspector-documents/{submissionId}', {
      params: { path: { submissionId: 'sub-1' } },
    });
  });

  it('flags a 404 as notFound', async () => {
    mockGet.mockResolvedValue({
      data: undefined,
      error: { error: { code: 'INSPECTOR_DOCUMENT_NOT_FOUND', message: 'gone' } },
      response: { status: 404 },
    });
    const { result } = renderHook(() => useInspectorDocumentDetail('sub-x'), { wrapper });
    await waitFor(() => expect(result.current.notFound).toBe(true));
  });

  it('does not fetch without an id', () => {
    renderHook(() => useInspectorDocumentDetail(null), { wrapper });
    expect(mockGet).not.toHaveBeenCalled();
  });
});
