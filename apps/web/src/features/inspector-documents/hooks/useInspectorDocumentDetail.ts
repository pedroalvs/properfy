import { useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { toApiError, type ApiError } from '@/lib/api-error';
import type { InspectorDocumentReviewDetail } from '../types';

export interface UseInspectorDocumentDetailReturn {
  detail: InspectorDocumentReviewDetail | null;
  isLoading: boolean;
  isError: boolean;
  notFound: boolean;
  /** 503 / STORAGE_NOT_CONFIGURED — surfaces the shared storage-unavailable copy (D16). */
  storageUnavailable: boolean;
  refetch: () => void;
}

/**
 * Loads one submission with its fresh 5-minute signed download URL
 * (`GET /v1/inspector-documents/:id`). The response is un-enveloped
 * (`{ submission, downloadUrl }`, no `{ data }` wrapper), so it is read through
 * the typed client directly rather than `useDetailQuery`.
 */
export function useInspectorDocumentDetail(id: string | null): UseInspectorDocumentDetailReturn {
  const query = useQuery<InspectorDocumentReviewDetail, ApiError>({
    queryKey: ['inspector-documents', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/v1/inspector-documents/{submissionId}', {
        params: { path: { submissionId: id ?? '' } },
      });
      if (error) throw toApiError(error, (response as Response | undefined)?.status);
      return data as InspectorDocumentReviewDetail;
    },
  });

  const notFound =
    query.error?.status === 404 || query.error?.code === 'INSPECTOR_DOCUMENT_NOT_FOUND';
  const storageUnavailable =
    query.error?.status === 503 || query.error?.code === 'STORAGE_NOT_CONFIGURED';

  return {
    detail: query.data ?? null,
    isLoading: query.isLoading,
    isError: query.isError,
    notFound,
    storageUnavailable,
    refetch: query.refetch,
  };
}
