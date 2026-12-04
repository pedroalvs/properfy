import { screen, within } from '@testing-library/react';
import { renderWithProviders } from '@/test-utils';
import { StopCard } from '../StopCard';
import { formatCallLabel } from '../CallContactLink';
import { buildStop } from '../../__fixtures__/day-plan';

describe('StopCard', () => {
  it('next variant shows the label, ETA, address, meta and Navigate', () => {
    renderWithProviders(
      <StopCard
        variant="next"
        stop={buildStop({
          eta: '2026-11-04T21:00:00.000Z', // 08:00 Sydney
          travelS: 600,
          distanceM: 4700,
        })}
      />,
    );
    expect(screen.getByText('NEXT INSPECTION')).toBeInTheDocument();
    expect(screen.getByText('ETA 8:00 am')).toBeInTheDocument();
    expect(screen.getByText('12 King St, Surry Hills NSW 2010')).toBeInTheDocument();
    expect(screen.getByText('Window 8:00 am – 5:00 pm · 10 min · 4.7 km')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Navigate to 12 King St, Surry Hills NSW 2010 \(opens maps\)/ }),
    ).toBeInTheDocument();
  });

  it('next variant no longer renders Call inline (it lives in the action-bar menu now)', () => {
    renderWithProviders(<StopCard variant="next" stop={buildStop()} />);
    expect(screen.queryByRole('link', { name: /^Call / })).toBeNull();
  });

  it('row variant lets the address wrap to two lines instead of truncating', () => {
    renderWithProviders(
      <StopCard
        variant="row"
        stop={buildStop({ propertyAddress: '2/246 Willoughby Rd, Naremburn NSW 2065' })}
      />,
    );
    const address = screen.getByText('2/246 Willoughby Rd, Naremburn NSW 2065');
    expect(address).toHaveClass('line-clamp-2');
    expect(address).not.toHaveClass('truncate');
  });

  it('next variant renders the IN PROGRESS label and chips', () => {
    renderWithProviders(
      <StopCard
        variant="next"
        stop={buildStop({
          executionStatus: 'IN_PROGRESS',
          executed: true,
          keyRequired: true,
          alerts: { hasOpenIssue: false, keyRequired: true, hasKeyLocation: false, hasRestrictions: false },
          meetingLocation: 'Front desk',
          waitS: 1500,
          lateS: 900,
        })}
      />,
    );
    expect(screen.getByText('IN PROGRESS')).toBeInTheDocument();
    expect(screen.getByText('Key required')).toBeInTheDocument();
    expect(screen.getByText('Meet at: Front desk')).toBeInTheDocument();
    expect(screen.getByText('Wait 25 min for window')).toBeInTheDocument();
    expect(screen.getByText('Arrives after window')).toBeInTheDocument();
  });

  it('next variant renders the alert badges from stop.alerts (maintenance, key location, restrictions)', () => {
    renderWithProviders(
      <StopCard
        variant="next"
        stop={buildStop({
          alerts: { hasOpenIssue: true, keyRequired: true, hasKeyLocation: true, hasRestrictions: true },
        })}
      />,
    );
    expect(screen.getByTestId('alert-badge-issue')).toHaveTextContent('Maintenance issue');
    expect(screen.getByTestId('alert-badge-key-required')).toHaveTextContent('Key required');
    expect(screen.getByTestId('alert-badge-key-location')).toHaveTextContent('Key location');
    expect(screen.getByTestId('alert-badge-restrictions')).toHaveTextContent('Access restrictions');
  });

  it('next variant never leaks restriction text — the badge is presence-only', () => {
    renderWithProviders(
      <StopCard
        variant="next"
        stop={buildStop({
          alerts: { hasOpenIssue: false, keyRequired: false, hasKeyLocation: false, hasRestrictions: true },
        })}
      />,
    );
    const badge = screen.getByTestId('alert-badge-restrictions');
    expect(badge.textContent?.trim()).toBe('Access restrictions');
  });

  it('next variant shows no alert badges when every alert flag is false', () => {
    renderWithProviders(<StopCard variant="next" stop={buildStop()} />);
    expect(screen.queryByTestId('alert-badge-issue')).toBeNull();
    expect(screen.queryByTestId('alert-badge-key-required')).toBeNull();
    expect(screen.queryByTestId('alert-badge-key-location')).toBeNull();
    expect(screen.queryByTestId('alert-badge-restrictions')).toBeNull();
  });

  it('row variant: number, address, suburb·window, ETA, and body links to the detail', () => {
    renderWithProviders(
      <StopCard
        variant="row"
        stop={buildStop({
          sequence: 2,
          appointmentId: '22222222-2222-4222-8222-222222222222',
          propertyAddress: '2/246 Willoughby Rd',
          suburb: 'Naremburn',
          eta: '2026-11-04T22:01:00.000Z', // 09:01 Sydney
        })}
      />,
    );
    const item = screen.getByRole('article', { name: 'Stop 2, 2/246 Willoughby Rd, ETA 9:01 am' });
    const link = within(item).getByRole('link');
    expect(link).toHaveAttribute('href', '/schedule/22222222-2222-4222-8222-222222222222');
    expect(within(item).getByText(/Naremburn · 8:00 am – 5:00 pm/)).toBeInTheDocument();
  });

  it('row variant shows Done / In progress instead of an ETA', () => {
    const { rerender } = renderWithProviders(
      <StopCard variant="row" stop={buildStop({ appointmentStatus: 'DONE', executed: true })} />,
    );
    expect(screen.getByText('Done')).toBeInTheDocument();
    rerender(<StopCard variant="row" stop={buildStop({ executionStatus: 'IN_PROGRESS', executed: true })} />);
    expect(screen.getByText('In progress')).toBeInTheDocument();
  });

  it('row variant notes missing coordinates', () => {
    renderWithProviders(<StopCard variant="row" stop={buildStop({ missingCoordinates: true })} />);
    expect(screen.getByText('Location not found for this address')).toBeInTheDocument();
  });

  it('shows the tenant observation when present, in both variants', () => {
    const note = 'Call 30 minutes before arriving';
    const { rerender } = renderWithProviders(
      <StopCard variant="next" stop={buildStop({ rentalTenantNote: note })} />,
    );
    expect(screen.getByText('Tenant note:')).toBeInTheDocument();
    expect(screen.getByText(note)).toBeInTheDocument();

    rerender(<StopCard variant="row" stop={buildStop({ rentalTenantNote: note })} />);
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it('omits the tenant note line when there is no note', () => {
    renderWithProviders(<StopCard variant="next" stop={buildStop({ rentalTenantNote: null })} />);
    expect(screen.queryByText('Tenant note:')).not.toBeInTheDocument();
  });

  it('never nests an interactive element inside the body link', () => {
    const { container } = renderWithProviders(
      <StopCard variant="next" stop={buildStop()} />,
    );
    expect(container.querySelector('a a')).toBeNull();
    expect(container.querySelector('button button')).toBeNull();
    expect(container.querySelector('a button')).toBeNull();
  });
});

describe('formatCallLabel', () => {
  it('includes the contact role in parentheses', () => {
    expect(
      formatCallLabel({ name: 'Sam Lee', phone: '+61412345678', role: 'PROPERTY_MANAGER' }),
    ).toBe('Call Sam Lee (property manager)');
  });

  it('omits the parenthetical for the OTHER role', () => {
    expect(formatCallLabel({ name: 'Sam Lee', phone: '+61412345678', role: 'OTHER' })).toBe(
      'Call Sam Lee',
    );
  });
});
