import { ClipboardCheck } from 'lucide-react';
import { formatWallTimeRange } from '@properfy/shared';
import { ConfirmationSheet } from './ConfirmationSheet';

interface CheckOutSummaryModalProps {
  appointmentCode: string;
  propertyAddress: string;
  timeSlotStart: string;
  timeSlotEnd: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * #15 — a universal summary confirm shown before a card-driven check-out, so the
 * inspector always sees which job they are checking out of before it submits. The
 * quick card path would otherwise finish silently; the `/execution` wizard already
 * confirms via its `FinishingPanel` and does not render this. Reuses the shared
 * `ConfirmationSheet` (focus trap, Escape, overlay-click → onCancel). Shows the job
 * code, address and booked window — everything `ExecutionActionTarget` carries.
 */
export function CheckOutSummaryModal({
  appointmentCode,
  propertyAddress,
  timeSlotStart,
  timeSlotEnd,
  onConfirm,
  onCancel,
}: CheckOutSummaryModalProps) {
  return (
    <ConfirmationSheet
      icon={ClipboardCheck}
      iconClassName="text-primary"
      title={`Check out of ${appointmentCode}?`}
      description={
        <>
          <span className="block">{propertyAddress}</span>
          <span className="block">{formatWallTimeRange(timeSlotStart, timeSlotEnd)}</span>
        </>
      }
      confirmLabel="Check out"
      cancelLabel="Not yet"
      onConfirm={onConfirm}
      onCancel={onCancel}
      testId="checkout-summary-modal"
      confirmTestId="checkout-summary-confirm"
      cancelTestId="checkout-summary-cancel"
    />
  );
}
