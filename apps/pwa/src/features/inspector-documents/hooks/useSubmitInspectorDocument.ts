import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  InspectorDocumentKind,
  InspectorDocumentSubmissionResultResponse,
  PresignInspectorDocumentResponse,
} from '@properfy/shared';
import { apiPost } from '@/hooks/useApiQuery';
import { generateIdempotencyKey } from '@/lib/idempotency';
import { DocumentUploadError } from '../lib/inspector-document-error';
import { MY_INSPECTOR_DOCUMENTS_KEY } from './useMyInspectorDocuments';

interface SubmitDocumentArgs {
  documentType: InspectorDocumentKind;
  file: File;
  /** Inspector-declared expiry, canonical `YYYY-MM-DD` (D5). */
  declaredExpiresAt: string;
}

const DEFAULT_MIME = 'application/octet-stream';

/**
 * Submit (or re-submit, D7) one inspector document: presign → PUT the bytes to
 * the signed URL → confirm. Online-only like F10 — a plain `fetch` to the signed
 * URL, never the offline queue. On success the own-documents list is invalidated
 * so the card reflects the new "In review" state; a resubmit replaces the pending
 * submission server-side (one pending per type). Throws on any step so the sheet
 * can surface a mapped message.
 */
export function useSubmitInspectorDocument() {
  const queryClient = useQueryClient();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submit = useCallback(
    async ({ documentType, file, declaredExpiresAt }: SubmitDocumentArgs): Promise<void> => {
      setIsSubmitting(true);
      try {
        const mimeType = file.type || DEFAULT_MIME;
        const presign = await apiPost<PresignInspectorDocumentResponse>(
          '/v1/inspectors/me/documents/presign',
          { documentType, mimeType, fileName: file.name, declaredExpiresAt },
        );

        const putRes = await fetch(presign.uploadUrl, {
          method: 'PUT',
          body: file,
          headers: { 'Content-Type': mimeType },
        });
        if (!putRes.ok) throw new DocumentUploadError();

        await apiPost<InspectorDocumentSubmissionResultResponse>(
          '/v1/inspectors/me/documents/confirm',
          { submissionId: presign.submissionId },
          { 'Idempotency-Key': generateIdempotencyKey() },
        );

        await queryClient.invalidateQueries({ queryKey: MY_INSPECTOR_DOCUMENTS_KEY });
      } finally {
        setIsSubmitting(false);
      }
    },
    [queryClient],
  );

  return { submit, isSubmitting };
}
