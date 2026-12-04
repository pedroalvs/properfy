import type { ReactNode } from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  useClearReportSyncPending,
  useDeclareReportSyncPending,
  useInspectorReportSyncPending,
  REPORT_SYNC_PENDING_LIST_KEY,
} from '../useReportSync';

const mockGET = vi.fn();
const mockPOST = vi.fn();
const mockDELETE = vi.fn();
vi.mock('@/services/api', () => ({
  api: {
    GET: (...args: unknown[]) => mockGET(...args),
    POST: (...args: unknown[]) => mockPOST(...args),
    DELETE: (...args: unknown[]) => mockDELETE(...args),
  },
}));

const MARKER = { data: { appointmentId: 'apt-1', reportSyncPending: { declaredAt: '2026-03-20T00:00:00.000Z' } } };

function wrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('useReportSync hooks', () => {
  beforeEach(() => {
    mockGET.mockReset();
    mockPOST.mockReset();
    mockDELETE.mockReset();
  });

  it('declare POSTs the INSP route and invalidates every affected surface', async () => {
    mockPOST.mockResolvedValue({ data: MARKER, error: undefined });
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useDeclareReportSyncPending(), { wrapper: wrapper(queryClient) });
    await act(async () => {
      await result.current.mutateAsync('apt-1');
    });

    expect(mockPOST).toHaveBeenCalledWith(
      '/v1/inspector/appointments/apt-1/report-sync-pending',
      expect.any(Object),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['inspector', 'appointment', 'apt-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['inspector', 'schedule'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: REPORT_SYNC_PENDING_LIST_KEY });
  });

  it('clear DELETEs the INSP route and invalidates every affected surface', async () => {
    mockDELETE.mockResolvedValue({ data: { data: { appointmentId: 'apt-1', reportSyncPending: null } }, error: undefined });
    const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useClearReportSyncPending(), { wrapper: wrapper(queryClient) });
    await act(async () => {
      await result.current.mutateAsync('apt-1');
    });

    expect(mockDELETE).toHaveBeenCalledWith(
      '/v1/inspector/appointments/apt-1/report-sync-pending',
      expect.any(Object),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: REPORT_SYNC_PENDING_LIST_KEY });
  });

  it('list GETs the inspector awaiting-sync route', async () => {
    mockGET.mockResolvedValue({ data: { data: { items: [] } }, error: undefined });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { result } = renderHook(() => useInspectorReportSyncPending(), { wrapper: wrapper(queryClient) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(mockGET).toHaveBeenCalledWith('/v1/inspector/report-sync-pending', expect.any(Object));
    expect(result.current.data?.data.items).toEqual([]);
  });
});
