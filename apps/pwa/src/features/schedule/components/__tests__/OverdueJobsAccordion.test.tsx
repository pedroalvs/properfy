import { render, screen } from '@testing-library/react';
import type { InspectorAppointment } from '../../types';
import { OverdueJobsAccordion } from '../OverdueJobsAccordion';

// Stub the card: this test is about the accordion wrapper, not the card body
// (which has its own tests and needs the full provider stack).
vi.mock('../AppointmentCard', () => ({
  AppointmentCard: ({ appointment }: { appointment: { id: string } }) => (
    <div data-testid={`overdue-card-${appointment.id}`} />
  ),
}));

const TODAY = '2026-11-05';

function appt(id: string): InspectorAppointment {
  return { id } as InspectorAppointment;
}

describe('OverdueJobsAccordion', () => {
  it('renders nothing when there are no overdue jobs', () => {
    const { container } = render(<OverdueJobsAccordion appointments={[]} today={TODAY} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('is collapsed by default (the <details> has no open attribute)', () => {
    render(<OverdueJobsAccordion appointments={[appt('a'), appt('b')]} today={TODAY} />);
    const details = screen.getByTestId('overdue-accordion');
    expect(details.tagName).toBe('DETAILS');
    expect(details).not.toHaveAttribute('open');
  });

  it('shows the count in the summary, pluralised', () => {
    const { rerender } = render(
      <OverdueJobsAccordion appointments={[appt('a'), appt('b')]} today={TODAY} />,
    );
    expect(screen.getByText('2 incomplete jobs from previous days')).toBeInTheDocument();

    rerender(<OverdueJobsAccordion appointments={[appt('a')]} today={TODAY} />);
    expect(screen.getByText('1 incomplete job from previous days')).toBeInTheDocument();
  });

  it('renders a card for every overdue appointment inside the disclosure', () => {
    render(<OverdueJobsAccordion appointments={[appt('a'), appt('b')]} today={TODAY} />);
    expect(screen.getByTestId('overdue-card-a')).toBeInTheDocument();
    expect(screen.getByTestId('overdue-card-b')).toBeInTheDocument();
  });
});
