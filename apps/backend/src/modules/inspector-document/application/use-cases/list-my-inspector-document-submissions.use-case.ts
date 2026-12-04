import type {
  AuthContext,
  ListMyInspectorDocumentSubmissionsResponse,
} from '@properfy/shared';
import { ForbiddenError } from '../../../../shared/domain/errors';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { IInspectorDocumentSubmissionRepository } from '../../domain/inspector-document-submission.repository';
import { toSubmissionSummary } from '../mappers';

export interface ListMyInspectorDocumentSubmissionsCommand {
  actor: AuthContext;
}

export class ListMyInspectorDocumentSubmissionsUseCase {
  constructor(
    private readonly repo: IInspectorDocumentSubmissionRepository,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async execute(
    command: ListMyInspectorDocumentSubmissionsCommand,
  ): Promise<ListMyInspectorDocumentSubmissionsResponse> {
    const { actor } = command;
    this.authorizationService.assertRoles(actor, ['INSP'], {
      action: 'inspector_document.submit',
      entityType: 'InspectorDocumentSubmission',
    });
    const inspectorId = actor.inspectorId;
    if (!inspectorId) {
      throw new ForbiddenError('INSP_ONLY', 'This action requires an inspector principal');
    }

    const records = await this.repo.listByInspector(inspectorId);
    // Only confirmed submissions are real — an unconfirmed presign is not yet a
    // submission the inspector made (no file was validated).
    return {
      submissions: records
        .filter((r) => r.confirmedAt !== null)
        .map(toSubmissionSummary),
    };
  }
}
