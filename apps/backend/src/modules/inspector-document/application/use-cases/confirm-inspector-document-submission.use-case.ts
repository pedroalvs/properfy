import { Prisma, type PrismaClient } from '@prisma/client';
import { fileTypeFromBuffer } from 'file-type';
import type {
  AuthContext,
  InspectorDocumentSubmissionResultResponse,
} from '@properfy/shared';
import {
  INSPECTOR_DOCUMENT_ALLOWED_MIMES,
  INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB,
  INSPECTOR_DOCUMENT_STORAGE_BUCKET,
} from '@properfy/shared';
import { runInTransaction } from '../../../../shared/application/unit-of-work';
import { ForbiddenError } from '../../../../shared/domain/errors';
import type { IStorageService } from '../../../inspector-execution/domain/storage.service';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { Clock } from '../../../../shared/domain/clock';
import { SystemClock } from '../../../../shared/domain/clock';
import type { AuditService } from '../../../../shared/infrastructure/audit';
import type { Logger } from '../../../../shared/infrastructure/logger';
import type { IInspectorDocumentSubmissionRepository } from '../../domain/inspector-document-submission.repository';
import {
  InspectorDocumentContentMismatchError,
  InspectorDocumentObjectNotFoundError,
  InspectorDocumentPendingConflictError,
  InspectorDocumentSubmissionNotFoundError,
  InspectorDocumentTooLargeError,
} from '../../domain/inspector-document.errors';
import { toSubmissionSummary } from '../mappers';

const SUBMIT_ACTION = 'inspector_document.submit';
// file-type needs ~4 KB; fetch a little more to cover container formats.
const SNIFF_BYTES = 16 * 1024;

export interface ConfirmInspectorDocumentCommand {
  actor: AuthContext;
  submissionId: string;
  requestId?: string;
}

export class ConfirmInspectorDocumentSubmissionUseCase {
  constructor(
    private readonly prisma: PrismaClient | undefined,
    private readonly repo: IInspectorDocumentSubmissionRepository,
    private readonly storage: IStorageService,
    private readonly authorizationService: AuthorizationService,
    private readonly audit: AuditService,
    private readonly clock: Clock = new SystemClock(),
    private readonly logger?: Logger,
  ) {}

  async execute(
    command: ConfirmInspectorDocumentCommand,
  ): Promise<InspectorDocumentSubmissionResultResponse> {
    const { actor, submissionId, requestId } = command;
    this.authorizationService.assertRoles(actor, ['INSP'], {
      action: SUBMIT_ACTION,
      entityType: 'InspectorDocumentSubmission',
    });
    const inspectorId = actor.inspectorId;
    if (!inspectorId) {
      throw new ForbiddenError('INSP_ONLY', 'This action requires an inspector principal');
    }

    const submission = await this.repo.findById(submissionId);
    // Self-scope: another inspector's submission is invisible (404, never reveal it).
    if (!submission || submission.inspectorId !== inspectorId) {
      throw new InspectorDocumentSubmissionNotFoundError();
    }
    // Idempotent: a second confirm of an already-confirmed row is a no-op.
    if (submission.confirmedAt) {
      return { submission: toSubmissionSummary(submission) };
    }

    // Storage validation OUTSIDE the transaction (no S3 I/O while holding a DB conn).
    const head = await this.storage.headObject(INSPECTOR_DOCUMENT_STORAGE_BUCKET, submission.fileKey);
    if (!head.exists) throw new InspectorDocumentObjectNotFoundError();

    const maxBytes = INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB * 1024 * 1024;
    if (head.sizeBytes > maxBytes) {
      throw new InspectorDocumentTooLargeError(INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB);
    }

    const prefix = await this.storage.getObjectBytes(
      INSPECTOR_DOCUMENT_STORAGE_BUCKET,
      submission.fileKey,
      SNIFF_BYTES,
    );
    const detected = await fileTypeFromBuffer(prefix);
    // Verify the real bytes are one of the allowed document types — a forged
    // Content-Type on the signed PUT cannot slip an executable past review.
    if (!detected || !(INSPECTOR_DOCUMENT_ALLOWED_MIMES as readonly string[]).includes(detected.mime)) {
      throw new InspectorDocumentContentMismatchError();
    }

    const now = this.clock.now();

    return runInTransaction(this.prisma, async ({ tx, defer }) => {
      const fresh = await this.repo.findById(submissionId);
      if (!fresh || fresh.inspectorId !== inspectorId) {
        throw new InspectorDocumentSubmissionNotFoundError();
      }
      if (fresh.confirmedAt) {
        return { submission: toSubmissionSummary(fresh) };
      }

      // D7: a newer confirmed submission replaces the inspector's prior pending one
      // for the same type. Delete the old row now (keeps the "one pending per type"
      // partial-unique index clean); drop its object only after commit.
      const superseded = await this.repo.findConfirmedInReview(
        inspectorId,
        fresh.documentType,
        submissionId,
        tx,
      );
      if (superseded) {
        await this.repo.deleteById(superseded.id, tx);
        defer(async () => {
          try {
            await this.storage.deleteObject(
              INSPECTOR_DOCUMENT_STORAGE_BUCKET,
              superseded.fileKey,
            );
          } catch (err) {
            this.logger?.warn(
              { submissionId: superseded.id, err },
              'failed to delete superseded inspector document object',
            );
          }
        });
      }

      let confirmed;
      try {
        confirmed = await this.repo.markConfirmed(
          submissionId,
          { sizeBytes: head.sizeBytes, confirmedAt: now },
          tx,
        );
      } catch (err) {
        // O1: a concurrent confirm of another freshly-presigned submission of the
        // same type won the D7 partial-unique index. Surface a clean 409 (the tx
        // rolls back, so the deferred object delete never runs) rather than a 500.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          throw new InspectorDocumentPendingConflictError();
        }
        throw err;
      }

      defer(async () => {
        this.audit.log({
          action: 'inspector_document.submitted',
          actorType: 'USER',
          actorId: actor.userId,
          entityType: 'InspectorDocumentSubmission',
          entityId: submissionId,
          tenantId: null,
          after: {
            documentType: fresh.documentType,
            fileName: fresh.fileName,
            sizeBytes: head.sizeBytes,
            replacedSubmissionId: superseded?.id ?? null,
          },
          requestId,
        });
      });

      return { submission: toSubmissionSummary(confirmed) };
    });
  }
}
