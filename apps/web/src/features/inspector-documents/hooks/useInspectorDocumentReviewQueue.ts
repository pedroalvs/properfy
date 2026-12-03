import { useCallback, useState } from 'react';
import type { DataTablePagination } from '@/components/data/DataTable';
import { usePaginatedQuery } from '@/hooks/useApiQuery';
import type {
  InspectorDocumentReviewItem,
  InspectorDocumentStatusFilter,
  InspectorDocumentTypeFilter,
} from '../types';

export interface UseInspectorDocumentReviewQueueReturn {
  data: InspectorDocumentReviewItem[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
  status: InspectorDocumentStatusFilter;
  setStatus: (status: InspectorDocumentStatusFilter) => void;
  documentType: InspectorDocumentTypeFilter;
  setDocumentType: (type: InspectorDocumentTypeFilter) => void;
  pagination: DataTablePagination;
}

const DEFAULT_PAGE_SIZE = 20;

/**
 * AM/OP review queue for inspector document submissions. Defaults to the
 * `IN_REVIEW` queue (the backlog awaiting a decision); the status and
 * document-type filters map `'all'` to an omitted query param. Any filter change
 * returns to page 1 so the new result set is requested from the start.
 */
export function useInspectorDocumentReviewQueue(): UseInspectorDocumentReviewQueueReturn {
  const [status, setStatusState] = useState<InspectorDocumentStatusFilter>('IN_REVIEW');
  const [documentType, setDocumentTypeState] = useState<InspectorDocumentTypeFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const setStatus = useCallback((next: InspectorDocumentStatusFilter) => {
    setStatusState(next);
    setPage(1);
  }, []);

  const setDocumentType = useCallback((next: InspectorDocumentTypeFilter) => {
    setDocumentTypeState(next);
    setPage(1);
  }, []);

  const query = usePaginatedQuery<InspectorDocumentReviewItem>(
    ['inspector-documents'],
    '/v1/inspector-documents',
    {
      page,
      pageSize,
      status: status === 'all' ? undefined : status,
      documentType: documentType === 'all' ? undefined : documentType,
    },
  );

  const pagination: DataTablePagination = {
    page,
    pageSize,
    total: query.data?.pagination.total ?? 0,
    onChange: (newPage, newPageSize) => {
      setPage(newPage);
      setPageSize(newPageSize);
    },
  };

  return {
    data: query.data?.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
    status,
    setStatus,
    documentType,
    setDocumentType,
    pagination,
  };
}
