import type { SystemInspectorNoticeType } from '@properfy/shared';

/**
 * Inspector-facing notification seam for the rental-tenant portal (C7 #35).
 *
 * Satisfied by the inspector-notice module's `PublishSystemInspectorNoticeUseCase`:
 * when a rental tenant confirms or cancels their appointment in the portal, the
 * assigned inspector gets an in-app Announcement + Web Push (never SMS — the tenant
 * confirm/cancel types are non-critical) instead of the change landing silently.
 *
 * Optional on the portal use cases and always best-effort: a notice failure must
 * never fail the tenant's confirm/cancel. Idempotent by `dedupeKey`. Mirrors the
 * T-1 sweep's `IRejectUnconfirmedInspectorNotifier` seam.
 */
export interface IPortalInspectorNoticePublisher {
  execute(input: {
    type: SystemInspectorNoticeType;
    inspectorIds: string[];
    title: string;
    body: string;
    dedupeKey: string;
    targetPath?: string;
    requestId?: string;
  }): Promise<{ noticeId: string | null; created: boolean }>;
}
