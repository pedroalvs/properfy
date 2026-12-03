import type { PrismaClient } from '@prisma/client';
import type {
  ApproveInspectorDocumentInput,
  AuthContext,
  InspectorDocumentKind,
  InspectorDocumentSubmissionResultResponse,
} from '@properfy/shared';
import { runInTransaction } from '../../../../shared/application/unit-of-work';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { Clock } from '../../../../shared/domain/clock';
import { SystemClock } from '../../../../shared/domain/clock';
import type { AuditService } from '../../../../shared/infrastructure/audit';
import type { Logger } from '../../../../shared/infrastructure/logger';
import type { IInspectorRepository } from '../../../inspector/domain/inspector.repository';
import type { IInspectorDocumentSubmissionRepository } from '../../domain/inspector-document-submission.repository';
import type { IInspectorDocumentNoticePublisher } from '../../domain/inspector-document-notice.publisher';
import {
  InspectorDocumentAlreadyReviewedError,
  InspectorDocumentSubmissionNotFoundError,
} from '../../domain/inspector-document.errors';
import { civilDateToDbDate, documentTypeLabel, toSubmissionSummary } from '../mappers';

const REVIEW_ACTION = 'inspector_document.review';

export interface ApproveInspectorDocumentCommand {
  actor: AuthContext;
  submissionId: string;
  input: ApproveInspectorDocumentInput;
  requestId?: string;
}

export class ApproveInspectorDocumentSubmissionUseCase {
  constructor(
    private readonly prisma: PrismaClient | undefined,
    private readonly repo: IInspectorDocumentSubmissionRepository,
    private readonly inspectorRepo: IInspectorRepository,
    private readonly authorizationService: AuthorizationService,
    private readonly audit: AuditService,
    private readonly noticePublisher?: IInspectorDocumentNoticePublisher,
    private readonly clock: Clock = new SystemClock(),
    private readonly logger?: Logger,
  ) {}

  async execute(
    command: ApproveInspectorDocumentCommand,
  ): Promise<InspectorDocumentSubmissionResultResponse> {
    const { actor, submissionId, input, requestId } = command;
    this.authorizationService.assertRoles(actor, ['AM', 'OP'], {
      action: REVIEW_ACTION,
      entityType: 'InspectorDocumentSubmission',
    });

    const submission = await this.repo.findById(submissionId);
    if (!submission || submission.confirmedAt === null) {
      throw new InspectorDocumentSubmissionNotFoundError();
    }
    if (submission.status !== 'IN_REVIEW') {
      throw new InspectorDocumentAlreadyReviewedError();
    }

    // The reviewer may correct the inspector-declared expiry (D5); otherwise the
    // declared value is promoted verbatim.
    const expiresAt = input.correctedExpiresAt ?? submission.declaredExpiresAt;
    const now = this.clock.now();
    const isInsurance = submission.documentType === 'INSURANCE';
    const meta = {
      fileKey: submission.fileKey,
      fileName: submission.fileName,
      sizeBytes: submission.sizeBytes,
      submissionId: submission.id,
      verifiedByUserId: actor.userId,
      verifiedAt: now.toISOString(),
      expiresAt,
    } satisfies Record<string, unknown>;

    const result = await runInTransaction(this.prisma, async ({ tx, defer }) => {
      // CAS (FR-006): only the first reviewer flips IN_REVIEW → APPROVED. A false
      // means someone already decided it — no double promotion.
      const transitioned = await this.repo.markReviewedIfInReview(
        submissionId,
        {
          status: 'APPROVED',
          reviewedByUserId: actor.userId,
          reviewedAt: now,
          rejectedReason: null,
        },
        tx,
      );
      if (!transitioned) throw new InspectorDocumentAlreadyReviewedError();

      // Promote the verified columns in the SAME transaction. D8: the prior
      // verified file is NOT deleted — its old object stays referenced by the
      // prior APPROVED submission row (retained compliance history); only the
      // live verified pointer moves to the new file.
      const expiryDate = civilDateToDbDate(expiresAt);
      await this.inspectorRepo.update(
        submission.inspectorId,
        isInsurance
          ? { insuranceFileKey: submission.fileKey, insuranceExpiresAt: expiryDate, insuranceMetaJson: meta }
          : { policeCheckFileKey: submission.fileKey, policeCheckExpiresAt: expiryDate, policeCheckMetaJson: meta },
        tx,
      );

      defer(async () => {
        this.audit.log({
          action: 'inspector_document.approved',
          actorType: 'USER',
          actorId: actor.userId,
          entityType: 'InspectorDocumentSubmission',
          entityId: submissionId,
          tenantId: null,
          after: {
            documentType: submission.documentType,
            inspectorId: submission.inspectorId,
            expiresAt,
            correctedExpiry: input.correctedExpiresAt !== undefined,
          },
          requestId,
        });
      });

      return toSubmissionSummary({
        ...submission,
        status: 'APPROVED',
        reviewedByUserId: actor.userId,
        reviewedAt: now,
      });
    });

    await this.notifyInspector(submission.inspectorId, submission.documentType, submissionId, requestId);
    return { submission: result };
  }

  private async notifyInspector(
    inspectorId: string,
    documentType: InspectorDocumentKind,
    submissionId: string,
    requestId?: string,
  ): Promise<void> {
    if (!this.noticePublisher) return;
    const label = documentTypeLabel(documentType);
    try {
      await this.noticePublisher.execute({
        type: 'INSPECTOR_DOCUMENT_APPROVED',
        inspectorIds: [inspectorId],
        title: 'Document approved',
        body: `Your ${label} was approved.`,
        dedupeKey: `inspector-document-approved:${submissionId}`,
        requestId,
      });
    } catch (err) {
      this.logger?.warn({ submissionId, err }, 'failed to publish document-approved notice');
    }
  }
}
