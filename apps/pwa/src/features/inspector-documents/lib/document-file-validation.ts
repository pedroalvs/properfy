import {
  INSPECTOR_DOCUMENT_ALLOWED_MIMES,
  INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB,
} from '@properfy/shared';

/**
 * Client-side soft guards for an inspector document file. The **backend is
 * authoritative** (it sniffs magic bytes and checks size at presign/confirm and
 * returns clear rejections); these guards only keep the picker honest and avoid
 * obvious wasted uploads on mobile data.
 */

/** `accept` attribute for the file picker (PDF + scanned image). */
export const DOCUMENT_FILE_ACCEPT = INSPECTOR_DOCUMENT_ALLOWED_MIMES.join(',');

const MAX_FILE_SIZE_BYTES = INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB * 1024 * 1024;

export type DocumentFileRejection = 'type' | 'size';

/**
 * Returns a soft-guard rejection reason, or null when the file looks acceptable.
 * An **empty** `file.type` is allowed through — some pickers report no MIME; the
 * backend sniffs magic bytes and is authoritative, so a soft client hint must not
 * hard-block a file it can't classify.
 */
export function checkDocumentFile(file: { type: string; size: number }): DocumentFileRejection | null {
  if (file.type && !(INSPECTOR_DOCUMENT_ALLOWED_MIMES as readonly string[]).includes(file.type)) {
    return 'type';
  }
  if (file.size > MAX_FILE_SIZE_BYTES) return 'size';
  return null;
}

export function documentFileRejectionMessage(rejection: DocumentFileRejection): string {
  return rejection === 'type'
    ? 'Only a PDF or an image (JPEG or PNG) can be uploaded.'
    : `The file must be under ${INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB} MB.`;
}
