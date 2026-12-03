import type {
  InspectorDocumentKind,
  InspectorDocumentSubmissionStatus,
} from '@properfy/shared';

/**
 * Human labels for the inspector-document contract enums. The UI never renders a
 * raw enum value (`POLICE_CHECK`) nor a raw user id — only these labels and the
 * inspector's name carried on the review item.
 */
export const DOCUMENT_TYPE_LABELS: Record<InspectorDocumentKind, string> = {
  INSURANCE: 'Insurance',
  POLICE_CHECK: 'Police check',
};

export const STATUS_LABELS: Record<InspectorDocumentSubmissionStatus, string> = {
  IN_REVIEW: 'In review',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
};

/** Status chip colours (shape+colour, never colour alone — the label carries the meaning). */
export const STATUS_CHIP: Record<InspectorDocumentSubmissionStatus, { bg: string; text: string }> = {
  IN_REVIEW: { bg: '#FFF3E0', text: 'var(--color-text-primary)' },
  APPROVED: { bg: '#C8E6C9', text: 'var(--color-text-primary)' },
  REJECTED: { bg: '#FFCDD2', text: 'var(--color-text-primary)' },
};

export function documentTypeLabel(type: InspectorDocumentKind): string {
  return DOCUMENT_TYPE_LABELS[type];
}

export function statusLabel(status: InspectorDocumentSubmissionStatus): string {
  return STATUS_LABELS[status];
}
