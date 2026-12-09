import { useState } from 'react';
import { formatCivilDate } from '@properfy/shared';
import type { InspectorDocumentKind, InspectorDocumentSubmissionSummary } from '@properfy/shared';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { SubmitDocumentSheet } from './SubmitDocumentSheet';
import { DOCUMENT_TYPE_LABELS, SUBMISSION_STATUS_LABELS, SUBMISSION_STATUS_TONE } from '../lib/labels';

interface DocumentTypeCardProps {
  documentType: InspectorDocumentKind;
  /** The latest submission for this type, if the inspector has submitted one. */
  submission?: InspectorDocumentSubmissionSummary;
  /** When offline, the submit action is hidden (the read-only card is the fallback). */
  canSubmit: boolean;
}

/**
 * One document type (Insurance / Police check): its latest submission status and
 * the submit / re-submit action. The verified "on file / expiry" value lives in
 * the read-only details card below — this card owns the inspector's write path.
 */
export function DocumentTypeCard({ documentType, submission, canSubmit }: DocumentTypeCardProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const label = DOCUMENT_TYPE_LABELS[documentType];

  // "Re-submit" once there is anything to replace or correct; otherwise "Submit".
  const actionLabel = submission ? 'Re-submit' : 'Submit';

  return (
    <div
      className="flex flex-col gap-3 rounded-card border border-border bg-card p-4 shadow-sm"
      data-testid={`document-card-${documentType}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-bold text-foreground">{label}</h3>
          {submission ? (
            <p className="mt-0.5 text-sm text-muted-foreground">
              Expiry you declared: {formatCivilDate(submission.declaredExpiresAt)}
            </p>
          ) : (
            <p className="mt-0.5 text-sm text-muted-foreground">Not submitted yet.</p>
          )}
        </div>
        {submission && (
          <Badge tone={SUBMISSION_STATUS_TONE[submission.status]}>
            {SUBMISSION_STATUS_LABELS[submission.status]}
          </Badge>
        )}
      </div>

      {submission?.status === 'REJECTED' && submission.rejectedReason && (
        <Alert tone="destructive" data-testid={`document-rejected-${documentType}`}>
          <span>Rejected: {submission.rejectedReason}</span>
        </Alert>
      )}

      {canSubmit && (
        <Button
          variant="outlined"
          block
          onClick={() => setSheetOpen(true)}
          data-testid={`document-submit-${documentType}`}
        >
          {actionLabel}
        </Button>
      )}

      <SubmitDocumentSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        documentType={documentType}
        currentStatus={submission?.status}
      />
    </div>
  );
}
