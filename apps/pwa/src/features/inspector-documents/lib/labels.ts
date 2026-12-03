import type { InspectorDocumentKind, InspectorDocumentSubmissionStatus } from '@properfy/shared';

/** The document types an inspector can self-submit in v1 (D1). Order is UI order. */
export const INSPECTOR_DOCUMENT_TYPES: readonly InspectorDocumentKind[] = ['INSURANCE', 'POLICE_CHECK'];

/** Human labels — the UI never renders the raw enum. */
export const DOCUMENT_TYPE_LABELS: Record<InspectorDocumentKind, string> = {
  INSURANCE: 'Insurance',
  POLICE_CHECK: 'Police check',
};

export const SUBMISSION_STATUS_LABELS: Record<InspectorDocumentSubmissionStatus, string> = {
  IN_REVIEW: 'In review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

/** Badge tone per submission status (validated design-system pills). */
export const SUBMISSION_STATUS_TONE: Record<InspectorDocumentSubmissionStatus, 'amber' | 'green' | 'red'> = {
  IN_REVIEW: 'amber',
  APPROVED: 'green',
  REJECTED: 'red',
};

export function documentTypeLabel(type: InspectorDocumentKind): string {
  return DOCUMENT_TYPE_LABELS[type];
}
