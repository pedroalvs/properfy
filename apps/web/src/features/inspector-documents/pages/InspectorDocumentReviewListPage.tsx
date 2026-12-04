import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { ListFilterTableTemplate } from '@/components/layout/templates/ListFilterTableTemplate';
import { FilterSegmented } from '@/components/filters/FilterSegmented';
import { FilterSelect } from '@/components/filters/FilterSelect';
import { EmptyState } from '@/components/feedback/EmptyState';
import { useInspectorDocumentReviewQueue } from '../hooks/useInspectorDocumentReviewQueue';
import { InspectorDocumentTable } from '../components/InspectorDocumentTable';
import { DOCUMENT_TYPE_LABELS, STATUS_LABELS } from '../lib/labels';
import type { InspectorDocumentStatusFilter, InspectorDocumentTypeFilter } from '../types';

const STATUS_OPTIONS: Array<{ label: string; value: InspectorDocumentStatusFilter }> = [
  { label: STATUS_LABELS.IN_REVIEW, value: 'IN_REVIEW' },
  { label: STATUS_LABELS.APPROVED, value: 'APPROVED' },
  { label: STATUS_LABELS.REJECTED, value: 'REJECTED' },
  { label: 'All', value: 'all' },
];

const TYPE_OPTIONS = [
  { label: 'All types', value: 'all' },
  { label: DOCUMENT_TYPE_LABELS.INSURANCE, value: 'INSURANCE' },
  { label: DOCUMENT_TYPE_LABELS.POLICE_CHECK, value: 'POLICE_CHECK' },
];

function emptyTitle(status: InspectorDocumentStatusFilter): string {
  if (status === 'IN_REVIEW') return 'Nothing to review';
  if (status === 'APPROVED') return 'No approved documents';
  if (status === 'REJECTED') return 'No rejected documents';
  return 'No documents';
}

export function InspectorDocumentReviewListPage() {
  const navigate = useNavigate();
  const { data, isLoading, isError, refetch, status, setStatus, documentType, setDocumentType, pagination } =
    useInspectorDocumentReviewQueue();

  const openDocument = useCallback((id: string) => navigate(`/inspector-documents/${id}`), [navigate]);

  const isEmpty = !isLoading && !isError && data.length === 0;

  return (
    <ListFilterTableTemplate title="Inspector documents">
      <p className="-mt-2 mb-4 text-sm text-text-secondary">
        Review the insurance and police-check documents inspectors submit
      </p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <FilterSegmented
          label="Status"
          value={status}
          options={STATUS_OPTIONS}
          onChange={(value) => setStatus(value as InspectorDocumentStatusFilter)}
        />
        <FilterSelect
          label="Document type"
          value={documentType}
          options={TYPE_OPTIONS}
          onChange={(value) => setDocumentType(value as InspectorDocumentTypeFilter)}
        />
      </div>
      {isEmpty ? (
        <EmptyState title={emptyTitle(status)} />
      ) : (
        <InspectorDocumentTable
          data={data}
          loading={isLoading}
          error={isError ? "Couldn't load documents." : undefined}
          onRetryError={refetch}
          pagination={pagination}
          onOpen={openDocument}
          emptyMessage={emptyTitle(status)}
        />
      )}
    </ListFilterTableTemplate>
  );
}
