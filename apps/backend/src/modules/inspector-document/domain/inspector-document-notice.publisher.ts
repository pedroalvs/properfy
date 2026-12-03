import type { SystemInspectorNoticeType } from '@properfy/shared';

/**
 * The F02 system-notice seam (duck-typed to `PublishSystemInspectorNoticeUseCase`).
 * Approve/reject outcomes and the 30-day expiry reminder raise an in-app + push
 * inspector notice through this port. Calls are best-effort: a notice failure must
 * never fail the review decision or the reminder sweep.
 */
export interface InspectorDocumentNoticeInput {
  type: SystemInspectorNoticeType;
  inspectorIds: string[];
  title: string;
  body: string;
  dedupeKey: string;
  requestId?: string;
}

export interface IInspectorDocumentNoticePublisher {
  execute(
    input: InspectorDocumentNoticeInput,
  ): Promise<{ noticeId: string | null; created: boolean }>;
}
