import { describe, it, expect } from 'vitest';
import { DOCUMENT_TYPE_LABELS, STATUS_LABELS, documentTypeLabel, statusLabel } from './labels';

describe('inspector-document labels', () => {
  it('maps document types to human labels (never the raw enum)', () => {
    expect(documentTypeLabel('INSURANCE')).toBe('Insurance');
    expect(documentTypeLabel('POLICE_CHECK')).toBe('Police check');
    expect(Object.values(DOCUMENT_TYPE_LABELS)).not.toContain('POLICE_CHECK');
  });

  it('maps submission statuses to human labels', () => {
    expect(statusLabel('IN_REVIEW')).toBe('In review');
    expect(statusLabel('APPROVED')).toBe('Approved');
    expect(statusLabel('REJECTED')).toBe('Rejected');
    expect(Object.values(STATUS_LABELS)).not.toContain('IN_REVIEW');
  });
});
