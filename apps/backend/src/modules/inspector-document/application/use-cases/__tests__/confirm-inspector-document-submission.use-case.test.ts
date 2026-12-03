import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { Prisma } from '@prisma/client';
import { fileTypeFromBuffer } from 'file-type';
import type { AuthContext } from '@properfy/shared';
import { AuthorizationService } from '../../../../../shared/domain/authorization.service';
import { ConfirmInspectorDocumentSubmissionUseCase } from '../confirm-inspector-document-submission.use-case';
import {
  InspectorDocumentContentMismatchError,
  InspectorDocumentObjectNotFoundError,
  InspectorDocumentPendingConflictError,
  InspectorDocumentSubmissionNotFoundError,
  InspectorDocumentTooLargeError,
} from '../../../domain/inspector-document.errors';
import type { InspectorDocumentSubmissionRecord } from '../../../domain/inspector-document-submission.repository';

vi.mock('file-type', () => ({ fileTypeFromBuffer: vi.fn() }));
const mockedSniff = fileTypeFromBuffer as unknown as Mock;

const INSP: AuthContext = {
  userId: 'user-1',
  tenantId: null,
  role: 'INSP',
  branchId: null,
  inspectorId: 'insp-1',
};

function pendingRecord(
  over: Partial<InspectorDocumentSubmissionRecord> = {},
): InspectorDocumentSubmissionRecord {
  return {
    id: 'sub-1',
    inspectorId: 'insp-1',
    documentType: 'INSURANCE',
    fileKey: 'inspector-documents/insp-1/insurance/sub-1.pdf',
    fileName: 'cert.pdf',
    sizeBytes: null,
    declaredExpiresAt: '2027-01-01',
    status: 'IN_REVIEW',
    rejectedReason: null,
    submittedAt: new Date('2026-12-01T00:00:00Z'),
    reviewedByUserId: null,
    reviewedAt: null,
    confirmedAt: null,
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    ...over,
  };
}

function makeDeps() {
  const audit = { log: vi.fn() };
  const repo = {
    createPending: vi.fn(),
    findById: vi.fn(),
    findReviewById: vi.fn(),
    findConfirmedInReview: vi.fn().mockResolvedValue(null),
    hasConfirmedInReview: vi.fn(),
    markConfirmed: vi.fn(),
    deleteById: vi.fn(),
    listByInspector: vi.fn(),
    findReviewQueue: vi.fn(),
    markReviewedIfInReview: vi.fn(),
    findUnconfirmedOlderThan: vi.fn(),
  };
  const storage = {
    createSignedUploadUrl: vi.fn(),
    headObject: vi.fn().mockResolvedValue({ exists: true, sizeBytes: 1024 }),
    getObjectBytes: vi.fn().mockResolvedValue(Buffer.from('%PDF-1.4')),
    createSignedDownloadUrl: vi.fn(),
    deleteObject: vi.fn().mockResolvedValue(undefined),
  };
  const authz = new AuthorizationService(audit as never);
  const clock = { now: () => new Date('2026-12-02T10:00:00Z') };
  const useCase = new ConfirmInspectorDocumentSubmissionUseCase(
    undefined,
    repo as never,
    storage as never,
    authz,
    audit as never,
    clock,
  );
  return { useCase, repo, storage, audit };
}

describe('ConfirmInspectorDocumentSubmissionUseCase', () => {
  beforeEach(() => {
    mockedSniff.mockReset();
    mockedSniff.mockResolvedValue({ mime: 'application/pdf', ext: 'pdf' });
  });

  it('confirms a valid upload and stamps confirmed_at', async () => {
    const { useCase, repo } = makeDeps();
    repo.findById.mockResolvedValue(pendingRecord());
    repo.markConfirmed.mockResolvedValue(
      pendingRecord({ sizeBytes: 1024, confirmedAt: new Date('2026-12-02T10:00:00Z') }),
    );

    const result = await useCase.execute({ actor: INSP, submissionId: 'sub-1' });

    expect(repo.markConfirmed).toHaveBeenCalledWith(
      'sub-1',
      expect.objectContaining({ sizeBytes: 1024 }),
      undefined,
    );
    expect(result.submission.status).toBe('IN_REVIEW');
  });

  it("rejects when the uploaded bytes are not an allowed document type (magic-byte sniff)", async () => {
    const { useCase, repo, storage } = makeDeps();
    repo.findById.mockResolvedValue(pendingRecord());
    mockedSniff.mockResolvedValue({ mime: 'application/zip', ext: 'zip' });

    await expect(useCase.execute({ actor: INSP, submissionId: 'sub-1' })).rejects.toBeInstanceOf(
      InspectorDocumentContentMismatchError,
    );
    expect(repo.markConfirmed).not.toHaveBeenCalled();
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it('rejects when the object exceeds the size cap', async () => {
    const { useCase, repo, storage } = makeDeps();
    repo.findById.mockResolvedValue(pendingRecord());
    storage.headObject.mockResolvedValue({ exists: true, sizeBytes: 999 * 1024 * 1024 });

    await expect(useCase.execute({ actor: INSP, submissionId: 'sub-1' })).rejects.toBeInstanceOf(
      InspectorDocumentTooLargeError,
    );
  });

  it('rejects when the object is missing in storage', async () => {
    const { useCase, repo, storage } = makeDeps();
    repo.findById.mockResolvedValue(pendingRecord());
    storage.headObject.mockResolvedValue({ exists: false, sizeBytes: 0 });

    await expect(useCase.execute({ actor: INSP, submissionId: 'sub-1' })).rejects.toBeInstanceOf(
      InspectorDocumentObjectNotFoundError,
    );
  });

  it("404s on another inspector's submission (self-scope)", async () => {
    const { useCase, repo } = makeDeps();
    repo.findById.mockResolvedValue(pendingRecord({ inspectorId: 'insp-OTHER' }));

    await expect(useCase.execute({ actor: INSP, submissionId: 'sub-1' })).rejects.toBeInstanceOf(
      InspectorDocumentSubmissionNotFoundError,
    );
  });

  it('is idempotent: a second confirm of an already-confirmed row is a no-op', async () => {
    const { useCase, repo } = makeDeps();
    repo.findById.mockResolvedValue(
      pendingRecord({ confirmedAt: new Date('2026-12-02T09:00:00Z'), sizeBytes: 1024 }),
    );

    const result = await useCase.execute({ actor: INSP, submissionId: 'sub-1' });

    expect(repo.markConfirmed).not.toHaveBeenCalled();
    expect(result.submission.id).toBe('sub-1');
  });

  it('D7: replaces a prior confirmed pending of the same type (deletes its row + object)', async () => {
    const { useCase, repo, storage } = makeDeps();
    repo.findById.mockResolvedValue(pendingRecord());
    repo.findConfirmedInReview.mockResolvedValue(
      pendingRecord({ id: 'sub-OLD', fileKey: 'inspector-documents/insp-1/insurance/sub-OLD.pdf', confirmedAt: new Date('2026-11-01T00:00:00Z') }),
    );
    repo.markConfirmed.mockResolvedValue(
      pendingRecord({ sizeBytes: 1024, confirmedAt: new Date('2026-12-02T10:00:00Z') }),
    );

    await useCase.execute({ actor: INSP, submissionId: 'sub-1' });

    expect(repo.deleteById).toHaveBeenCalledWith('sub-OLD', undefined);
    // Superseded object deletion is deferred to after commit.
    expect(storage.deleteObject).toHaveBeenCalledWith(
      'inspection-assets',
      'inspector-documents/insp-1/insurance/sub-OLD.pdf',
    );
    expect(repo.markConfirmed).toHaveBeenCalled();
  });

  it('O1: a concurrent confirm hitting the D7 unique index (P2002) becomes a 409, not a 500', async () => {
    const { useCase, repo, storage } = makeDeps();
    repo.findById.mockResolvedValue(pendingRecord());
    repo.markConfirmed.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    const error = await useCase
      .execute({ actor: INSP, submissionId: 'sub-1' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(InspectorDocumentPendingConflictError);
    expect((error as InspectorDocumentPendingConflictError).code).toBe(
      'INSPECTOR_DOCUMENT_PENDING_CONFLICT',
    );
    // The transaction rolled back, so the deferred superseded-object delete never fires.
    expect(storage.deleteObject).not.toHaveBeenCalled();
  });

  it('does not mask a non-P2002 database error (still surfaces as a 500)', async () => {
    const { useCase, repo } = makeDeps();
    repo.findById.mockResolvedValue(pendingRecord());
    const boom = new Prisma.PrismaClientKnownRequestError('deadlock', {
      code: 'P2034',
      clientVersion: 'test',
    });
    repo.markConfirmed.mockRejectedValue(boom);

    await expect(useCase.execute({ actor: INSP, submissionId: 'sub-1' })).rejects.toBe(boom);
  });
});
