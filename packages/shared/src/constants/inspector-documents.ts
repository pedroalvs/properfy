/**
 * Inspector document upload (D-#27) — shared constants and the single storage-key
 * grammar. Backend presign/confirm build and validate keys only through these
 * helpers, so the key ↔ submission binding has one source of truth. Reuses the
 * F10 private bucket `inspection-assets` (not a new bucket) under a dedicated
 * `inspector-documents/` prefix.
 */
import { PROPERTY_FILE_STORAGE_BUCKET, extensionForMime } from './property-files';
import type { InspectorDocumentKind } from '../schemas/inspector';

/** Reused F10 private bucket (D-#27 stores under the `inspector-documents/` prefix). */
export const INSPECTOR_DOCUMENT_STORAGE_BUCKET = PROPERTY_FILE_STORAGE_BUCKET;

/** Allowed upload MIME types for inspector documents (PDF or a scanned image). */
export const INSPECTOR_DOCUMENT_ALLOWED_MIMES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;

/** Hard cap on an inspector document upload. */
export const INSPECTOR_DOCUMENT_MAX_FILE_SIZE_MB = 20;

/** Days before a verified document's expiry that the reminder fires (D6). */
export const INSPECTOR_DOCUMENT_EXPIRY_REMINDER_DAYS = 30;

export { extensionForMime };

/** Map the document type enum value to its storage-key path segment. */
function documentTypeSegment(documentType: InspectorDocumentKind): string {
  return documentType.toLowerCase();
}

/**
 * Inspector document key: `inspector-documents/{inspectorId}/{type}/{submissionId}.{ext}`
 * where `type` is the lower-cased document type (`insurance` / `police_check`).
 */
export function buildInspectorDocumentStorageKey(params: {
  inspectorId: string;
  documentType: InspectorDocumentKind;
  submissionId: string;
  ext: string;
}): string {
  const { inspectorId, documentType, submissionId, ext } = params;
  return `inspector-documents/${inspectorId}/${documentTypeSegment(documentType)}/${submissionId}.${ext}`;
}

const EXT = '[a-z0-9]+';
const UUID = '[0-9a-fA-F-]{36}';
const INSPECTOR_DOCUMENT_KEY_REGEX = new RegExp(
  `^inspector-documents/(${UUID})/(insurance|police_check)/(${UUID})\\.(${EXT})$`,
);

/** Parse an inspector document key, or `null` if it is not well-formed. */
export function parseInspectorDocumentStorageKey(key: string): {
  inspectorId: string;
  documentType: InspectorDocumentKind;
  submissionId: string;
  ext: string;
} | null {
  const m = INSPECTOR_DOCUMENT_KEY_REGEX.exec(key);
  if (!m) return null;
  const [, inspectorId, typeSegment, submissionId, ext] = m;
  if (!inspectorId || !typeSegment || !submissionId || !ext) return null;
  return {
    inspectorId,
    documentType: typeSegment.toUpperCase() as InspectorDocumentKind,
    submissionId,
    ext,
  };
}
