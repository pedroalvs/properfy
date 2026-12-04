import { RefreshCw } from 'lucide-react';
import { ConfirmationSheet } from './ConfirmationSheet';

interface SyncConfirmModalProps {
  onConfirm: () => void;
  onCancel: () => void;
}

export function SyncConfirmModal({ onConfirm, onCancel }: SyncConfirmModalProps) {
  return (
    <ConfirmationSheet
      icon={RefreshCw}
      iconClassName="text-primary"
      title="Is this inspection synced to the Inspection App?"
      description="If it's not synced yet, we'll still complete the job and remind you to sync it later."
      confirmLabel="Yes, it's synced"
      cancelLabel="No — complete & remind me"
      onConfirm={onConfirm}
      onCancel={onCancel}
      testId="sync-confirm-modal"
      confirmTestId="sync-confirm-yes"
      cancelTestId="sync-confirm-no"
    />
  );
}
