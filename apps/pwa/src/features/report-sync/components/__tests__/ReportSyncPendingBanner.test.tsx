import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test-utils';
import { ReportSyncPendingBanner } from '../ReportSyncPendingBanner';

const mockClearMutate = vi.fn();
let mockIsPending = false;
vi.mock('../../hooks/useReportSync', () => ({
  useClearReportSyncPending: () => ({ mutate: mockClearMutate, isPending: mockIsPending }),
}));

let mockOnline = true;
vi.mock('@/hooks/useIsOnline', () => ({ useIsOnline: () => mockOnline }));
vi.mock('@/hooks/useEffectiveTimezone', () => ({ useEffectiveTimezone: () => 'Australia/Sydney' }));

describe('ReportSyncPendingBanner', () => {
  beforeEach(() => {
    mockClearMutate.mockReset();
    mockIsPending = false;
    mockOnline = true;
  });

  it('shows the awaiting-sync indicator with the declared-at time', () => {
    renderWithProviders(
      <ReportSyncPendingBanner appointmentId="apt-1" declaredAt="2026-03-19T23:00:00.000Z" />,
    );
    expect(screen.getByTestId('report-sync-pending-banner')).toBeInTheDocument();
    expect(screen.getByText('Report awaiting sync')).toBeInTheDocument();
    // 23:00 UTC = 10:00 next day in Sydney (AEDT, +11). Assert the Sydney parts
    // loosely so ICU separator drift across Node versions doesn't flake this.
    expect(screen.getByTestId('report-sync-pending-banner')).toHaveTextContent(/20 Mar/);
    expect(screen.getByTestId('report-sync-pending-banner')).toHaveTextContent(/10:00/);
  });

  it('clears the flag when "Mark as synced" is clicked', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <ReportSyncPendingBanner appointmentId="apt-1" declaredAt="2026-03-19T23:00:00.000Z" />,
    );
    await user.click(screen.getByTestId('report-sync-mark-synced'));
    expect(mockClearMutate).toHaveBeenCalledWith('apt-1', expect.any(Object));
  });

  it('disables the action and explains when offline', async () => {
    mockOnline = false;
    const user = userEvent.setup();
    renderWithProviders(
      <ReportSyncPendingBanner appointmentId="apt-1" declaredAt="2026-03-19T23:00:00.000Z" />,
    );
    expect(screen.getByTestId('report-sync-mark-synced')).toBeDisabled();
    expect(screen.getByTestId('report-sync-offline-note')).toBeInTheDocument();
    await user.click(screen.getByTestId('report-sync-mark-synced'));
    expect(mockClearMutate).not.toHaveBeenCalled();
  });
});
