import { ConflictError, NotFoundError, ValidationError } from '../../../shared/domain/errors';

export class InspectorDocumentSubmissionNotFoundError extends NotFoundError {
  constructor() {
    super('INSPECTOR_DOCUMENT_SUBMISSION_NOT_FOUND', 'Document submission not found');
  }
}

export class InspectorDocumentMimeNotAllowedError extends ValidationError {
  constructor(mimeType: string) {
    super(`Unsupported file type: ${mimeType}`, undefined, 'INSPECTOR_DOCUMENT_MIME_NOT_ALLOWED');
  }
}

export class InspectorDocumentInvalidKeyError extends ValidationError {
  constructor() {
    super('Invalid document storage key', undefined, 'INSPECTOR_DOCUMENT_KEY_INVALID');
  }
}

export class InspectorDocumentObjectNotFoundError extends ValidationError {
  constructor() {
    super(
      'Uploaded document object was not found in storage',
      undefined,
      'INSPECTOR_DOCUMENT_OBJECT_NOT_FOUND',
    );
  }
}

export class InspectorDocumentTooLargeError extends ValidationError {
  constructor(maxFileSizeMb: number) {
    super(
      `Document exceeds the ${maxFileSizeMb} MB limit`,
      undefined,
      'INSPECTOR_DOCUMENT_TOO_LARGE',
    );
  }
}

/** Magic-byte sniff: the uploaded bytes do not match the declared/allowed type. */
export class InspectorDocumentContentMismatchError extends ValidationError {
  constructor() {
    super(
      'The uploaded file content does not match an allowed document type',
      undefined,
      'INSPECTOR_DOCUMENT_CONTENT_MISMATCH',
    );
  }
}

/**
 * CAS guard (FR-006): the submission is no longer IN_REVIEW when a reviewer tries
 * to approve/reject it — a second reviewer already decided it. Prevents double
 * promotion of the verified value.
 */
export class InspectorDocumentAlreadyReviewedError extends ConflictError {
  constructor() {
    super(
      'INSPECTOR_DOCUMENT_ALREADY_REVIEWED',
      'This document submission has already been reviewed',
    );
  }
}

/**
 * Concurrency (O1): two submissions of the same type were confirmed at once. The
 * D7 partial-unique index rejects the second as a Prisma P2002; we surface it as
 * a clean 409 (not a raw 500) so the client can re-fetch the current pending and
 * retry instead of seeing an opaque server error.
 */
export class InspectorDocumentPendingConflictError extends ConflictError {
  constructor() {
    super(
      'INSPECTOR_DOCUMENT_PENDING_CONFLICT',
      'Another document of this type is already pending review',
    );
  }
}
