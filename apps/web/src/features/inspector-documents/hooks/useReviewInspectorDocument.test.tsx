import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('@/config/env', () => ({ env: { apiBaseUrl: 'http://localhost:3000' } }));
vi.mock('@/services/api', () => ({
  api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), PUT: vi.fn(), DELETE: vi.fn() },
}));

import { api } from '@/services/api';
import { useReviewInspectorDocument } from './useReviewInspectorDocument';

const mockPost = api.POST as ReturnType<typeof vi.fn>;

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
  mockPost.mockReset();
  mockPost.mockResolvedValue({ data: { submission: {} }, error: undefined, response: { status: 200 } });
});

describe('useReviewInspectorDocument', () => {
  it('approves with a corrected expiry when provided (D5) and invalidates the queue', async () => {
    const { result } = renderHook(() => useReviewInspectorDocument('sub-1'), { wrapper: makeWrapper() });
    await act(async () => {
      await result.current.approve('2027-01-15');
    });
    expect(mockPost).toHaveBeenCalledWith('/v1/inspector-documents/{submissionId}/approve', {
      params: { path: { submissionId: 'sub-1' } },
      body: { correctedExpiresAt: '2027-01-15' },
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['inspector-documents'] });
  });

  it('approves with an empty body when no correction is given', async () => {
    const { result } = renderHook(() => useReviewInspectorDocument('sub-1'), { wrapper: makeWrapper() });
    await act(async () => {
      await result.current.approve();
    });
    expect(mockPost).toHaveBeenCalledWith('/v1/inspector-documents/{submissionId}/approve', {
      params: { path: { submissionId: 'sub-1' } },
      body: {},
    });
  });

  it('rejects with the required reason (D9)', async () => {
    const { result } = renderHook(() => useReviewInspectorDocument('sub-1'), { wrapper: makeWrapper() });
    await act(async () => {
      await result.current.reject('Expired certificate');
    });
    expect(mockPost).toHaveBeenCalledWith('/v1/inspector-documents/{submissionId}/reject', {
      params: { path: { submissionId: 'sub-1' } },
      body: { reason: 'Expired certificate' },
    });
  });

  it('propagates a rejection failure so the dialog can surface it', async () => {
    mockPost.mockResolvedValue({
      data: undefined,
      error: { error: { code: 'BOOM', message: 'nope' } },
      response: { status: 500 },
    });
    const { result } = renderHook(() => useReviewInspectorDocument('sub-1'), { wrapper: makeWrapper() });
    await expect(result.current.reject('x')).rejects.toBeTruthy();
  });
});
