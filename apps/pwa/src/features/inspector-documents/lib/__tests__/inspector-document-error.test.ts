import { describe, it, expect } from 'vitest';
import { FILE_STORAGE_UNAVAILABLE_MESSAGE } from '@properfy/shared';
import { ApiError } from '@/lib/api-error';
import { DocumentUploadError, inspectorDocumentErrorMessage } from '../inspector-document-error';

describe('inspectorDocumentErrorMessage', () => {
  it('returns the upload-failure message for the PUT sentinel', () => {
    expect(inspectorDocumentErrorMessage(new DocumentUploadError())).toMatch(/upload/i);
  });

  it('maps a network error to the offline message', () => {
    expect(inspectorDocumentErrorMessage(new TypeError('Failed to fetch'))).toMatch(/offline/i);
  });

  it('maps 503 to the shared storage-unavailable message', () => {
    const err = new ApiError(503, 'nope', 'STORAGE_NOT_CONFIGURED');
    expect(inspectorDocumentErrorMessage(err)).toBe(FILE_STORAGE_UNAVAILABLE_MESSAGE);
  });

  it('maps a 5xx to a generic retry message with no internals', () => {
    const err = new ApiError(500, 'stack trace leak', 'INTERNAL');
    const msg = inspectorDocumentErrorMessage(err);
    expect(msg).toMatch(/try again/i);
    expect(msg).not.toContain('stack trace leak');
  });

  it('surfaces a deliberate 4xx server message', () => {
    const err = new ApiError(400, 'Expiry date is in the past', 'VALIDATION');
    expect(inspectorDocumentErrorMessage(err)).toBe('Expiry date is in the past');
  });
});
