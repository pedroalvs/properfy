import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test-utils';
import { OverdueJobsLine } from '../OverdueJobsLine';

const mockUseScheduleMonth = vi.fn();
vi.mock('@/features/schedule/hooks/useScheduleMonth', () => ({
  useScheduleMonth: () => mockUseScheduleMonth(),
}));

function withOverdue(count: number) {
  mockUseScheduleMonth.mockReturnValue({
    data: {
      overdueAppointments: Array.from({ length: count }, (_, i) => ({ id: String(i) })),
    },
  });
}

beforeEach(() => {
  mockUseScheduleMonth.mockReset();
});

describe('OverdueJobsLine', () => {
  it('renders nothing when there are no overdue jobs', () => {
    withOverdue(0);
    const { container } = renderWithProviders(<OverdueJobsLine />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('today-overdue-line')).toBeNull();
  });

  it('renders nothing while the month query has no data yet', () => {
    mockUseScheduleMonth.mockReturnValue({ data: undefined });
    const { container } = renderWithProviders(<OverdueJobsLine />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a singular compact line linking to the schedule when one job is overdue', () => {
    withOverdue(1);
    renderWithProviders(<OverdueJobsLine />);
    const line = screen.getByTestId('today-overdue-line');
    expect(line).toHaveTextContent('1 overdue job from previous days');
    expect(line).toHaveAttribute('href', '/schedule');
  });

  it('shows a pluralised count for multiple overdue jobs', () => {
    withOverdue(3);
    renderWithProviders(<OverdueJobsLine />);
    expect(screen.getByTestId('today-overdue-line')).toHaveTextContent(
      '3 overdue jobs from previous days',
    );
  });
});
