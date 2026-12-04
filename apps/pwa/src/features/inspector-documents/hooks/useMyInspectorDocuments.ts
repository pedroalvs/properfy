import { useQuery } from '@tanstack/react-query';
import type { ListMyInspectorDocumentSubmissionsResponse } from '@properfy/shared';
import { apiGet } from '@/hooks/useApiQuery';
import type { ApiError } from '@/lib/api-error';

/** Query key for the inspector's own document submissions (invalidated on submit). */
export const MY_INSPECTOR_DOCUMENTS_KEY = ['inspector-documents', 'me'] as const;

/**
 * Read the signed-in inspector's own document submissions. The response is
 * un-enveloped (`{ submissions }`), so it is typed directly (PWA `apiGet` returns
 * the raw body). This is a DB read — it never returns the storage-unavailable
 * 503, which only the presign/confirm steps can raise.
 */
export function useMyInspectorDocuments() {
  return useQuery<ListMyInspectorDocumentSubmissionsResponse, ApiError>({
    queryKey: MY_INSPECTOR_DOCUMENTS_KEY,
    queryFn: () => apiGet<ListMyInspectorDocumentSubmissionsResponse>('/v1/inspectors/me/documents'),
    staleTime: 30_000,
  });
}
