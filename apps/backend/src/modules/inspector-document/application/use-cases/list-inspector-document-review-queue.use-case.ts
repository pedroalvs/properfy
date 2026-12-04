import type {
  AuthContext,
  InspectorDocumentReviewQueueResponse,
  ListInspectorDocumentReviewQueueQuery,
} from '@properfy/shared';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { IInspectorDocumentSubmissionRepository } from '../../domain/inspector-document-submission.repository';
import { toReviewItem } from '../mappers';

const REVIEW_ACTION = 'inspector_document.review';

export interface ListInspectorDocumentReviewQueueCommand {
  actor: AuthContext;
  query: ListInspectorDocumentReviewQueueQuery;
}

export class ListInspectorDocumentReviewQueueUseCase {
  constructor(
    private readonly repo: IInspectorDocumentSubmissionRepository,
    private readonly authorizationService: AuthorizationService,
  ) {}

  async execute(
    command: ListInspectorDocumentReviewQueueCommand,
  ): Promise<InspectorDocumentReviewQueueResponse> {
    const { actor, query } = command;
    // Platform-scoped review across all inspectors — AM/OP only (no tenant predicate).
    this.authorizationService.assertRoles(actor, ['AM', 'OP'], {
      action: REVIEW_ACTION,
      entityType: 'InspectorDocumentSubmission',
    });

    // Default view: the pending queue. An explicit status filters to that state.
    const { items, total } = await this.repo.findReviewQueue(
      {
        status: query.status ?? 'IN_REVIEW',
        documentType: query.documentType,
        inspectorId: query.inspectorId,
      },
      { page: query.page, pageSize: query.pageSize, sortOrder: query.sortOrder },
    );

    return {
      data: items.map(toReviewItem),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total,
        totalPages: Math.ceil(total / query.pageSize),
      },
    };
  }
}
