import type { PrismaClient } from '@prisma/client';
import type {
  AuthContext,
  InspectorDocumentSubmissionResultResponse,
  RejectInspectorDocumentInput,
} from '@properfy/shared';
import { runInTransaction } from '../../../../shared/application/unit-of-work';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { Clock } from '../../../../shared/domain/clock';
import { SystemClock } from '../../../../shared/domain/clock';
import type { AuditService } from '../../../../shared/infrastructure/audit';
import type { Logger } from '../../../../shared/infrastructure/logger';
import type { IInspectorDocumentSubmissionRepository } from '../../domain/inspector-document-submission.repository';
import type { IInspectorDocumentNoticePublisher } from '../../domain/inspector-document-notice.publisher';
import {
  InspectorDocumentAlreadyReviewedError,
  InspectorDocumentSubmissionNotFoundError,
} from '../../domain/inspector-document.errors';
import { documentTypeLabel, toSubmissionSummary } from '../mappers';

const REVIEW_ACTION = 'inspector_document.review';

export interface RejectInspectorDocumentCommand {
  actor: AuthContext;
  submissionId: string;
  input: RejectInspectorDocumentInput;
  requestId?: string;
}

export class RejectInspectorDocumentSubmissionUseCase {
  constructor(
    private readonly prisma: PrismaClient | undefined,
    private readonly repo: IInspectorDocumentSubmissionRepository,
    private readonly authorizationService: AuthorizationService,
    private readonly audit: AuditService,
    private readonly noticePublisher?: IInspectorDocumentNoticePublisher,
    private readonly clock: Clock = new SystemClock(),
    private readonly logger?: Logger,
  ) {}

  async execute(
    command: RejectInspectorDocumentCommand,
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

    const reason = input.reason.trim();
    const now = this.clock.now();

    const result = await runInTransaction(this.prisma, async ({ tx, defer }) => {
      // CAS (FR-006): a decided submission cannot be re-rejected.
      const transitioned = await this.repo.markReviewedIfInReview(
        submissionId,
        {
          status: 'REJECTED',
          reviewedByUserId: actor.userId,
          reviewedAt: now,
          rejectedReason: reason,
        },
        tx,
      );
      if (!transitioned) throw new InspectorDocumentAlreadyReviewedError();

      defer(async () => {
        this.audit.log({
          action: 'inspector_document.rejected',
          actorType: 'USER',
          actorId: actor.userId,
          entityType: 'InspectorDocumentSubmission',
          entityId: submissionId,
          tenantId: null,
          after: { documentType: submission.documentType, inspectorId: submission.inspectorId },
          reason,
          requestId,
        });
      });

      return toSubmissionSummary({
        ...submission,
        status: 'REJECTED',
        rejectedReason: reason,
        reviewedByUserId: actor.userId,
        reviewedAt: now,
      });
    });

    if (this.noticePublisher) {
      const label = documentTypeLabel(submission.documentType);
      try {
        await this.noticePublisher.execute({
          type: 'INSPECTOR_DOCUMENT_REJECTED',
          inspectorIds: [submission.inspectorId],
          title: 'Document needs attention',
          body: `Your ${label} was not approved: ${reason}. Please submit an updated document.`,
          dedupeKey: `inspector-document-rejected:${submissionId}`,
          requestId,
        });
      } catch (err) {
        this.logger?.warn({ submissionId, err }, 'failed to publish document-rejected notice');
      }
    }

    return { submission: result };
  }
}
