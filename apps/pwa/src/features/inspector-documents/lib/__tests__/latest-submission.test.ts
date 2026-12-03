import { describe, it, expect } from 'vitest';
import type { InspectorDocumentSubmissionSummary } from '@properfy/shared';
import { latestSubmissionByType } from '../latest-submission';

function sub(overrides: Partial<InspectorDocumentSubmissionSummary>): InspectorDocumentSubmissionSummary {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    inspectorId: '22222222-2222-4222-8222-222222222222',
    documentType: 'INSURANCE',
    status: 'IN_REVIEW',
    fileName: 'insurance.pdf',
    declaredExpiresAt: '2027-03-01',
    rejectedReason: null,
    submittedAt: '2026-12-01T10:00:00.000Z',
    reviewedAt: null,
    ...overrides,
  };
}

describe('latestSubmissionByType', () => {
  it('returns an empty map for no submissions', () => {
    expect(latestSubmissionByType([])).toEqual({});
  });

  it('keeps the most recent submission per type', () => {
    const older = sub({ documentType: 'INSURANCE', status: 'REJECTED', submittedAt: '2026-11-01T10:00:00.000Z' });
    const newer = sub({ documentType: 'INSURANCE', status: 'IN_REVIEW', submittedAt: '2026-12-02T10:00:00.000Z' });
    const police = sub({ documentType: 'POLICE_CHECK', status: 'APPROVED', submittedAt: '2026-10-01T10:00:00.000Z' });

    const result = latestSubmissionByType([older, newer, police]);

    expect(result.INSURANCE?.status).toBe('IN_REVIEW');
    expect(result.INSURANCE?.submittedAt).toBe('2026-12-02T10:00:00.000Z');
    expect(result.POLICE_CHECK?.status).toBe('APPROVED');
  });

  it('is order-independent', () => {
    const a = sub({ submittedAt: '2026-12-02T10:00:00.000Z', status: 'IN_REVIEW' });
    const b = sub({ submittedAt: '2026-11-01T10:00:00.000Z', status: 'REJECTED' });
    expect(latestSubmissionByType([a, b]).INSURANCE?.status).toBe('IN_REVIEW');
    expect(latestSubmissionByType([b, a]).INSURANCE?.status).toBe('IN_REVIEW');
  });
});
