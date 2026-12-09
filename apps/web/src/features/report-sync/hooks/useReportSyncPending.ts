import { useState } from 'react';
import type { DataTablePagination } from '@/components/data/DataTable';
import { usePaginatedQuery } from '@/hooks/useApiQuery';
import type { ReportSyncPendingOpsItem } from '../types';

export interface UseReportSyncPendingReturn {
  data: ReportSyncPendingOpsItem[];
  isLoading: boolean;
  isError: boolean;
  refetch: () => void;
  pagination: DataTablePagination;
}

const DEFAULT_PAGE_SIZE = 20;

/**
 * AM/OP list of jobs awaiting external report sync (#8). Paginated; the backend
 * sorts the still-pending markers (longest-waiting first) and never returns an
 * inspector coordinate (root §7.9). Any clear/resolve invalidates the
 * `['report-sync-pending']` key so the list refreshes.
 */
export function useReportSyncPending(): UseReportSyncPendingReturn {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const query = usePaginatedQuery<ReportSyncPendingOpsItem>(
    ['report-sync-pending'],
    '/v1/report-sync-pending',
    { page, pageSize },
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
    pagination,
  };
}
