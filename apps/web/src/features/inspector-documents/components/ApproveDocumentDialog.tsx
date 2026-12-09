import { useEffect, useId, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { DateInput } from '@/components/forms/DateInput';

interface ApproveDocumentDialogProps {
  open: boolean;
  /** The inspector-declared expiry (civil `YYYY-MM-DD`) that the field prefills with. */
  declaredExpiresAt: string;
  loading?: boolean;
  onClose: () => void;
  /** `correctedExpiresAt` is sent only when the reviewer changed the declared value (D5). */
  onConfirm: (correctedExpiresAt?: string) => void;
}

/**
 * Approve promotes the submission to the verified value. The reviewer may correct
 * the inspector-declared expiry (D5): the field prefills with the declared date,
 * and a correction is sent only when it differs — otherwise the declared date
 * stands. The field is never cleared to empty on confirm (an empty value keeps
 * the declared expiry).
 */
export function ApproveDocumentDialog({
  open,
  declaredExpiresAt,
  loading,
  onClose,
  onConfirm,
}: ApproveDocumentDialogProps) {
  const [expiry, setExpiry] = useState(declaredExpiresAt);
  const fieldId = useId();

  // Reset the field to the declared value each time the dialog opens, so a prior
  // edit never leaks into the next submission's review.
  useEffect(() => {
    if (open) setExpiry(declaredExpiresAt);
  }, [open, declaredExpiresAt]);

  const corrected = expiry !== '' && expiry !== declaredExpiresAt ? expiry : undefined;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Approve document"
      actions={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onConfirm(corrected)} loading={loading}>
            Approve
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-sm text-text-secondary">
        <p>Approving marks this document verified for the inspector.</p>
        <div className="flex flex-col gap-1">
          <label htmlFor={fieldId} className="font-medium text-text-primary">
            Expiry date
          </label>
          <DateInput id={fieldId} value={expiry} onChange={setExpiry} aria-label="Corrected expiry date" />
          <span className="text-xs text-text-muted">
            Prefilled with the inspector&apos;s declared expiry. Change it to correct the date.
          </span>
        </div>
      </div>
    </Dialog>
  );
}
