import { PLATFORM_TIMEZONE, formatInstantDateTime } from '@properfy/shared';
import { DataTable, type DataTableColumn, type DataTablePagination } from '@/components/data/DataTable';
import { RowActions } from '@/components/data/RowActions';
import { formatElapsed } from '../lib/elapsed';
import type { ReportSyncPendingOpsItem } from '../types';

interface ReportSyncPendingTableProps {
  data: ReportSyncPendingOpsItem[];
  loading: boolean;
  error?: string;
  onRetryError?: () => void;
  pagination: DataTablePagination;
  /** Open the appointment detail (pointer row click + the code cell is the accessible control). */
  onOpen: (appointmentId: string) => void;
  /** Resolve (mark as synced). Omitted when the viewer lacks `report_sync.resolve`. */
  onResolve?: (row: ReportSyncPendingOpsItem) => void;
  emptyMessage: string;
}

export function ReportSyncPendingTable({
  data,
  loading,
  error,
  onRetryError,
  pagination,
  onOpen,
  onResolve,
  emptyMessage,
}: ReportSyncPendingTableProps) {
  const columns: DataTableColumn<ReportSyncPendingOpsItem>[] = [
    { key: 'agencyName', label: 'Agency', render: (row) => row.agencyName },
    // The inspector's name is the only identity rendered — the ops payload
    // carries NO inspector coordinate (root §7.9).
    { key: 'inspectorName', label: 'Inspector', render: (row) => row.inspectorName ?? '—' },
    {
      key: 'appointmentCode',
      label: 'Appointment',
      // The code is the focusable control that opens the detail, so keyboard users
      // never depend on the row-level pointer click.
      render: (row) => (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(row.appointmentId);
          }}
          className="border-0 bg-transparent p-0 text-left font-medium text-primary [font:inherit] hover:underline"
          aria-label={`Open appointment ${row.appointmentCode}`}
        >
          {row.appointmentCode}
        </button>
      ),
    },
    {
      key: 'declaredAt',
      label: 'Declared',
      render: (row) => formatInstantDateTime(row.declaredAt, PLATFORM_TIMEZONE),
    },
    {
      key: 'elapsedMinutes',
      label: 'Awaiting',
      sortable: true,
      render: (row) => formatElapsed(row.elapsedMinutes),
    },
  ];

  if (onResolve) {
    columns.push({
      key: 'actions',
      label: '',
      align: 'right',
      render: (row) => (
        <RowActions
          actions={[
            {
              icon: 'mdi-check-circle-outline',
              label: `Mark appointment ${row.appointmentCode} as synced`,
              onClick: () => onResolve(row),
            },
          ]}
        />
      ),
    });
  }

  return (
    <DataTable
      columns={columns}
      data={data}
      loading={loading}
      error={error}
      onRetryError={onRetryError}
      pagination={pagination}
      onRowClick={(row) => onOpen(row.appointmentId)}
      keyExtractor={(row) => row.appointmentId}
      emptyMessage={emptyMessage}
    />
  );
}
