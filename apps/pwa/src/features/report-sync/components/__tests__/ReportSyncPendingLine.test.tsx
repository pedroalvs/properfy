import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test-utils';
import { ReportSyncPendingLine } from '../ReportSyncPendingLine';

const mockUseScheduleMonth = vi.fn();
vi.mock('@/features/schedule/hooks/useScheduleMonth', () => ({
  useScheduleMonth: () => mockUseScheduleMonth(),
}));

describe('ReportSyncPendingLine', () => {
  beforeEach(() => mockUseScheduleMonth.mockReset());

  it('renders nothing when the count is 0', () => {
    mockUseScheduleMonth.mockReturnValue({ data: { reportSyncPendingCount: 0 } });
    renderWithProviders(<ReportSyncPendingLine />);
    expect(screen.queryByTestId('today-report-sync-line')).not.toBeInTheDocument();
  });

  it('renders nothing when the query has no data yet', () => {
    mockUseScheduleMonth.mockReturnValue({ data: undefined });
    renderWithProviders(<ReportSyncPendingLine />);
    expect(screen.queryByTestId('today-report-sync-line')).not.toBeInTheDocument();
  });

  it('shows the count and links to the awaiting-sync list when ≥ 1', () => {
    mockUseScheduleMonth.mockReturnValue({ data: { reportSyncPendingCount: 3 } });
    renderWithProviders(<ReportSyncPendingLine />);
    const line = screen.getByTestId('today-report-sync-line');
    expect(line).toHaveTextContent('3 reports awaiting sync');
    expect(line).toHaveAttribute('href', '/report-sync');
  });

  it('uses the singular for exactly one', () => {
    mockUseScheduleMonth.mockReturnValue({ data: { reportSyncPendingCount: 1 } });
    renderWithProviders(<ReportSyncPendingLine />);
    expect(screen.getByTestId('today-report-sync-line')).toHaveTextContent('1 report awaiting sync');
  });
});
