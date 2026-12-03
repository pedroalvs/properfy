import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { FILE_STORAGE_UNAVAILABLE_MESSAGE, PLATFORM_TIMEZONE, formatCivilDate } from '@properfy/shared';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { StatusChip } from '@/components/ui/StatusChip';
import { EmptyState } from '@/components/feedback/EmptyState';
import { ErrorState } from '@/components/feedback/ErrorState';
import { LoadingState } from '@/components/feedback/LoadingState';
import { InfoBanner } from '@/components/feedback/InfoBanner';
import { useSnackbar } from '@/hooks/useSnackbar';
import { formatInstantDateTime } from '@/lib/format-date';
import { useInspectorDocumentDetail } from '../hooks/useInspectorDocumentDetail';
import { useReviewInspectorDocument } from '../hooks/useReviewInspectorDocument';
import { ApproveDocumentDialog } from '../components/ApproveDocumentDialog';
import { RejectDocumentDialog } from '../components/RejectDocumentDialog';
import { DOCUMENT_TYPE_LABELS, STATUS_CHIP, STATUS_LABELS } from '../lib/labels';
import { isImageFileName } from '../lib/preview';

const LIST_PATH = '/inspector-documents';

export function InspectorDocumentDetailPage() {
  const { submissionId } = useParams<{ submissionId: string }>();
  const navigate = useNavigate();
  const { showSuccess, showError } = useSnackbar();
  const { detail, isLoading, isError, notFound, storageUnavailable, refetch } = useInspectorDocumentDetail(
    submissionId ?? null,
  );

  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);

  const { approve, reject, isApproving, isRejecting } = useReviewInspectorDocument(
    submissionId ?? null,
    () => refetch(),
  );

  async function handleApprove(correctedExpiresAt?: string) {
    try {
      await approve(correctedExpiresAt);
      setApproveOpen(false);
      showSuccess('Document approved');
    } catch {
      setApproveOpen(false);
      showError("Couldn't approve the document. Try again.");
    }
  }

  async function handleReject(reason: string) {
    try {
      await reject(reason);
      setRejectOpen(false);
      showSuccess('Document rejected');
    } catch {
      setRejectOpen(false);
      showError("Couldn't reject the document. Try again.");
    }
  }

  if (isLoading) return <LoadingState />;
  if (notFound) {
    return (
      <EmptyState title="Document not found" action={{ label: 'Back to documents', onClick: () => navigate(LIST_PATH) }} />
    );
  }
  if (storageUnavailable) {
    return <ErrorState message={FILE_STORAGE_UNAVAILABLE_MESSAGE} onRetry={refetch} />;
  }
  if (isError || !detail) {
    return <ErrorState message="Couldn't load this document." onRetry={refetch} />;
  }

  const { submission, downloadUrl } = detail;
  const isPending = submission.status === 'IN_REVIEW';
  const showImage = isImageFileName(submission.fileName);

  return (
    <>
      <PageHeader title={`${DOCUMENT_TYPE_LABELS[submission.documentType]} — ${submission.inspectorName}`} backTo={LIST_PATH} />

      <div className="flex items-center gap-2">
        <StatusChip
          label={STATUS_LABELS[submission.status]}
          bg={STATUS_CHIP[submission.status].bg}
          text={STATUS_CHIP[submission.status].text}
        />
      </div>

      {submission.status === 'REJECTED' && submission.rejectedReason && (
        <InfoBanner variant="warning" className="mt-3">
          Rejected: {submission.rejectedReason}
        </InfoBanner>
      )}

      <dl className="mt-4 flex flex-col gap-1 text-sm text-text-secondary">
        <div>Inspector: {submission.inspectorName}</div>
        <div>Document: {DOCUMENT_TYPE_LABELS[submission.documentType]}</div>
        <div>Declared expiry: {formatCivilDate(submission.declaredExpiresAt)}</div>
        <div>Submitted: {formatInstantDateTime(submission.submittedAt, PLATFORM_TIMEZONE)}</div>
        {submission.reviewedAt && <div>Reviewed: {formatInstantDateTime(submission.reviewedAt, PLATFORM_TIMEZONE)}</div>}
      </dl>

      <div className="mt-4">
        {showImage ? (
          <div className="flex flex-col gap-2">
            <img
              src={downloadUrl}
              alt={`Submitted ${DOCUMENT_TYPE_LABELS[submission.documentType]} document`}
              className="max-h-[32rem] max-w-full rounded border border-border-light object-contain"
            />
            <a
              href={downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-primary hover:underline"
            >
              Open full size
            </a>
          </div>
        ) : (
          <a
            href={downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-sm text-primary hover:underline"
          >
            <i className="mdi mdi-file-pdf-box text-base" aria-hidden="true" />
            Open document
          </a>
        )}
      </div>

      {isPending && (
        <div className="mt-6 flex gap-3">
          <Button onClick={() => setApproveOpen(true)}>Approve</Button>
          <Button variant="secondary" onClick={() => setRejectOpen(true)}>
            Reject
          </Button>
        </div>
      )}

      <ApproveDocumentDialog
        open={approveOpen}
        declaredExpiresAt={submission.declaredExpiresAt}
        loading={isApproving}
        onClose={() => setApproveOpen(false)}
        onConfirm={handleApprove}
      />
      <RejectDocumentDialog
        open={rejectOpen}
        loading={isRejecting}
        onClose={() => setRejectOpen(false)}
        onConfirm={handleReject}
      />
    </>
  );
}
