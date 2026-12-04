import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/services/api';
import { toApiError, type ApiError } from '@/lib/api-error';

export interface UseResolveReportSyncReturn {
  /** Clear the awaiting-sync marker for one appointment (operator-initiated). Rejects on failure. */
  resolve: (appointmentId: string) => Promise<void>;
  isResolving: boolean;
}

/**
 * AM/OP "mark as synced" for one awaiting-sync job (RBAC `report_sync.resolve`).
 * Idempotent on the backend (clearing an already-clear marker is a no-op). On
 * success it invalidates the ops list so the resolved row drops out; the promise
 * rejects on failure so the confirm dialog can surface the error instead of
 * silently closing.
 */
export function useResolveReportSync(): UseResolveReportSyncReturn {
  const queryClient = useQueryClient();

  const mutation = useMutation<void, ApiError, string>({
    mutationFn: async (appointmentId) => {
      const { error, response } = await api.DELETE('/v1/report-sync-pending/{appointmentId}', {
        params: { path: { appointmentId } },
      });
      if (error) throw toApiError(error, (response as Response | undefined)?.status);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['report-sync-pending'] });
    },
  });

  return {
    resolve: (appointmentId) => mutation.mutateAsync(appointmentId),
    isResolving: mutation.isPending,
  };
}
