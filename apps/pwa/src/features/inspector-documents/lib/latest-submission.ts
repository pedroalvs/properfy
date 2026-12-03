import type { InspectorDocumentKind, InspectorDocumentSubmissionSummary } from '@properfy/shared';

/**
 * Reduce an inspector's submissions to the most recent one per document type.
 *
 * The backend keeps at most one *pending* submission per type (D7), but the list
 * can still carry historical APPROVED/REJECTED rows; the card shows the latest
 * state per type. `submittedAt` is an ISO-8601 instant, so a lexical compare is a
 * correct recency order.
 */
export function latestSubmissionByType(
  submissions: InspectorDocumentSubmissionSummary[],
): Partial<Record<InspectorDocumentKind, InspectorDocumentSubmissionSummary>> {
  const byType: Partial<Record<InspectorDocumentKind, InspectorDocumentSubmissionSummary>> = {};
  for (const submission of submissions) {
    const current = byType[submission.documentType];
    if (!current || submission.submittedAt > current.submittedAt) {
      byType[submission.documentType] = submission;
    }
  }
  return byType;
}
