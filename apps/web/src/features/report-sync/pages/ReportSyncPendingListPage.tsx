import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ListFilterTableTemplate } from '@/components/layout/templates/ListFilterTableTemplate';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useSnackbar } from '@/hooks/useSnackbar';
import { usePermissions } from '@/hooks/usePermissions';
import { getErrorMessage } from '@/lib/api-error';
import { useReportSyncPending } from '../hooks/useReportSyncPending';
import { useResolveReportSync } from '../hooks/useResolveReportSync';
import { ReportSyncPendingTable } from '../components/ReportSyncPendingTable';
import type { ReportSyncPendingOpsItem } from '../types';

const EMPTY_MESSAGE = 'No reports are awaiting sync.';

export function ReportSyncPendingListPage() {
  const navigate = useNavigate();
  const { canPerform } = usePermissions();
  const { showSuccess, showError } = useSnackbar();
  const { data, isLoading, isError, refetch, pagination } = useReportSyncPending();
  const { resolve, isResolving } = useResolveReportSync();

  const [target, setTarget] = useState<ReportSyncPendingOpsItem | null>(null);

  const canResolve = canPerform('report_sync.resolve');

  const openAppointment = useCallback(
    (appointmentId: string) => navigate(`/appointments/${appointmentId}`),
    [navigate],
  );

  const confirmResolve = useCallback(async () => {
    if (!target) return;
    try {
      await resolve(target.appointmentId);
      showSuccess('Marked as synced.');
      setTarget(null);
    } catch (err) {
      showError(getErrorMessage(err));
    }
  }, [target, resolve, showSuccess, showError]);

  const isEmpty = !isLoading && !isError && data.length === 0;

  return (
    <ListFilterTableTemplate title="Reports awaiting sync">
      <p className="-mt-2 mb-4 text-sm text-text-secondary">
        Finished jobs whose external inspection report has not been synced to the client yet
      </p>
      {isEmpty ? (
        <EmptyState title={EMPTY_MESSAGE} />
      ) : (
        <ReportSyncPendingTable
          data={data}
          loading={isLoading}
          error={isError ? "Couldn't load awaiting-sync reports." : undefined}
          onRetryError={refetch}
          pagination={pagination}
          onOpen={openAppointment}
          onResolve={canResolve ? setTarget : undefined}
          emptyMessage={EMPTY_MESSAGE}
        />
      )}

      <ConfirmDialog
        open={target !== null}
        onClose={() => setTarget(null)}
        onConfirm={confirmResolve}
        title="Mark report as synced?"
        message={
          target
            ? `This clears the "awaiting sync" flag on appointment ${target.appointmentCode}. Only do this once you have confirmed the external report is synced.`
            : ''
        }
        confirmLabel="Mark as synced"
        variant="warning"
        loading={isResolving}
      />
    </ListFilterTableTemplate>
  );
}
