import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthContext } from '@properfy/shared';
import { AuthorizationService } from '../../../../../shared/domain/authorization.service';
import { ForbiddenError } from '../../../../../shared/domain/errors';
import { ApproveInspectorDocumentSubmissionUseCase } from '../approve-inspector-document-submission.use-case';
import { RejectInspectorDocumentSubmissionUseCase } from '../reject-inspector-document-submission.use-case';
import { InspectorDocumentAlreadyReviewedError } from '../../../domain/inspector-document.errors';
import type { InspectorDocumentSubmissionRecord } from '../../../domain/inspector-document-submission.repository';

const AM: AuthContext = { userId: 'am-1', tenantId: null, role: 'AM', branchId: null, inspectorId: null };
const CL: AuthContext = { userId: 'cl-1', tenantId: 't-1', role: 'CL_ADMIN', branchId: null, inspectorId: null };

function confirmedRecord(
  over: Partial<InspectorDocumentSubmissionRecord> = {},
): InspectorDocumentSubmissionRecord {
  return {
    id: 'sub-1',
    inspectorId: 'insp-1',
    documentType: 'INSURANCE',
    fileKey: 'inspector-documents/insp-1/insurance/sub-1.pdf',
    fileName: 'cert.pdf',
    sizeBytes: 2048,
    declaredExpiresAt: '2027-01-01',
    status: 'IN_REVIEW',
    rejectedReason: null,
    submittedAt: new Date('2026-12-01T00:00:00Z'),
    reviewedByUserId: null,
    reviewedAt: null,
    confirmedAt: new Date('2026-12-01T01:00:00Z'),
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    ...over,
  };
}

function makeRepo() {
  return {
    createPending: vi.fn(),
    findById: vi.fn(),
    findReviewById: vi.fn(),
    findConfirmedInReview: vi.fn(),
    hasConfirmedInReview: vi.fn(),
    markConfirmed: vi.fn(),
    deleteById: vi.fn(),
    listByInspector: vi.fn(),
    findReviewQueue: vi.fn(),
    markReviewedIfInReview: vi.fn(),
    findUnconfirmedOlderThan: vi.fn(),
  };
}

describe('ApproveInspectorDocumentSubmissionUseCase', () => {
  const audit = { log: vi.fn() };
  const authz = new AuthorizationService(audit as never);
  const clock = { now: () => new Date('2026-12-02T10:00:00Z') };

  beforeEach(() => audit.log.mockReset());

  it('promotes the verified columns in the same transaction and notifies the inspector', async () => {
    const repo = makeRepo();
    repo.findById.mockResolvedValue(confirmedRecord());
    repo.markReviewedIfInReview.mockResolvedValue(true);
    const inspectorRepo = { update: vi.fn().mockResolvedValue(undefined) };
    const notice = { execute: vi.fn().mockResolvedValue({ noticeId: 'n1', created: true }) };
    const useCase = new ApproveInspectorDocumentSubmissionUseCase(
      undefined, repo as never, inspectorRepo as never, authz, audit as never, notice, clock,
    );

    const result = await useCase.execute({ actor: AM, submissionId: 'sub-1', input: {} });

    expect(repo.markReviewedIfInReview).toHaveBeenCalledWith(
      'sub-1',
      expect.objectContaining({ status: 'APPROVED', reviewedByUserId: 'am-1' }),
      undefined,
    );
    expect(inspectorRepo.update).toHaveBeenCalledWith(
      'insp-1',
      expect.objectContaining({
        insuranceFileKey: 'inspector-documents/insp-1/insurance/sub-1.pdf',
        insuranceExpiresAt: new Date('2027-01-01T00:00:00.000Z'),
      }),
      undefined,
    );
    expect(notice.execute).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'INSPECTOR_DOCUMENT_APPROVED', inspectorIds: ['insp-1'] }),
    );
    expect(result.submission.status).toBe('APPROVED');
  });

  it('honours a reviewer-corrected expiry (D5)', async () => {
    const repo = makeRepo();
    repo.findById.mockResolvedValue(confirmedRecord());
    repo.markReviewedIfInReview.mockResolvedValue(true);
    const inspectorRepo = { update: vi.fn().mockResolvedValue(undefined) };
    const useCase = new ApproveInspectorDocumentSubmissionUseCase(
      undefined, repo as never, inspectorRepo as never, authz, audit as never, undefined, clock,
    );

    await useCase.execute({ actor: AM, submissionId: 'sub-1', input: { correctedExpiresAt: '2027-06-30' } });

    expect(inspectorRepo.update).toHaveBeenCalledWith(
      'insp-1',
      expect.objectContaining({ insuranceExpiresAt: new Date('2027-06-30T00:00:00.000Z') }),
      undefined,
    );
  });

  it('CAS: a lost race (already decided) throws AlreadyReviewed and never promotes', async () => {
    const repo = makeRepo();
    repo.findById.mockResolvedValue(confirmedRecord());
    repo.markReviewedIfInReview.mockResolvedValue(false); // another reviewer won
    const inspectorRepo = { update: vi.fn() };
    const useCase = new ApproveInspectorDocumentSubmissionUseCase(
      undefined, repo as never, inspectorRepo as never, authz, audit as never, undefined, clock,
    );

    await expect(
      useCase.execute({ actor: AM, submissionId: 'sub-1', input: {} }),
    ).rejects.toBeInstanceOf(InspectorDocumentAlreadyReviewedError);
    expect(inspectorRepo.update).not.toHaveBeenCalled();
  });

  it('rejects an already-reviewed submission before the transaction (precheck)', async () => {
    const repo = makeRepo();
    repo.findById.mockResolvedValue(confirmedRecord({ status: 'APPROVED' }));
    const inspectorRepo = { update: vi.fn() };
    const useCase = new ApproveInspectorDocumentSubmissionUseCase(
      undefined, repo as never, inspectorRepo as never, authz, audit as never, undefined, clock,
    );

    await expect(
      useCase.execute({ actor: AM, submissionId: 'sub-1', input: {} }),
    ).rejects.toBeInstanceOf(InspectorDocumentAlreadyReviewedError);
    expect(repo.markReviewedIfInReview).not.toHaveBeenCalled();
  });

  it('denies a CL actor (review is AM/OP only)', async () => {
    const repo = makeRepo();
    const inspectorRepo = { update: vi.fn() };
    const useCase = new ApproveInspectorDocumentSubmissionUseCase(
      undefined, repo as never, inspectorRepo as never, authz, audit as never, undefined, clock,
    );

    await expect(
      useCase.execute({ actor: CL, submissionId: 'sub-1', input: {} }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(repo.findById).not.toHaveBeenCalled();
  });
});

describe('RejectInspectorDocumentSubmissionUseCase', () => {
  const audit = { log: vi.fn() };
  const authz = new AuthorizationService(audit as never);
  const clock = { now: () => new Date('2026-12-02T10:00:00Z') };

  it('records the reason via CAS and notifies the inspector', async () => {
    const repo = makeRepo();
    repo.findById.mockResolvedValue(confirmedRecord());
    repo.markReviewedIfInReview.mockResolvedValue(true);
    const notice = { execute: vi.fn().mockResolvedValue({ noticeId: 'n', created: true }) };
    const useCase = new RejectInspectorDocumentSubmissionUseCase(
      undefined, repo as never, authz, audit as never, notice, clock,
    );

    const result = await useCase.execute({
      actor: AM,
      submissionId: 'sub-1',
      input: { reason: 'Expired certificate' },
    });

    expect(repo.markReviewedIfInReview).toHaveBeenCalledWith(
      'sub-1',
      expect.objectContaining({ status: 'REJECTED', rejectedReason: 'Expired certificate' }),
      undefined,
    );
    expect(notice.execute).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'INSPECTOR_DOCUMENT_REJECTED', inspectorIds: ['insp-1'] }),
    );
    expect(result.submission.status).toBe('REJECTED');
    expect(result.submission.rejectedReason).toBe('Expired certificate');
  });

  it('CAS: a lost race throws AlreadyReviewed', async () => {
    const repo = makeRepo();
    repo.findById.mockResolvedValue(confirmedRecord());
    repo.markReviewedIfInReview.mockResolvedValue(false);
    const useCase = new RejectInspectorDocumentSubmissionUseCase(
      undefined, repo as never, authz, audit as never, undefined, clock,
    );

    await expect(
      useCase.execute({ actor: AM, submissionId: 'sub-1', input: { reason: 'x' } }),
    ).rejects.toBeInstanceOf(InspectorDocumentAlreadyReviewedError);
  });
});
