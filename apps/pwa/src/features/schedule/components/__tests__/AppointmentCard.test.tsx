import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { AppointmentCard } from '../AppointmentCard';
import { renderWithProviders } from '@/test-utils';
import { AppointmentStatus, ApiError, RentalTenantConfirmationStatus, ServiceTypeFlowType } from '@properfy/shared';
import type { InspectorAppointment } from '../../types';

vi.mock('@/hooks/useEffectiveTimezone', () => ({
  useEffectiveTimezone: () => 'Australia/Sydney',
}));

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return { ...actual, useNavigate: () => mockNavigate };
});

// Snackbar spies (SnackbarProvider is a passthrough so renderWithProviders works).
const mockShowSuccess = vi.fn();
const mockShowError = vi.fn();
const mockShowInfo = vi.fn();
const mockShowWarning = vi.fn();
vi.mock('@/hooks/useSnackbar', () => ({
  useSnackbar: () => ({
    showSuccess: mockShowSuccess,
    showError: mockShowError,
    showInfo: mockShowInfo,
    showWarning: mockShowWarning,
    dismiss: vi.fn(),
    messages: [],
  }),
  SnackbarProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const mockUseIsOnline = vi.fn();
vi.mock('@/hooks/useIsOnline', () => ({ useIsOnline: () => mockUseIsOnline() }));

const mockCaptureRequiredLocation = vi.fn();
vi.mock('@/features/execution/lib/geolocation', () => ({
  captureRequiredLocation: (...args: unknown[]) => mockCaptureRequiredLocation(...args),
}));

// Control the execution phase + spy the actions the card drives.
const mockCheckIn = vi.fn();
const mockRequestCheckOut = vi.fn();
let mockActions: Record<string, unknown>;
vi.mock('@/features/execution/hooks/useExecutionActions', () => ({
  useExecutionActions: () => mockActions,
}));

// Stub the sheets — they have their own tests; here we only assert they open.
vi.mock('@/features/field-events/components/CantDoSheet', () => ({
  CantDoSheet: ({ open }: { open: boolean }) => <div data-testid="cant-do-sheet" data-open={open} />,
}));
vi.mock('@/features/field-events/components/LateNoticeSheet', () => ({
  LateNoticeSheet: ({ open }: { open: boolean }) => <div data-testid="late-sheet" data-open={open} />,
}));

function makeActions(phase: string): Record<string, unknown> {
  return {
    state: { phase, startedAt: null },
    isRestored: true,
    checkIn: mockCheckIn,
    requestCheckOut: mockRequestCheckOut,
    confirmStep: null,
    confirmSummary: vi.fn(),
    confirmSync: vi.fn(),
    confirmPastTime: vi.fn(),
    cancelConfirm: vi.fn(),
    clearState: vi.fn(),
    proceedToFinish: vi.fn(),
    submit: vi.fn(),
    retry: vi.fn(),
    updateState: vi.fn(),
    isStarting: false,
    isSubmitting: false,
  };
}

const TODAY = '2026-03-18';
const baseAppointment: InspectorAppointment = {
  id: 'apt-1',
  appointmentCode: 'INS-0042',
  propertyAddress: '123 Collins St',
  suburb: 'Melbourne',
  scheduledDate: TODAY,
  timeSlotStart: '09:00',
  timeSlotEnd: '11:00',
  status: AppointmentStatus.SCHEDULED,
  rentalTenantConfirmation: RentalTenantConfirmationStatus.CONFIRMED,
  serviceTypeName: 'Routine Inspection',
  flowType: ServiceTypeFlowType.ROUTINE,
  rentalTenantName: 'John Doe',
  rentalTenantPhone: '+61400000000',
  rentalTenantEmail: 'john@test.com',
  keyRequired: false,
  meetingLocation: null,
  restrictions: null,
  propertyLatitude: -37.8136,
  propertyLongitude: 144.9631,
  notes: null,
  apps: [],
  customFields: [],
};

const LOCATION = { latitude: -37.8, longitude: 144.96, accuracy: 8, capturedAt: '2026-03-18T09:42:00.000+11:00' };

beforeEach(() => {
  mockNavigate.mockClear();
  mockShowSuccess.mockReset();
  mockShowError.mockReset();
  mockShowInfo.mockReset();
  mockCheckIn.mockReset();
  mockRequestCheckOut.mockReset();
  mockCaptureRequiredLocation.mockReset().mockResolvedValue(LOCATION);
  mockUseIsOnline.mockReset().mockReturnValue(true);
  mockActions = makeActions('PRE_START');
});

describe('AppointmentCard — content and structure', () => {
  it('renders details, code, time window and confirmation badge', () => {
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);
    expect(screen.getByText('123 Collins St, Melbourne')).toBeInTheDocument();
    expect(screen.getByTestId('appointment-code')).toHaveTextContent('INS-0042');
    expect(screen.getByText('9:00 am – 11:00 am')).toBeInTheDocument();
    expect(screen.getByTestId('confirmation-badge')).toBeInTheDocument();
  });

  it('lets the service type wrap to two lines instead of truncating (#18)', () => {
    renderWithProviders(
      <AppointmentCard
        appointment={{ ...baseAppointment, serviceTypeName: 'Routine Inspection and Condition Report' }}
        today={TODAY}
      />,
    );
    const title = screen.getByText('Routine Inspection and Condition Report');
    expect(title).toHaveClass('line-clamp-2');
    expect(title).not.toHaveClass('truncate');
  });

  it('navigates to the detail when the card body is tapped, but not when an action is tapped', async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);
    await user.click(screen.getByTestId('appointment-card-apt-1'));
    // Carries the origin tab so the detail keeps Schedule active / backs out to it (C4 #19).
    expect(mockNavigate).toHaveBeenCalledWith('/schedule/apt-1', { state: { from: 'schedule' } });

    mockNavigate.mockClear();
    await user.click(screen.getByTestId('card-more-actions'));
    expect(mockNavigate).not.toHaveBeenCalled();
    // No <button> nested inside another <button>.
    expect(container.querySelectorAll('button button')).toHaveLength(0);
  });

  it('puts the status accent border on the article', () => {
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);
    const article = screen.getByTestId('appointment-card-apt-1').closest('article')!;
    expect(article.className).toContain('border-l-primary');
  });

  it('shows no action bar for DONE / REJECTED / CANCELLED', () => {
    for (const status of [AppointmentStatus.DONE, AppointmentStatus.REJECTED, AppointmentStatus.CANCELLED]) {
      const { unmount } = renderWithProviders(
        <AppointmentCard appointment={{ ...baseAppointment, status }} today={TODAY} />,
      );
      expect(screen.queryByTestId('card-primary-action')).not.toBeInTheDocument();
      expect(screen.queryByTestId('card-more-actions')).not.toBeInTheDocument();
      unmount();
    }
  });

  it('renders the presence-only alert badges from the alerts contract (D-#2)', () => {
    renderWithProviders(
      <AppointmentCard
        appointment={{
          ...baseAppointment,
          alerts: { hasOpenIssue: true, keyRequired: true, hasKeyLocation: true, hasRestrictions: true },
        }}
        today={TODAY}
      />,
    );
    expect(screen.getByTestId('alert-badge-issue')).toHaveTextContent('Maintenance issue');
    expect(screen.getByTestId('alert-badge-key-required')).toHaveTextContent('Key required');
    expect(screen.getByTestId('alert-badge-key-location')).toHaveTextContent('Key location');
    const restrictions = screen.getByTestId('alert-badge-restrictions');
    expect(restrictions).toHaveTextContent('Access restrictions');
    // Presence-only: never the restriction text.
    expect(restrictions.textContent?.trim()).toBe('Access restrictions');
  });

  it('shows no alert badges when alerts are all false or absent', () => {
    const { rerender } = renderWithProviders(
      <AppointmentCard
        appointment={{
          ...baseAppointment,
          alerts: { hasOpenIssue: false, keyRequired: false, hasKeyLocation: false, hasRestrictions: false },
        }}
        today={TODAY}
      />,
    );
    expect(screen.queryByTestId('alert-badge-issue')).toBeNull();
    expect(screen.queryByTestId('alert-badge-key-required')).toBeNull();
    // Absent alerts (e.g. an appointment mapped from the detail endpoint) must not throw.
    rerender(<AppointmentCard appointment={baseAppointment} today={TODAY} />);
    expect(screen.queryByTestId('alert-badge-key-required')).toBeNull();
  });
});

describe('AppointmentCard — check in / out', () => {
  it('shows Check in for a not-started job today and Check out when in progress', () => {
    const { unmount } = renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);
    expect(screen.getByTestId('card-primary-action')).toHaveTextContent('Check in');
    unmount();

    mockActions = makeActions('IN_PROGRESS');
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);
    expect(screen.getByTestId('card-primary-action')).toHaveTextContent('Check out');
  });

  it('shows "View details" (no Check in / menu) on a future day and navigates to the detail (#17)', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AppointmentCard appointment={{ ...baseAppointment, scheduledDate: '2099-01-01' }} today={TODAY} />);
    // A future job is view-only in the list: the action-less green "Check in" is
    // replaced by a "View details" affordance, and the day-only ⋮ menu is gone.
    expect(screen.queryByTestId('card-primary-action')).not.toBeInTheDocument();
    expect(screen.queryByText('Available on inspection day')).not.toBeInTheDocument();
    expect(screen.queryByTestId('card-more-actions')).not.toBeInTheDocument();

    const viewDetails = screen.getByTestId('card-view-details');
    expect(viewDetails).toHaveTextContent('View details');
    mockNavigate.mockClear();
    await user.click(viewDetails);
    expect(mockNavigate).toHaveBeenCalledWith('/schedule/apt-1', { state: { from: 'schedule' } });
  });

  it('allows Check in on a past-due day so an overdue job can still be completed (#13)', () => {
    // A past-date SCHEDULED job must not be stuck behind the future-day gate — the
    // backend accepts a start/finish after the scheduled day (no upper bound).
    renderWithProviders(<AppointmentCard appointment={{ ...baseAppointment, scheduledDate: '2020-01-01' }} today={TODAY} />);
    const primary = screen.getByTestId('card-primary-action');
    expect(primary).toHaveTextContent('Check in');
    expect(primary).not.toBeDisabled();
    expect(screen.queryByText('Available on inspection day')).not.toBeInTheDocument();
  });

  it('checks in with the captured location and confirms with a time', async () => {
    const user = userEvent.setup();
    mockCheckIn.mockResolvedValue({ startedAt: '2026-03-18T09:42:00.000+11:00', outOfRadius: false });
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);

    await user.click(screen.getByTestId('card-primary-action'));

    await waitFor(() => expect(mockCheckIn).toHaveBeenCalledWith(LOCATION));
    expect(mockShowSuccess).toHaveBeenCalledWith('Checked in at 09:42');
  });

  it('warns when the check-in is accepted out of radius (FLAG), via the persistent warning snackbar', async () => {
    const user = userEvent.setup();
    mockCheckIn.mockResolvedValue({ startedAt: '2026-03-18T09:42:00.000+11:00', outOfRadius: true, geolocationDistanceMeters: 640 });
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);

    await user.click(screen.getByTestId('card-primary-action'));

    await waitFor(() =>
      expect(mockShowWarning).toHaveBeenCalledWith(
        "You're 640 m from the property. Operations will see this check-in.",
      ),
    );
    // The out-of-radius notice is a warning, never the neutral info toast.
    expect(mockShowInfo).not.toHaveBeenCalledWith(
      "You're 640 m from the property. Operations will see this check-in.",
    );
  });

  it('surfaces the server message and stays on Check in for a BLOCK 422', async () => {
    const user = userEvent.setup();
    mockCheckIn.mockRejectedValue(new ApiError(422, 'You are 640 m from the property.', 'GEOFENCE_OUT_OF_RADIUS'));
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);

    await user.click(screen.getByTestId('card-primary-action'));

    await waitFor(() => expect(mockShowError).toHaveBeenCalledWith('You are 640 m from the property.'));
    expect(screen.getByTestId('card-primary-action')).toHaveTextContent('Check in');
  });

  it('requires location: a denied capture shows guidance and never calls start', async () => {
    const user = userEvent.setup();
    mockCaptureRequiredLocation.mockRejectedValue(new Error('denied'));
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);

    await user.click(screen.getByTestId('card-primary-action'));

    await waitFor(() =>
      expect(mockShowError).toHaveBeenCalledWith(
        'Location is required to check in. Turn on location access and try again.',
      ),
    );
    expect(mockCheckIn).not.toHaveBeenCalled();
  });

  it('enqueues offline with an offline confirmation', async () => {
    const user = userEvent.setup();
    mockUseIsOnline.mockReturnValue(false);
    mockCheckIn.mockResolvedValue({ startedAt: LOCATION.capturedAt, outOfRadius: false });
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);

    await user.click(screen.getByTestId('card-primary-action'));

    await waitFor(() =>
      expect(mockShowInfo).toHaveBeenCalledWith(
        "You're offline. Check-in saved and will sync automatically.",
      ),
    );
  });
});

describe('AppointmentCard — more actions menu', () => {
  it('offers Running late and Can\'t do for a not-started job today', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);
    await user.click(screen.getByTestId('card-more-actions'));
    expect(screen.getByRole('menuitem', { name: 'Running late' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: "Can't do this job" })).toBeInTheDocument();
  });

  it('hides Running late when the job is in progress', async () => {
    const user = userEvent.setup();
    mockActions = makeActions('IN_PROGRESS');
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);
    await user.click(screen.getByTestId('card-more-actions'));
    expect(screen.queryByRole('menuitem', { name: 'Running late' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: "Can't do this job" })).toBeInTheDocument();
  });

  // #15 — a card check-out shows a universal summary confirm before submitting
  // (the quick card path would otherwise finish silently). The modal reads the
  // target's code, address and window.
  it('renders the check-out summary confirm when a card check-out awaits confirmation (#15)', () => {
    mockActions = makeActions('IN_PROGRESS');
    mockActions.confirmStep = 'SUMMARY';
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);
    expect(screen.getByTestId('checkout-summary-modal')).toBeInTheDocument();
    expect(screen.getByText('Check out of INS-0042?')).toBeInTheDocument();
    expect(screen.getByText('123 Collins St')).toBeInTheDocument();
  });

  it('opens the Can\'t do sheet from the menu', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AppointmentCard appointment={baseAppointment} today={TODAY} />);
    expect(screen.getByTestId('cant-do-sheet')).toHaveAttribute('data-open', 'false');
    await user.click(screen.getByTestId('card-more-actions'));
    await user.click(screen.getByRole('menuitem', { name: "Can't do this job" }));
    expect(screen.getByTestId('cant-do-sheet')).toHaveAttribute('data-open', 'true');
  });
});

describe('AppointmentCard — awaiting tenant confirmation', () => {
  // TODAY is 2026-03-18; the civil day after is 2026-03-19 (T-1 relative to TODAY).
  const TOMORROW = '2026-03-19';
  const unconfirmedToday: InspectorAppointment = {
    ...baseAppointment,
    rentalTenantConfirmation: RentalTenantConfirmationStatus.PENDING,
    scheduledDate: TODAY,
  };

  it('shows the Awaiting-tenant confirmation badge and the urgent "Unconfirmed" flag on the inspection day (T-0)', () => {
    renderWithProviders(<AppointmentCard appointment={unconfirmedToday} today={TODAY} />);
    expect(screen.getByTestId('confirmation-badge')).toHaveTextContent('Awaiting tenant');
    expect(screen.getByTestId('t1-warning')).toBeInTheDocument();
  });

  it('shows the urgent "Unconfirmed" flag for an accepted routine job still pending the day before (T-1)', () => {
    renderWithProviders(
      <AppointmentCard appointment={{ ...unconfirmedToday, scheduledDate: TOMORROW }} today={TODAY} />,
    );
    expect(screen.getByTestId('confirmation-badge')).toHaveTextContent('Awaiting tenant');
    expect(screen.getByTestId('t1-warning')).toBeInTheDocument();
  });

  it('does not show the "Unconfirmed" flag once the tenant has confirmed', () => {
    renderWithProviders(
      <AppointmentCard
        appointment={{ ...baseAppointment, rentalTenantConfirmation: RentalTenantConfirmationStatus.CONFIRMED }}
        today={TODAY}
      />,
    );
    expect(screen.queryByTestId('t1-warning')).not.toBeInTheDocument();
  });

  it('renders the two negative outcomes with distinct tones, kept distinct by label (#10)', () => {
    // NO_RESPONSE (silence past the deadline, an unresolved risk) is the strong
    // red pill (was a weak gray before). UNAVAILABLE (tenant answered they can't
    // make it) is amber — a distinct tone so the two are not confused, and still
    // distinguishable from PENDING (also amber) by label + icon.
    const { rerender } = renderWithProviders(
      <AppointmentCard
        appointment={{ ...baseAppointment, rentalTenantConfirmation: RentalTenantConfirmationStatus.NO_RESPONSE }}
        today={TODAY}
      />,
    );
    const noResponse = screen.getByTestId('confirmation-badge');
    expect(noResponse).toHaveClass('bg-pill-red');
    expect(noResponse).toHaveTextContent('No response');

    rerender(
      <AppointmentCard
        appointment={{ ...baseAppointment, rentalTenantConfirmation: RentalTenantConfirmationStatus.UNAVAILABLE }}
        today={TODAY}
      />,
    );
    const unavailable = screen.getByTestId('confirmation-badge');
    expect(unavailable).toHaveClass('bg-pill-amber');
    expect(unavailable).toHaveTextContent('Unavailable');
  });
});
