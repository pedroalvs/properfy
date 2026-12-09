import { randomUUID } from 'node:crypto';
import type {
  AuthContext,
  PresignInspectorDocumentInput,
  PresignInspectorDocumentResponse,
} from '@properfy/shared';
import {
  buildInspectorDocumentStorageKey,
  extensionForMime,
  INSPECTOR_DOCUMENT_ALLOWED_MIMES,
  INSPECTOR_DOCUMENT_STORAGE_BUCKET,
} from '@properfy/shared';
import { ForbiddenError } from '../../../../shared/domain/errors';
import type { IStorageService } from '../../../inspector-execution/domain/storage.service';
import type { AuthorizationService } from '../../../../shared/domain/authorization.service';
import type { Clock } from '../../../../shared/domain/clock';
import { SystemClock } from '../../../../shared/domain/clock';
import type { AuditService } from '../../../../shared/infrastructure/audit';
import type { IInspectorDocumentSubmissionRepository } from '../../domain/inspector-document-submission.repository';
import { InspectorDocumentMimeNotAllowedError } from '../../domain/inspector-document.errors';

const UPLOAD_TTL_SECONDS = 900;
const SUBMIT_ACTION = 'inspector_document.submit';

export interface PresignInspectorDocumentCommand {
  actor: AuthContext;
  input: PresignInspectorDocumentInput;
  requestId?: string;
}

export class PresignInspectorDocumentUseCase {
  constructor(
    private readonly repo: IInspectorDocumentSubmissionRepository,
    private readonly storage: IStorageService,
    private readonly authorizationService: AuthorizationService,
    private readonly audit: AuditService,
    private readonly clock: Clock = new SystemClock(),
  ) {}

  async execute(
    command: PresignInspectorDocumentCommand,
  ): Promise<PresignInspectorDocumentResponse> {
    const { actor, input, requestId } = command;
    this.authorizationService.assertRoles(actor, ['INSP'], {
      action: SUBMIT_ACTION,
      entityType: 'InspectorDocumentSubmission',
    });
    const inspectorId = actor.inspectorId;
    if (!inspectorId) {
      throw new ForbiddenError('INSP_ONLY', 'This action requires an inspector principal');
    }

    if (!(INSPECTOR_DOCUMENT_ALLOWED_MIMES as readonly string[]).includes(input.mimeType)) {
      throw new InspectorDocumentMimeNotAllowedError(input.mimeType);
    }

    const now = this.clock.now();
    const submissionId = randomUUID();
    const ext = extensionForMime(input.mimeType);
    const storageKey = buildInspectorDocumentStorageKey({
      inspectorId,
      documentType: input.documentType,
      submissionId,
      ext,
    });

    const { url } = await this.storage.createSignedUploadUrl(
      INSPECTOR_DOCUMENT_STORAGE_BUCKET,
      storageKey,
      UPLOAD_TTL_SECONDS,
      input.mimeType,
    );

    await this.repo.createPending({
      id: submissionId,
      inspectorId,
      documentType: input.documentType,
      fileKey: storageKey,
      fileName: input.fileName,
      declaredExpiresAt: input.declaredExpiresAt,
    });

    // Platform-scoped entity (no tenant_id): audit with tenantId null.
    this.audit.log({
      action: 'inspector_document.presigned',
      actorType: 'USER',
      actorId: actor.userId,
      entityType: 'InspectorDocumentSubmission',
      entityId: submissionId,
      tenantId: null,
      after: { documentType: input.documentType, fileName: input.fileName },
      requestId,
    });

    return {
      submissionId,
      uploadUrl: url,
      storageKey,
      expiresAt: new Date(now.getTime() + UPLOAD_TTL_SECONDS * 1000).toISOString(),
    };
  }
}
