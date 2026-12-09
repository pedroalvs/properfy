import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test-utils';
import { SchedulePage } from '../SchedulePage';

// #17: the Jobs upcoming tab shows only FUTURE days (today's jobs live on the
// Today screen) and a leading "Overdue" slot in the place the current day used to
// hold, selected by default.

vi.mock('@/hooks/useEffectiveTimezone', () => ({
  useEffectiveTimezone: () => 'Australia/Sydney',
}));
vi.mock('@/app/useInstallPrompt', () => ({
  useInstallPrompt: () => ({ isIosSafariEligible: false, canInstall: false }),
}));
vi.mock('../../components/ScheduleOfflineBanner', () => ({ ScheduleOfflineBanner: () => null }));
vi.mock('@/features/execution/components/FailedSyncBanner', () => ({ FailedSyncBanner: () => null }));
vi.mock('@/components/feedback/BaseAddressBanner', () => ({ BaseAddressBanner: () => null }));

const TODAY = '2026-03-18';
const FUTURE_1 = '2026-03-19';
const FUTURE_2 = '2026-03-20';
const PAST = '2026-03-10';

const SCHEDULE_DATA = {
  today: TODAY,
  days: [
    { date: TODAY, count: 2, hasUrgent: false },
    { date: FUTURE_1, count: 1, hasUrgent: false },
    { date: FUTURE_2, count: 0, hasUrgent: false },
  ],
  appointments: [
    { id: 'today-1', scheduledDate: TODAY },
    { id: 'future-1', scheduledDate: FUTURE_1 },
  ],
  overdueAppointments: [{ id: 'overdue-1', scheduledDate: PAST }],
};

vi.mock('../../hooks/useScheduleMonth', () => ({
  useScheduleMonth: () => ({
    data: SCHEDULE_DATA,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}));
vi.mock('../../hooks/useScheduleHistory', () => ({
  useScheduleHistory: () => ({
    items: [],
    total: 0,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
    dataUpdatedAt: 0,
  }),
}));
// Pure day filter (the real hook is a memo over the same predicate).
vi.mock('../../hooks/useScheduleDay', () => ({
  useScheduleDay: (appointments: { scheduledDate: string }[] | undefined, date: string) =>
    (appointments ?? []).filter((a) => a.scheduledDate === date),
}));
// Render just the ids so we can assert which set is listed.
vi.mock('../../components/AppointmentDayList', () => ({
  AppointmentDayList: ({ appointments }: { appointments: { id: string }[] }) => (
    <div data-testid="day-list">{appointments.map((a) => a.id).join(',')}</div>
  ),
}));

describe('SchedulePage — upcoming tab (#17)', () => {
  it('defaults to the Overdue slot and lists overdue jobs', () => {
    renderWithProviders(<SchedulePage />);
    const overdueChip = screen.getByTestId('day-chip-overdue');
    expect(overdueChip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('day-count-overdue')).toHaveTextContent('1');
    expect(screen.getByTestId('day-list')).toHaveTextContent('overdue-1');
  });

  it('excludes today and past days from the strip, keeping only future days', () => {
    renderWithProviders(<SchedulePage />);
    expect(screen.queryByTestId(`day-chip-${TODAY}`)).not.toBeInTheDocument();
    expect(screen.queryByTestId(`day-chip-${PAST}`)).not.toBeInTheDocument();
    expect(screen.getByTestId(`day-chip-${FUTURE_1}`)).toBeInTheDocument();
    expect(screen.getByTestId(`day-chip-${FUTURE_2}`)).toBeInTheDocument();
  });

  it('switches to a future day and lists that day only', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SchedulePage />);
    await user.click(screen.getByTestId(`day-chip-${FUTURE_1}`));
    const list = screen.getByTestId('day-list');
    expect(list).toHaveTextContent('future-1');
    expect(list).not.toHaveTextContent('overdue-1');
  });
});
