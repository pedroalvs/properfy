import type {
  AuthContext,
  InspectorDocumentReviewDetailResponse,
} from '@properfy/shared';
import { INSPECTOR_DOCUMENT_STORAGE_BUCKET } from '@properfy/shared';
import type { IStorageService } from '../../../inspector-execution/domain/storage.service';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { IInspectorDocumentSubmissionRepository } from '../../domain/inspector-document-submission.repository';
import { InspectorDocumentSubmissionNotFoundError } from '../../domain/inspector-document.errors';
import { toReviewItem } from '../mappers';

const REVIEW_ACTION = 'inspector_document.review';
const DOWNLOAD_TTL_SECONDS = 300;

export interface GetInspectorDocumentSubmissionCommand {
  actor: AuthContext;
  submissionId: string;
}

export class GetInspectorDocumentSubmissionUseCase {
  constructor(
    private readonly repo: IInspectorDocumentSubmissionRepository,
    private readonly storage: IStorageService,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async execute(
    command: GetInspectorDocumentSubmissionCommand,
  ): Promise<InspectorDocumentReviewDetailResponse> {
    const { actor, submissionId } = command;
    this.authorizationService.assertRoles(actor, ['AM', 'OP'], {
      action: REVIEW_ACTION,
      entityType: 'InspectorDocumentSubmission',
    });

    const record = await this.repo.findReviewById(submissionId);
    // An unconfirmed presign is not a reviewable submission.
    if (!record || record.confirmedAt === null) {
      throw new InspectorDocumentSubmissionNotFoundError();
    }

    const downloadUrl = await this.storage.createSignedDownloadUrl(
      INSPECTOR_DOCUMENT_STORAGE_BUCKET,
      record.fileKey,
      DOWNLOAD_TTL_SECONDS,
    );

    return { submission: toReviewItem(record), downloadUrl };
  }
}
