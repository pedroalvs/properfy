import { describe, it, expect, vi } from 'vitest';
import type { AuthContext } from '@properfy/shared';
import { AuthorizationService } from '../../../../../shared/domain/authorization.service';
import { ForbiddenError } from '../../../../../shared/domain/errors';
import { PresignInspectorDocumentUseCase } from '../presign-inspector-document.use-case';
import { ListMyInspectorDocumentSubmissionsUseCase } from '../list-my-inspector-document-submissions.use-case';
import { InspectorDocumentMimeNotAllowedError } from '../../../domain/inspector-document.errors';
import type { InspectorDocumentSubmissionRecord } from '../../../domain/inspector-document-submission.repository';

const INSP: AuthContext = { userId: 'u-1', tenantId: null, role: 'INSP', branchId: null, inspectorId: 'insp-1' };
const CL: AuthContext = { userId: 'cl', tenantId: 't', role: 'CL_ADMIN', branchId: null, inspectorId: null };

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

function rec(over: Partial<InspectorDocumentSubmissionRecord>): InspectorDocumentSubmissionRecord {
  return {
    id: 'sub', inspectorId: 'insp-1', documentType: 'INSURANCE', fileKey: 'k', fileName: 'f.pdf',
    sizeBytes: 1, declaredExpiresAt: '2027-01-01', status: 'IN_REVIEW', rejectedReason: null,
    submittedAt: new Date('2026-12-01T00:00:00Z'), reviewedByUserId: null, reviewedAt: null,
    confirmedAt: null, createdAt: new Date('2026-12-01T00:00:00Z'), updatedAt: new Date('2026-12-01T00:00:00Z'),
    ...over,
  };
}

describe('PresignInspectorDocumentUseCase', () => {
  const audit = { log: vi.fn() };
  const authz = new AuthorizationService(audit as never);
  const clock = { now: () => new Date('2026-12-02T10:00:00Z') };

  it('presigns an upload, creates the pending row, and returns the URL + key', async () => {
    const repo = makeRepo();
    repo.createPending.mockResolvedValue(rec({}));
    const storage = { createSignedUploadUrl: vi.fn().mockResolvedValue({ url: 'https://signed', storageKey: 'ignored' }), headObject: vi.fn(), getObjectBytes: vi.fn(), createSignedDownloadUrl: vi.fn(), deleteObject: vi.fn() };
    const useCase = new PresignInspectorDocumentUseCase(repo as never, storage as never, authz, audit as never, clock);

    const result = await useCase.execute({
      actor: INSP,
      input: { documentType: 'INSURANCE', mimeType: 'application/pdf', fileName: 'cert.pdf', declaredExpiresAt: '2027-01-01' },
    });

    expect(result.uploadUrl).toBe('https://signed');
    expect(result.storageKey).toMatch(/^inspector-documents\/insp-1\/insurance\/.+\.pdf$/);
    expect(repo.createPending).toHaveBeenCalledWith(
      expect.objectContaining({ inspectorId: 'insp-1', documentType: 'INSURANCE', declaredExpiresAt: '2027-01-01' }),
    );
    expect(storage.createSignedUploadUrl).toHaveBeenCalledWith('inspection-assets', result.storageKey, 900, 'application/pdf');
  });

  it('rejects a disallowed MIME type', async () => {
    const repo = makeRepo();
    const storage = { createSignedUploadUrl: vi.fn(), headObject: vi.fn(), getObjectBytes: vi.fn(), createSignedDownloadUrl: vi.fn(), deleteObject: vi.fn() };
    const useCase = new PresignInspectorDocumentUseCase(repo as never, storage as never, authz, audit as never, clock);

    await expect(
      useCase.execute({ actor: INSP, input: { documentType: 'INSURANCE', mimeType: 'application/x-msdownload', fileName: 'x.exe', declaredExpiresAt: '2027-01-01' } }),
    ).rejects.toBeInstanceOf(InspectorDocumentMimeNotAllowedError);
    expect(storage.createSignedUploadUrl).not.toHaveBeenCalled();
    expect(repo.createPending).not.toHaveBeenCalled();
  });

  it('denies a non-inspector actor', async () => {
    const repo = makeRepo();
    const storage = { createSignedUploadUrl: vi.fn(), headObject: vi.fn(), getObjectBytes: vi.fn(), createSignedDownloadUrl: vi.fn(), deleteObject: vi.fn() };
    const useCase = new PresignInspectorDocumentUseCase(repo as never, storage as never, authz, audit as never, clock);

    await expect(
      useCase.execute({ actor: CL, input: { documentType: 'INSURANCE', mimeType: 'application/pdf', fileName: 'c.pdf', declaredExpiresAt: '2027-01-01' } }),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('ListMyInspectorDocumentSubmissionsUseCase', () => {
  const audit = { log: vi.fn() };
  const authz = new AuthorizationService(audit as never);

  it('returns only confirmed submissions for the authenticated inspector', async () => {
    const repo = makeRepo();
    repo.listByInspector.mockResolvedValue([
      rec({ id: 'confirmed', confirmedAt: new Date('2026-12-01T01:00:00Z') }),
      rec({ id: 'unconfirmed-presign', confirmedAt: null }),
    ]);
    const useCase = new ListMyInspectorDocumentSubmissionsUseCase(repo as never, authz);

    const result = await useCase.execute({ actor: INSP });

    expect(repo.listByInspector).toHaveBeenCalledWith('insp-1');
    expect(result.submissions.map((s) => s.id)).toEqual(['confirmed']);
  });
});
