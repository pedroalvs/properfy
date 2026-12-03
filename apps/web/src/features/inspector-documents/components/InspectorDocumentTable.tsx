import { PLATFORM_TIMEZONE, formatCivilDate } from '@properfy/shared';
import { DataTable, type DataTableColumn, type DataTablePagination } from '@/components/data/DataTable';
import { StatusChip } from '@/components/ui/StatusChip';
import { formatInstantDateTime } from '@/lib/format-date';
import { DOCUMENT_TYPE_LABELS, STATUS_CHIP, STATUS_LABELS } from '../lib/labels';
import type { InspectorDocumentReviewItem } from '../types';

interface InspectorDocumentTableProps {
  data: InspectorDocumentReviewItem[];
  loading: boolean;
  error?: string;
  onRetryError?: () => void;
  pagination: DataTablePagination;
  onOpen: (id: string) => void;
  emptyMessage: string;
}

export function InspectorDocumentTable({
  data,
  loading,
  error,
  onRetryError,
  pagination,
  onOpen,
  emptyMessage,
}: InspectorDocumentTableProps) {
  const columns: DataTableColumn<InspectorDocumentReviewItem>[] = [
    // The inspector's name is the only identity rendered — never the raw id.
    { key: 'inspector', label: 'Inspector', render: (row) => row.inspectorName },
    {
      key: 'documentType',
      label: 'Document',
      render: (row) => DOCUMENT_TYPE_LABELS[row.documentType],
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => (
        <StatusChip
          label={STATUS_LABELS[row.status]}
          bg={STATUS_CHIP[row.status].bg}
          text={STATUS_CHIP[row.status].text}
        />
      ),
    },
    // Declared expiry is a civil date — rendered dd/mm/yyyy via the shared helper
    // (timezone/locale-independent), never reinterpreted through the browser locale.
    {
      key: 'declaredExpiresAt',
      label: 'Declared expiry',
      render: (row) => formatCivilDate(row.declaredExpiresAt),
    },
    {
      key: 'submittedAt',
      label: 'Submitted',
      render: (row) => formatInstantDateTime(row.submittedAt, PLATFORM_TIMEZONE),
    },
  ];

  return (
    <DataTable
      columns={columns}
      data={data}
      loading={loading}
      error={error}
      onRetryError={onRetryError}
      pagination={pagination}
      onRowClick={(row) => onOpen(row.id)}
      keyExtractor={(row) => row.id}
      emptyMessage={emptyMessage}
    />
  );
}
