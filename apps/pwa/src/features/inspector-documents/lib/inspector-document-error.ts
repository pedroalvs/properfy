import { FILE_STORAGE_UNAVAILABLE_MESSAGE } from '@properfy/shared';
import { getErrorMessage, isNetworkError, toApiError } from '@/lib/api-error';

/** Thrown when the signed-URL PUT itself fails (a non-2xx from storage). */
export class DocumentUploadError extends Error {
  constructor() {
    super('Couldn’t upload the file. Please try again.');
    this.name = 'DocumentUploadError';
  }
}

/**
 * Map an error from an inspector-document presign/PUT/confirm call to a clear,
 * safe message for the upload sheet. Mirrors the F10 `propertyFileErrorMessage`
 * contract so both upload flows read the same way.
 *
 * - the signed-PUT failure sentinel → its own retry message
 * - network/offline → connect-and-retry (the flow is online-only)
 * - 503 → the shared `FILE_STORAGE_UNAVAILABLE_MESSAGE` (storage not configured)
 * - 5xx → generic retry (no internals)
 * - otherwise (400 bad type/size/date, 403, 429) → the server's deliberate,
 *   operator-safe message
 */
export function inspectorDocumentErrorMessage(err: unknown): string {
  if (err instanceof DocumentUploadError) return err.message;
  const apiError = toApiError(err);
  if (isNetworkError(apiError)) return 'You’re offline. Connect and try again.';
  if (apiError.status === 503) return FILE_STORAGE_UNAVAILABLE_MESSAGE;
  if (apiError.status >= 500) return 'Couldn’t complete that. Please try again.';
  return getErrorMessage(err);
}
