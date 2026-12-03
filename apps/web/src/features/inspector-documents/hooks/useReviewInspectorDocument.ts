import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import { toApiError, type ApiError } from '@/lib/api-error';

export interface UseReviewInspectorDocumentReturn {
  /** Approve, optionally correcting the inspector-declared expiry (D5). Rejects on failure. */
  approve: (correctedExpiresAt?: string) => Promise<void>;
  /** Reject with a required free-text reason (D9). Rejects on failure. */
  reject: (reason: string) => Promise<void>;
  isApproving: boolean;
  isRejecting: boolean;
}

/**
 * AM/OP approve/reject for one submission. A correction expiry is sent only when
 * the reviewer provides one (otherwise the inspector's declared expiry stands);
 * reject always carries a reason. Both invalidate the review queue and this
 * submission's detail so the UI reflects the new status, and reject promises
 * reject on failure so the dialog can surface the error instead of hanging.
 */
export function useReviewInspectorDocument(
  id: string | null,
  onReviewed?: () => void,
): UseReviewInspectorDocumentReturn {
  const queryClient = useQueryClient();

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['inspector-documents'] });
    onReviewed?.();
  };

  const approveMutation = useMutation<void, ApiError, string | undefined>({
    mutationFn: async (correctedExpiresAt) => {
      const { error, response } = await api.POST(
        '/v1/inspector-documents/{submissionId}/approve',
        {
          params: { path: { submissionId: id ?? '' } },
          body: correctedExpiresAt ? { correctedExpiresAt } : {},
        },
      );
      if (error) throw toApiError(error, (response as Response | undefined)?.status);
    },
    onSuccess: invalidate,
  });

  const rejectMutation = useMutation<void, ApiError, string>({
    mutationFn: async (reason) => {
      const { error, response } = await api.POST(
        '/v1/inspector-documents/{submissionId}/reject',
        {
          params: { path: { submissionId: id ?? '' } },
          body: { reason },
        },
      );
      if (error) throw toApiError(error, (response as Response | undefined)?.status);
    },
    onSuccess: invalidate,
  });

  return {
    approve: (correctedExpiresAt) => approveMutation.mutateAsync(correctedExpiresAt),
    reject: (reason) => rejectMutation.mutateAsync(reason),
    isApproving: approveMutation.isPending,
    isRejecting: rejectMutation.isPending,
  };
}
