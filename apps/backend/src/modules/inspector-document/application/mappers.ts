import type {
  InspectorDocumentKind,
  InspectorDocumentReviewItem,
  InspectorDocumentSubmissionSummary,
} from '@properfy/shared';
import type {
  InspectorDocumentReviewRecord,
  InspectorDocumentSubmissionRecord,
} from '../domain/inspector-document-submission.repository';

/** A civil date (YYYY-MM-DD) → the DATE column value (UTC-midnight instant). */
export function civilDateToDbDate(civil: string): Date {
  return new Date(`${civil}T00:00:00.000Z`);
}

/** Human label for a document type, used in notice copy. */
export function documentTypeLabel(type: InspectorDocumentKind): string {
  return type === 'INSURANCE' ? 'insurance' : 'police check';
}

export function toSubmissionSummary(
  record: InspectorDocumentSubmissionRecord,
): InspectorDocumentSubmissionSummary {
  return {
    id: record.id,
    inspectorId: record.inspectorId,
    documentType: record.documentType,
    status: record.status,
    fileName: record.fileName,
    declaredExpiresAt: record.declaredExpiresAt,
    rejectedReason: record.rejectedReason,
    submittedAt: record.submittedAt.toISOString(),
    reviewedAt: record.reviewedAt ? record.reviewedAt.toISOString() : null,
  };
}

export function toReviewItem(
  record: InspectorDocumentReviewRecord,
): InspectorDocumentReviewItem {
  return {
    ...toSubmissionSummary(record),
    inspectorName: record.inspectorName,
    reviewedByUserId: record.reviewedByUserId,
  };
}
