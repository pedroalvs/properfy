import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InspectorReportSyncPendingResponse, ReportSyncMarkerResponse } from '@properfy/shared';
import { apiDelete, apiGet, apiPost, type SuccessResponse } from '@/hooks/useApiQuery';
import type { ApiError } from '@/lib/api-error';

/**
 * External report "awaiting sync" tracked state (#8 Onda D) — inspector hooks.
 *
 * All three writes are **online-only** (plain React Query mutations, never the
 * offline queue): declaring the flag requires the job to already be DONE on the
 * server, and clearing it ("Mark as synced") is a direct DELETE. The list read
 * backs the minimal awaiting-sync page the Today line links to.
 */
export const REPORT_SYNC_PENDING_LIST_KEY = ['inspector', 'report-sync-pending'] as const;

/** Invalidate every surface that reflects the flag after a declare/clear. */
function invalidateReportSyncSurfaces(
  queryClient: ReturnType<typeof useQueryClient>,
  appointmentId: string,
) {
  // The appointment detail (the "Awaiting sync" indicator lives there).
  void queryClient.invalidateQueries({ queryKey: ['inspector', 'appointment', appointmentId] });
  // The schedule/month payload carries `reportSyncPendingCount` (the Today line).
  void queryClient.invalidateQueries({ queryKey: ['inspector', 'schedule'] });
  // The awaiting-sync list itself.
  void queryClient.invalidateQueries({ queryKey: REPORT_SYNC_PENDING_LIST_KEY });
}

/**
 * Declare the external report "not synced yet" for an already-DONE job. Used by
 * `useExecutionActions` after a successful (online) check-out when the inspector
 * answered "No" to the sync question.
 */
export function useDeclareReportSyncPending() {
  const queryClient = useQueryClient();
  return useMutation<SuccessResponse<ReportSyncMarkerResponse>, ApiError, string>({
    mutationFn: (appointmentId: string) =>
      apiPost<SuccessResponse<ReportSyncMarkerResponse>>(
        `/v1/inspector/appointments/${appointmentId}/report-sync-pending`,
      ),
    onSuccess: (_result, appointmentId) => invalidateReportSyncSurfaces(queryClient, appointmentId),
  });
}

/**
 * Clear the "awaiting sync" flag ("Mark as synced") from the appointment detail.
 * Online-only.
 */
export function useClearReportSyncPending() {
  const queryClient = useQueryClient();
  return useMutation<SuccessResponse<ReportSyncMarkerResponse>, ApiError, string>({
    mutationFn: (appointmentId: string) =>
      apiDelete<SuccessResponse<ReportSyncMarkerResponse>>(
        `/v1/inspector/appointments/${appointmentId}/report-sync-pending`,
      ),
    onSuccess: (_result, appointmentId) => invalidateReportSyncSurfaces(queryClient, appointmentId),
  });
}

/**
 * The inspector's own "awaiting sync" jobs. Fetched only on the awaiting-sync
 * page (not on boot), so it needs no baseline stub.
 */
export function useInspectorReportSyncPending() {
  return useQuery<SuccessResponse<InspectorReportSyncPendingResponse>, ApiError>({
    queryKey: REPORT_SYNC_PENDING_LIST_KEY,
    queryFn: () =>
      apiGet<SuccessResponse<InspectorReportSyncPendingResponse>>('/v1/inspector/report-sync-pending'),
    staleTime: 60_000,
    gcTime: 24 * 60 * 60 * 1000,
  });
}
