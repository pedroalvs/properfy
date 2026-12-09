import type {
  InspectorDocumentKind,
  InspectorDocumentReviewItem,
  InspectorDocumentSubmissionStatus,
} from '@properfy/shared';

export type {
  InspectorDocumentKind,
  InspectorDocumentReviewItem,
  InspectorDocumentSubmissionStatus,
};

/** Detail payload (un-enveloped `{ submission, downloadUrl }`, no `{ data }` wrapper). */
export interface InspectorDocumentReviewDetail {
  submission: InspectorDocumentReviewItem;
  downloadUrl: string;
}

/** Queue status filter — `'all'` clears the server `status` param. */
export type InspectorDocumentStatusFilter = InspectorDocumentSubmissionStatus | 'all';

/** Document-type filter — `'all'` clears the server `documentType` param. */
export type InspectorDocumentTypeFilter = InspectorDocumentKind | 'all';
