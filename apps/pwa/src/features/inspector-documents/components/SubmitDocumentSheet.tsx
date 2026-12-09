import { useEffect, useRef, useState } from 'react';
import type { InspectorDocumentKind, InspectorDocumentSubmissionStatus } from '@properfy/shared';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { DateField } from '@/components/ui/DateField';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/Sheet';
import { useIsOnline } from '@/hooks/useIsOnline';
import { useSnackbar } from '@/hooks/useSnackbar';
import { useSubmitInspectorDocument } from '../hooks/useSubmitInspectorDocument';
import {
  DOCUMENT_FILE_ACCEPT,
  checkDocumentFile,
  documentFileRejectionMessage,
} from '../lib/document-file-validation';
import { inspectorDocumentErrorMessage } from '../lib/inspector-document-error';
import { DOCUMENT_TYPE_LABELS } from '../lib/labels';

interface SubmitDocumentSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documentType: InspectorDocumentKind;
  /** The current latest submission status for this type (drives the D7 copy). */
  currentStatus?: InspectorDocumentSubmissionStatus;
}

/**
 * Submit / re-submit sheet for one inspector document (online-only). Collects a
 * declared expiry (D5) and a file, then runs presign → PUT → confirm. When a
 * submission is already in review, a note makes clear the new file replaces it
 * (D7). A 503 surfaces the shared storage-unavailable message. The verified value
 * is never touched here — only an AM/OP approval promotes a submission.
 */
export function SubmitDocumentSheet({ open, onOpenChange, documentType, currentStatus }: SubmitDocumentSheetProps) {
  const isOnline = useIsOnline();
  const { showSuccess } = useSnackbar();
  const { submit, isSubmitting } = useSubmitInspectorDocument();

  const [expiresAt, setExpiresAt] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);

  const label = DOCUMENT_TYPE_LABELS[documentType];
  const replacesPending = currentStatus === 'IN_REVIEW';

  // Reset the form each time the sheet opens.
  useEffect(() => {
    if (open) {
      setExpiresAt('');
      setFile(null);
      setFileError(null);
      setError(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }, [open]);

  const handleFile = (next: File | undefined) => {
    if (!next) {
      setFile(null);
      return;
    }
    const rejection = checkDocumentFile(next);
    if (rejection) {
      setFile(null);
      setFileError(documentFileRejectionMessage(rejection));
      // Clear the native input so the rejected filename doesn't linger next to the error.
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setFileError(null);
    setFile(next);
  };

  const canSubmit = isOnline && expiresAt !== '' && file !== null && !isSubmitting;

  const handleSubmit = async () => {
    if (!canSubmit || submittingRef.current || !file) return;
    submittingRef.current = true;
    setError(null);
    try {
      await submit({ documentType, file, declaredExpiresAt: expiresAt });
      onOpenChange(false);
      showSuccess('Document submitted for review.');
    } catch (err) {
      setError(inspectorDocumentErrorMessage(err));
    } finally {
      submittingRef.current = false;
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col">
        <SheetHeader>
          <SheetTitle>
            {replacesPending ? 'Replace' : 'Submit'} {label}
          </SheetTitle>
          <SheetDescription>
            Your current document stays in use until operations approves this one.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-4 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          {!isOnline && (
            <Alert tone="warning" data-testid="submit-document-offline">
              <span>You need a connection to submit a document. Try again when you&apos;re back online.</span>
            </Alert>
          )}

          {replacesPending && (
            <Alert tone="warning" data-testid="submit-document-replace-note">
              <span>You already have a {label} in review. Submitting a new file replaces it.</span>
            </Alert>
          )}

          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-foreground">Expiry date</span>
            <DateField value={expiresAt} onChange={setExpiresAt} aria-label={`${label} expiry date`} />
            <p className="text-xs text-muted-foreground">Required. The date this document is valid until.</p>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-foreground">File</span>
            <input
              ref={fileInputRef}
              type="file"
              accept={DOCUMENT_FILE_ACCEPT}
              disabled={!isOnline}
              aria-label={`${label} file`}
              onChange={(e) => handleFile(e.target.files?.[0])}
              className="text-sm text-foreground file:mr-3 file:rounded-btn file:border-0 file:bg-primary/10 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-primary"
            />
            <p className="text-xs text-muted-foreground">A PDF or an image (JPEG or PNG).</p>
            {fileError && (
              <Alert tone="destructive" data-testid="submit-document-file-error">
                <span>{fileError}</span>
              </Alert>
            )}
          </div>

          {error && (
            <Alert tone="destructive" data-testid="submit-document-error">
              <span>{error}</span>
            </Alert>
          )}
        </div>

        <div className="mt-3 flex shrink-0 flex-col gap-2 pt-1">
          <Button
            variant="primary"
            block
            disabled={!canSubmit}
            loading={isSubmitting}
            onClick={handleSubmit}
            data-testid="submit-document-submit"
          >
            {isSubmitting ? 'Submitting…' : 'Submit for review'}
          </Button>
          <Button variant="outlined" block disabled={isSubmitting} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
