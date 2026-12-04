import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AppointmentStatus, RentalTenantConfirmationStatus, ServiceTypeFlowType } from '@properfy/shared';
import { render } from '@testing-library/react';
import { AppointmentDetailPage } from '../AppointmentDetailPage';

const mockUseInspectorAppointment = vi.fn();
const mockUseLocalExecutionState = vi.fn();
const mockUsePropertyIssues = vi.fn();

vi.mock('@/features/schedule/hooks/useInspectorAppointment', () => ({
  useInspectorAppointment: (...args: unknown[]) => mockUseInspectorAppointment(...args),
}));

// property-files is consumed by the top "Check on this inspection" block (issues)
// and the bottom Files section. Stub it so neither needs a QueryClient/network here.
vi.mock('@/features/property-files', () => ({
  PropertyFilesSection: () => <div data-testid="property-files-section" />,
  IssueCard: ({ issue }: { issue: { id: string; reason: string } }) => (
    <div data-testid={`issue-card-${issue.id}`}>{issue.reason}</div>
  ),
  usePropertyIssues: () => mockUsePropertyIssues(),
}));

vi.mock('@/features/execution/hooks/useLocalExecutionState', () => ({
  useLocalExecutionState: (...args: unknown[]) => mockUseLocalExecutionState(...args),
}));

// The page formats the "You reported…" date in the effective timezone; pin it to
// Sydney (useEffectiveTimezone reads useAuth, which has no provider in this test).
vi.mock('@/hooks/useEffectiveTimezone', () => ({
  useEffectiveTimezone: () => 'Australia/Sydney',
}));

// ContactsSection reads useAuth to sign SMS templates; there is no provider here.
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { name: 'Test Inspector' } }),
}));

// The field-event sheets have their own tests and need a QueryClient; stub them.
vi.mock('@/features/field-events/components/CantDoSheet', () => ({
  CantDoSheet: ({ open }: { open: boolean }) => <div data-testid="cant-do-sheet" data-open={open} />,
}));
vi.mock('@/features/field-events/components/LateNoticeSheet', () => ({
  LateNoticeSheet: ({ open }: { open: boolean }) => <div data-testid="late-sheet" data-open={open} />,
}));

vi.mock('@/components/shell/TopBar', () => ({
  TopBar: ({
    title,
    backHideOnWide,
    backTo,
  }: {
    title: string;
    backHideOnWide?: boolean;
    backTo?: string;
  }) => (
    <div
      data-testid="topbar"
      data-back-hide-on-wide={backHideOnWide ? 'true' : 'false'}
      data-back-to={backTo}
    >
      {title}
    </div>
  ),
}));

vi.mock('@/components/feedback/LoadingState', () => ({
  LoadingState: () => <div>Loading</div>,
}));

vi.mock('@/components/feedback/ErrorState', () => ({
  ErrorState: ({ message }: { message: string }) => <div>{message}</div>,
}));

vi.mock('@/components/ui/StatusChip', () => ({
  StatusChip: ({ status }: { status?: string }) => <div>{status ?? 'chip'}</div>,
}));

vi.mock('../../components/RentalTenantConfirmationBanner', () => ({
  RentalTenantConfirmationBanner: () => <div>Tenant confirmation</div>,
}));

vi.mock('../../components/PropertyAddressSection', () => ({
  PropertyAddressSection: ({ address }: { address: string }) => <div>{address}</div>,
}));

// ContactsSection and RestrictionsSection are rendered for real (covered here
// via role labels/badges assertions and by their own component tests).

vi.mock('../../components/KeyDetailsSection', () => ({
  KeyDetailsSection: () => <div>Key details</div>,
}));

vi.mock('../../components/StartInspectionButton', () => ({
  StartInspectionButton: ({ resume }: { resume?: boolean }) => (
    <div data-testid="start-inspection-cta">{resume ? 'Resume check-out' : 'Check in'}</div>
  ),
}));

type Entry = string | { pathname: string; state?: { from: string } };

function renderPage(entry: Entry = '/schedule/apt-1') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/schedule/:appointmentId" element={<AppointmentDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

const appointmentData = {
  data: {
    id: 'apt-1',
    appointmentCode: 'INS-0099',
    propertyAddress: '123 Main St',
    suburb: 'Brunswick',
    scheduledDate: '2026-03-25',
    timeSlotStart: '09:00',
    timeSlotEnd: '11:00',
    status: AppointmentStatus.SCHEDULED,
    rentalTenantConfirmation: RentalTenantConfirmationStatus.CONFIRMED,
    serviceTypeName: 'Routine Inspection',
    flowType: ServiceTypeFlowType.ROUTINE,
    rentalTenantName: 'John Tenant',
    rentalTenantPhone: null,
    rentalTenantEmail: null,
    keyRequired: false,
    meetingLocation: null,
    restrictions: null,
    propertyLatitude: null,
    propertyLongitude: null,
    notes: null,
    rentalTenantNote: null,
    observation: null,
    customFields: [],
  },
};

describe('AppointmentDetailPage', () => {
  beforeEach(() => {
    mockUseInspectorAppointment.mockReset();
    mockUseLocalExecutionState.mockReset();
    mockUsePropertyIssues
      .mockReset()
      .mockReturnValue({ issues: [], isLoading: false, isError: false, refetch: vi.fn() });

    mockUseInspectorAppointment.mockReturnValue({
      data: appointmentData,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    mockUseLocalExecutionState.mockReturnValue({
      state: { phase: 'PRE_START' },
      isRestored: true,
    });
  });

  it('displays the appointment code in the header', () => {
    renderPage();
    expect(screen.getByTestId('appointment-code')).toHaveTextContent('INS-0099');
  });

  it('hides the whole action bar (Check in + Can\'t do) for a future-dated job (#17)', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: { data: { ...appointmentData.data, scheduledDate: '2099-01-01' } },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    renderPage();
    // A future job is view-only until its inspection day.
    expect(screen.queryByTestId('detail-action-bar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('detail-more-actions')).not.toBeInTheDocument();
  });

  it('keeps the TopBar back chevron hidden on wide (close comes from the pane frame)', () => {
    // On tablet the master is always visible, so the detail hides its back chevron (backHideOnWide)
    // and the TwoPaneLayout frame owns the close. TopBar.test locks that the prop -> md:hidden.
    renderPage();
    expect(screen.getByTestId('topbar')).toHaveAttribute('data-back-hide-on-wide', 'true');
  });

  it('lets the header reflow so it cannot overflow horizontally (280px / 200% zoom)', () => {
    renderPage();
    // Left text block can shrink below its content width (min-w-0) instead of
    // forcing the row wider than the viewport.
    const leftBlock = screen.getByTestId('appointment-code').parentElement!;
    expect(leftBlock.className).toContain('min-w-0');
    // The row wraps, so the shrink-0 StatusChip drops below when space is tight.
    expect(leftBlock.parentElement!.className).toContain('flex-wrap');
  });

  it('shows start CTA for scheduled appointments with no local progress', () => {
    renderPage();
    expect(screen.getByTestId('start-inspection-cta')).toHaveTextContent('Check in');
  });

  it('fixes the action bar above the nav on phone and keeps it sticky in the pane on tablet (C2 #7)', () => {
    // Phone: the whole page scrolls under the fixed bottom nav, so the bar is
    // `fixed` just above it (`bottom-nav-clear`, safe-area included). Tablet: the
    // detail pane owns its scroll, so the bar reverts to `md:sticky` within it.
    renderPage();
    const bar = screen.getByTestId('detail-action-bar');
    expect(bar.className).toContain('fixed');
    expect(bar.className).toContain('bottom-nav-clear');
    expect(bar.className).toContain('inset-x-0');
    expect(bar.className).toContain('md:sticky');
    expect(bar.className).toContain('md:bottom-0');
    expect(bar.className).toContain('bg-background');
  });

  it('reserves bottom space on phone so the fixed bar never covers content (C2 #7)', () => {
    renderPage();
    const root = screen.getByTestId('appointment-detail-page');
    expect(root.className).toContain('pb-28');
    expect(root.className).toContain('md:pb-0');
  });

  describe('tab-aware back fallback (C4 #19)', () => {
    it('sets backTo to the Today tab when opened from Today', () => {
      renderPage({ pathname: '/schedule/apt-1', state: { from: 'today' } });
      expect(screen.getByTestId('topbar')).toHaveAttribute('data-back-to', '/today');
    });

    it('sets backTo to the Schedule tab when opened from Schedule', () => {
      renderPage({ pathname: '/schedule/apt-1', state: { from: 'schedule' } });
      expect(screen.getByTestId('topbar')).toHaveAttribute('data-back-to', '/schedule');
    });

    it('falls back to the Schedule list on a deep link with no origin state', () => {
      renderPage('/schedule/apt-1');
      expect(screen.getByTestId('topbar')).toHaveAttribute('data-back-to', '/schedule');
    });
  });

  it('shows resume CTA when there is local execution in progress', () => {
    mockUseLocalExecutionState.mockReturnValue({
      state: { phase: 'IN_PROGRESS' },
      isRestored: true,
    });

    renderPage();

    expect(screen.getByTestId('start-inspection-cta')).toHaveTextContent('Resume check-out');
  });

  it('shows overdue banner when appointment is overdue', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: { ...appointmentData.data, isOverdue: true },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    renderPage();

    expect(screen.getByTestId('overdue-banner')).toBeInTheDocument();
    expect(screen.getByText(/Past date.*scheduled date has passed.*Attend to this first/)).toBeInTheDocument();
  });

  it('does not show overdue banner when appointment is not overdue', () => {
    renderPage();

    expect(screen.queryByTestId('overdue-banner')).not.toBeInTheDocument();
  });

  it('renders the Observation section when an observation is present', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: { ...appointmentData.data, observation: 'Gate code is 4321' },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    renderPage();

    expect(screen.getByText('Observation')).toBeInTheDocument();
    expect(screen.getByText('Gate code is 4321')).toBeInTheDocument();
  });

  it('hides the Observation section when observation is empty', () => {
    renderPage();

    expect(screen.queryByText('Observation')).not.toBeInTheDocument();
  });

  it('renders the Tenant Note section when the rental tenant left a note', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: { ...appointmentData.data, rentalTenantNote: 'If possible please come at 11am' },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    renderPage();

    expect(screen.getByText('Tenant Note')).toBeInTheDocument();
    expect(screen.getByText('If possible please come at 11am')).toBeInTheDocument();
  });

  it('hides the Tenant Note section when there is no rental tenant note', () => {
    renderPage();

    expect(screen.queryByText('Tenant Note')).not.toBeInTheDocument();
  });

  it('renders the Custom Fields section read-only when present', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: {
          ...appointmentData.data,
          customFields: [
            { label: 'Gate code', value: '1234' },
            { label: 'Parking', value: 'Level 2' },
          ],
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    renderPage();

    expect(screen.getByText('Custom Fields')).toBeInTheDocument();
    expect(screen.getByText('Gate code')).toBeInTheDocument();
    expect(screen.getByText('1234')).toBeInTheDocument();
    expect(screen.getByText('Parking')).toBeInTheDocument();
    expect(screen.getByText('Level 2')).toBeInTheDocument();
  });

  it('hides the Custom Fields section when there are none', () => {
    renderPage();

    expect(screen.queryByText('Custom Fields')).not.toBeInTheDocument();
  });

  it('renders all jobDetails tenant contacts with roles in the Contacts section', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: appointmentData,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
      jobDetails: {
        agency: { id: 't1', name: 'Alpha Realty' },
        tenantContacts: [
          {
            name: 'John Tenant', email: 'john@x.com', phone: '+61400000000',
            role: 'RENTAL_TENANT', isPrimary: true,
            additionalChannels: [{ channel: 'PHONE', value: '+61411111111', label: 'Work' }],
          },
          { name: 'Helen Keeper', email: null, phone: '+61422222222', role: 'HOUSEKEEPER', isPrimary: false, company: 'CleanCo' },
        ],
        keys: { keyRequired: false, keyLocation: null },
        propertyManager: null,
        payment: { payoutAmount: 80, currency: 'AUD' },
      },
    });

    renderPage();

    expect(screen.getAllByTestId('contact-item')).toHaveLength(2);
    expect(screen.getByText('Helen Keeper')).toBeInTheDocument();
    expect(screen.getByText('Housekeeper')).toBeInTheDocument();
    expect(screen.getByText('CleanCo')).toBeInTheDocument();
    expect(screen.getByTestId('contact-primary-badge')).toBeInTheDocument();
    expect(screen.getByTestId('contact-extra-channel-0-0')).toHaveAttribute('href', 'tel:+61411111111');
  });

  it('falls back to the single flat tenant contact when jobDetails is absent', () => {
    renderPage();

    expect(screen.getAllByTestId('contact-item')).toHaveLength(1);
    expect(screen.getByText('John Tenant')).toBeInTheDocument();
    expect(screen.getByText('Tenant')).toBeInTheDocument();
  });

  it('renders structured restrictions in their own section', () => {
    mockUseInspectorAppointment.mockReturnValue({
      data: {
        data: {
          ...appointmentData.data,
          restrictions: 'Dog in backyard',
          restrictionDetails: [
            { isHome: true, unavailableDays: ['Monday'], unavailableHours: [], notes: 'Dog in backyard' },
          ],
        },
      },
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });

    renderPage();

    expect(screen.getByTestId('restrictions-section')).toBeInTheDocument();
    expect(screen.getByText('Tenant will be home')).toBeInTheDocument();
    expect(screen.getByText(/Monday/)).toBeInTheDocument();
  });

  it('surfaces the "Check on this inspection" block with issues above Job Details (D-#9)', () => {
    mockUsePropertyIssues.mockReturnValue({
      issues: [{ id: 'iss-1', reason: 'Leaking pipe' }],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    });
    mockUseInspectorAppointment.mockReturnValue({
      data: appointmentData,
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
      jobDetails: {
        agency: { id: 't1', name: 'Alpha Realty' },
        tenantContacts: [],
        keys: { keyRequired: false, keyLocation: null },
        propertyManager: null,
        payment: { payoutAmount: 80, currency: 'AUD' },
      },
    });

    renderPage();

    const block = screen.getByTestId('check-on-inspection');
    const jobDetails = screen.getByTestId('job-details-section');
    expect(screen.getByTestId('issue-card-iss-1')).toHaveTextContent('Leaking pipe');
    // The block (issues/keys/restrictions) must come before Job Details in the DOM.
    expect(block.compareDocumentPosition(jobDetails) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  describe('field-event secondary actions (in the ⋮ overflow menu, C2 #7)', () => {
    it('moves Running late and Can\'t do into the ⋮ menu for a scheduled appointment', async () => {
      const user = userEvent.setup();
      renderPage();
      // No longer loose buttons — hidden until the menu opens.
      expect(screen.queryByTestId('detail-cant-do')).not.toBeInTheDocument();
      expect(screen.queryByTestId('detail-running-late')).not.toBeInTheDocument();

      await user.click(screen.getByTestId('detail-more-actions'));

      expect(screen.getByRole('menuitem', { name: 'Running late' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: "Can't do this job" })).toBeInTheDocument();
    });

    it('opens the Can\'t do sheet from the ⋮ menu', async () => {
      const user = userEvent.setup();
      renderPage();
      expect(screen.getByTestId('cant-do-sheet')).toHaveAttribute('data-open', 'false');
      await user.click(screen.getByTestId('detail-more-actions'));
      await user.click(screen.getByTestId('detail-cant-do'));
      expect(screen.getByTestId('cant-do-sheet')).toHaveAttribute('data-open', 'true');
    });

    it('opens the Running late sheet from the ⋮ menu', async () => {
      const user = userEvent.setup();
      renderPage();
      expect(screen.getByTestId('late-sheet')).toHaveAttribute('data-open', 'false');
      await user.click(screen.getByTestId('detail-more-actions'));
      await user.click(screen.getByTestId('detail-running-late'));
      expect(screen.getByTestId('late-sheet')).toHaveAttribute('data-open', 'true');
    });

    it('hides the ⋮ menu once the appointment is done', () => {
      mockUseInspectorAppointment.mockReturnValue({
        data: { data: { ...appointmentData.data, status: AppointmentStatus.DONE } },
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      });
      renderPage();
      expect(screen.queryByTestId('detail-more-actions')).not.toBeInTheDocument();
    });
  });

  describe('last field issue alert (L-F03-09)', () => {
    it('shows the "You reported…" alert when the inspector has a lastFieldIssue', () => {
      mockUseInspectorAppointment.mockReturnValue({
        data: {
          data: {
            ...appointmentData.data,
            lastFieldIssue: {
              reason: 'KEY_FAILED',
              note: 'The lockbox code did not work.',
              occurredAt: '2026-11-03T09:41:00.000+11:00',
            },
          },
        },
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      });

      renderPage();

      const alert = screen.getByTestId('last-field-issue-alert');
      expect(alert).toHaveTextContent(
        "You reported ‘Key didn't work’ on 03/11/2026. This job was offered again.",
      );
      expect(alert).toHaveTextContent('The lockbox code did not work.');
    });

    it('omits the note line when the lastFieldIssue has no note', () => {
      mockUseInspectorAppointment.mockReturnValue({
        data: {
          data: {
            ...appointmentData.data,
            lastFieldIssue: { reason: 'NO_ANSWER', note: null, occurredAt: '2026-11-03T09:41:00.000+11:00' },
          },
        },
        isLoading: false,
        isError: false,
        refetch: vi.fn(),
      });

      renderPage();

      expect(screen.getByTestId('last-field-issue-alert')).toHaveTextContent(
        'You reported ‘No answer at the door’ on 03/11/2026. This job was offered again.',
      );
    });

    it('shows no alert when there is no lastFieldIssue', () => {
      renderPage();
      expect(screen.queryByTestId('last-field-issue-alert')).not.toBeInTheDocument();
    });
  });
});
