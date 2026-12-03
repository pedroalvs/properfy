import { useEffect, useId, useState } from 'react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

interface RejectDocumentDialogProps {
  open: boolean;
  loading?: boolean;
  onClose: () => void;
  /** Called with the trimmed, non-empty reason (D9). */
  onConfirm: (reason: string) => void;
}

/**
 * Reject requires a free-text reason (D9). The confirm button stays disabled
 * until the reason has non-whitespace content, so an empty rejection can never be
 * submitted.
 */
export function RejectDocumentDialog({ open, loading, onClose, onConfirm }: RejectDocumentDialogProps) {
  const [reason, setReason] = useState('');
  const fieldId = useId();

  useEffect(() => {
    if (open) setReason('');
  }, [open]);

  const trimmed = reason.trim();

  return (
    <ConfirmDialog
      open={open}
      title="Reject document"
      confirmLabel="Reject"
      variant="danger"
      loading={loading}
      confirmDisabled={trimmed.length === 0}
      onConfirm={() => onConfirm(trimmed)}
      onClose={onClose}
      message={
        <div className="flex flex-col gap-2">
          <label htmlFor={fieldId} className="font-medium text-text-primary">
            Reason for rejection
          </label>
          <textarea
            id={fieldId}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={3}
            maxLength={1000}
            className="w-full rounded border border-border bg-card-bg p-2 text-sm text-text-primary focus:border-primary focus:outline-none"
            placeholder="Tell the inspector what to fix (shown to them)."
          />
        </div>
      }
    />
  );
}
