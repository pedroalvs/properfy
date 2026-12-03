import type { ReactNode } from 'react';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DocumentUploadError } from '../../lib/inspector-document-error';
import { useSubmitInspectorDocument } from '../useSubmitInspectorDocument';

const mockApiPost = vi.fn();
vi.mock('@/hooks/useApiQuery', () => ({ apiPost: (...args: unknown[]) => mockApiPost(...args) }));
vi.mock('@/lib/idempotency', () => ({ generateIdempotencyKey: () => 'idem-fixed' }));

const PRESIGN = {
  submissionId: '11111111-1111-4111-8111-111111111111',
  uploadUrl: 'https://signed.example/doc',
  storageKey: 'inspector-documents/x/insurance/11111111-1111-4111-8111-111111111111.pdf',
  expiresAt: '2026-12-03T00:05:00.000Z',
};

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function pdf() {
  return new File([new Uint8Array([0x25, 0x50, 0x44, 0x46])], 'insurance.pdf', { type: 'application/pdf' });
}

describe('useSubmitInspectorDocument', () => {
  beforeEach(() => {
    mockApiPost.mockReset();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  it('runs presign → PUT → confirm with the declared expiry and an idempotency key', async () => {
    mockApiPost
      .mockResolvedValueOnce(PRESIGN) // presign
      .mockResolvedValueOnce({ submission: { id: PRESIGN.submissionId, status: 'IN_REVIEW' } }); // confirm

    const { result } = renderHook(() => useSubmitInspectorDocument(), { wrapper });

    await act(async () => {
      await result.current.submit({ documentType: 'INSURANCE', file: pdf(), declaredExpiresAt: '2027-12-25' });
    });

    expect(mockApiPost).toHaveBeenNthCalledWith(1, '/v1/inspectors/me/documents/presign', {
      documentType: 'INSURANCE',
      mimeType: 'application/pdf',
      fileName: 'insurance.pdf',
      declaredExpiresAt: '2027-12-25',
    });

    expect(fetch).toHaveBeenCalledWith(
      PRESIGN.uploadUrl,
      expect.objectContaining({ method: 'PUT', headers: { 'Content-Type': 'application/pdf' } }),
    );

    expect(mockApiPost).toHaveBeenNthCalledWith(
      2,
      '/v1/inspectors/me/documents/confirm',
      { submissionId: PRESIGN.submissionId },
      { 'Idempotency-Key': 'idem-fixed' },
    );
  });

  it('throws an upload error and never confirms when the signed PUT fails', async () => {
    mockApiPost.mockResolvedValueOnce(PRESIGN);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 403 }));

    const { result } = renderHook(() => useSubmitInspectorDocument(), { wrapper });

    await act(async () => {
      await expect(
        result.current.submit({ documentType: 'INSURANCE', file: pdf(), declaredExpiresAt: '2027-12-25' }),
      ).rejects.toBeInstanceOf(DocumentUploadError);
    });

    // Only presign ran — confirm must not fire on a failed upload.
    expect(mockApiPost).toHaveBeenCalledTimes(1);
  });
});
